import http from 'http';
import { spawn } from 'child_process';
import fsp from 'fs/promises';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const PORT = Number(process.env.WORKER_PORT || 7070);
const WORKSPACE = process.env.WORKSPACE_ROOT || '/workspace';
const TOKEN = process.env.AXYGIN_WORKER_TOKEN || '';
const ARTIFACT_DIR = process.env.AXYGIN_ARTIFACT_DIR || path.join(WORKSPACE, 'artifacts');

await fsp.mkdir(WORKSPACE, { recursive: true });
await fsp.mkdir(ARTIFACT_DIR, { recursive: true });

const linkStore = new Map();

function safeJoin(root, rel) {
  const p = path.resolve(root, rel || '.');
  if (!p.startsWith(path.resolve(root))) throw new Error('Path fora do workspace');
  return p;
}
function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 25e6) reject(new Error('Body muito grande')); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}
function runBash(command, cwd, timeoutMs) {
  return new Promise(resolve => {
    const child = spawn('bash', ['-lc', command], { cwd, env: { ...process.env, TERM: 'dumb' } });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); stderr += '\n[TIMEOUT]'; }, timeoutMs);
    child.stdout.on('data', d => stdout += d.toString());
    child.stderr.on('data', d => stderr += d.toString());
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ exitCode: code, stdout: stdout.slice(0, 120000), stderr: stderr.slice(0, 60000) });
    });
  });
}
async function makeLink(filePath, filename, ttlSec = 3600) {
  const abs = path.resolve(filePath);
  const stat = await fsp.stat(abs);
  const token = crypto.randomBytes(16).toString('hex');
  linkStore.set(token, { path: abs, filename, expires: Date.now() + ttlSec * 1000, size: stat.size });
  const base = process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`;
  return { url: `${base}/download/${token}`, filename, size: stat.size, ttl_sec: ttlSec };
}

const server = http.createServer(async (req, res) => {
  try {
    if (TOKEN && req.headers['x-worker-token'] !== TOKEN) return json(res, 401, { error: 'unauthorized' });
    const url = new URL(req.url, `http://localhost:${PORT}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      return json(res, 200, { ok: true, workspace: WORKSPACE, artifactDir: ARTIFACT_DIR });
    }

    if (req.method === 'GET' && url.pathname.startsWith('/download/')) {
      const token = url.pathname.split('/').pop();
      const entry = linkStore.get(token);
      if (!entry || Date.now() > entry.expires) return json(res, 404, { error: 'link expirado' });
      const data = await fsp.readFile(entry.path);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': data.length,
        'Content-Disposition': `attachment; filename="${entry.filename}"`
      });
      return res.end(data);
    }

    const body = req.method === 'POST' ? await readBody(req) : {};

    if (url.pathname === '/exec') {
      const cwd = safeJoin(WORKSPACE, body.cwd || '.');
      const out = await runBash(body.command || 'echo ok', cwd, body.timeout_ms || 300000);
      return json(res, 200, out);
    }

    if (url.pathname === '/python') {
      const cwd = safeJoin(WORKSPACE, body.cwd || '.');
      const script = safeJoin(WORKSPACE, body.script_path);
      const install = (body.install || []).join(',');
      const args = (body.args || []).map(a => `'${String(a).replace(/'/g, `'\\''`)}'`).join(' ');
      const cmd = `AXYGIN_PIP_INSTALL='${install}' python3 /opt/worker/scripts/run_python_tool.py '${script}' ${args}`;
      const out = await runBash(cmd, cwd, body.timeout_ms || 180000);
      return json(res, 200, out);
    }

    if (url.pathname === '/rust/build') {
      const cwd = safeJoin(WORKSPACE, body.cwd || '.');
      const jni = safeJoin(cwd, body.output_jni_dir || 'app/src/main/jniLibs');
      const release = body.release !== false ? '--release' : '';
      const rustDir = safeJoin(cwd, 'rust');
      const cmd = `set -eo pipefail; cd '${rustDir}'; cargo ndk -t arm64-v8a -t armeabi-v7a -o '${jni}' build ${release}`;
      const out = await runBash(cmd, cwd, 600000);
      const soFiles = [];
      try {
        for (const abi of ['arm64-v8a', 'armeabi-v7a']) {
          const dir = path.join(jni, abi);
          if (fs.existsSync(dir)) for (const f of await fsp.readdir(dir)) if (f.endsWith('.so')) soFiles.push(`${abi}/${f}`);
        }
      } catch {}
      return json(res, 200, { ...out, soFiles });
    }

    if (url.pathname === '/fs/write') {
      const p = safeJoin(WORKSPACE, body.path);
      await fsp.mkdir(path.dirname(p), { recursive: true });
      await fsp.writeFile(p, body.content ?? '', { mode: parseInt(body.mode || '644', 8) });
      return json(res, 200, { ok: true, path: path.relative(WORKSPACE, p), bytes: Buffer.byteLength(body.content ?? '') });
    }

    if (url.pathname === '/fs/read') {
      const p = safeJoin(WORKSPACE, body.path);
      const content = await fsp.readFile(p, 'utf8');
      return json(res, 200, { ok: true, path: body.path, content: content.slice(0, body.max_chars || 20000) });
    }

    if (url.pathname === '/fs/list') {
      const root = safeJoin(WORKSPACE, body.path || '.');
      const out = [];
      async function walk(dir, depth) {
        if (depth < 0) return;
        const entries = await fsp.readdir(dir, { withFileTypes: true });
        for (const e of entries) {
          const full = path.join(dir, e.name);
          const rel = path.relative(WORKSPACE, full);
          const stat = await fsp.stat(full);
          out.push({ path: rel, type: e.isDirectory() ? 'dir' : 'file', size: stat.size });
          if (e.isDirectory() && depth > 0 && !e.name.startsWith('.git') && e.name !== 'node_modules' && e.name !== '.gradle') {
            await walk(full, depth - 1);
          }
        }
      }
      await walk(root, body.depth ?? 2);
      return json(res, 200, { ok: true, items: out });
    }

    if (url.pathname === '/android/init') {
      const slug = String(body.app_name || 'axyginapp').toLowerCase().replace(/[^a-z0-9_-]/g, '-');
      const projectDir = safeJoin(WORKSPACE, slug);
      await fsp.rm(projectDir, { recursive: true, force: true });
      await fsp.cp('/opt/worker/android-template', projectDir, { recursive: true });

      const pkg = body.package_name || 'com.axygin.generated';
      const appName = body.app_name || 'AxyginApp';
      const pkgPath = pkg.replace(/\./g, '/');

      // Move MainActivity para o pacote correto
      const oldKtDir = path.join(projectDir, 'app/src/main/java/com/axygin/generated');
      const newKtDir = path.join(projectDir, 'app/src/main/java', pkgPath);
      if (fs.existsSync(oldKtDir)) {
        await fsp.mkdir(path.dirname(newKtDir), { recursive: true });
        await fsp.rename(oldKtDir, newKtDir);
      }

      // Ajusta namespace/applicationId e strings
      const gradlePath = path.join(projectDir, 'app/build.gradle');
      if (fs.existsSync(gradlePath)) {
        let g = await fsp.readFile(gradlePath, 'utf8');
        g = g.replace(/com\.axygin\.generated/g, pkg);
        if (body.include_python === false) g = g.replace(/apply plugin: 'com\.chaquo\.python'/, "// chaquopy desativado");
        if (body.include_ndk === false && body.include_rust === false) g = g.replace(/externalNativeBuild\s*\{[\s\S]*?\}\s*\}/, '// native desativado');
        await fsp.writeFile(gradlePath, g);
      }
      const manifestPath = path.join(projectDir, 'app/src/main/AndroidManifest.xml');
      if (fs.existsSync(manifestPath)) {
        let m = await fsp.readFile(manifestPath, 'utf8');
        m = m.replace(/com\.axygin\.generated/g, pkg);
        await fsp.writeFile(manifestPath, m);
      }
      const ktFile = path.join(newKtDir, 'MainActivity.kt');
      if (fs.existsSync(ktFile)) {
        let k = await fsp.readFile(ktFile, 'utf8');
        k = k.replace(/package com\.axygin\.generated/g, `package ${pkg}`);
        await fsp.writeFile(ktFile, k);
      }

      await fsp.writeFile(
        path.join(projectDir, '.axygin-meta.json'),
        JSON.stringify({
          appName, packageName: pkg,
          language: body.language || 'kotlin',
          includeNdk: body.include_ndk !== false,
          includeRust: body.include_rust !== false,
          includePython: body.include_python !== false
        }, null, 2)
      );

      return json(res, 200, { ok: true, project_dir: slug, packageName: pkg, appName });
    }

    if (url.pathname === '/android/build') {
      const dir = safeJoin(WORKSPACE, body.project_dir || '.');
      const variant = body.variant || 'release';
      const rustModule = body.rust_module === false ? 'false' : 'true';
      const clean = body.clean ? 'true' : 'false';
      const out = await runBash(
        `bash /opt/worker/build-apk.sh '${dir}' '${variant}' '${rustModule}' '${clean}'`,
        WORKSPACE, 600000
      );
      const m = /APK_PATH=(.+)/.exec(out.stdout || '');
      return json(res, 200, { ok: out.exitCode === 0, ...out, apkPath: m ? m[1].trim() : null });
    }

    if (url.pathname === '/android/sign') {
      const apk = safeJoin(WORKSPACE, body.apk_path);
      const out = await runBash(
        `bash /opt/worker/keystore-service.sh '${apk}' '${body.alias || 'axygin-release'}' '${body.user_id || 'anon'}'`,
        WORKSPACE, 180000
      );
      const signed = /SIGNED_APK=(.+)/.exec(out.stdout || '')?.[1]?.trim();
      const jks = /KEYSTORE=(.+)/.exec(out.stdout || '')?.[1]?.trim();
      const download = {};
      if (signed) {
        const apkLink = await makeLink(signed, path.basename(signed));
        download.apk = apkLink;
      }
      if (jks) {
        const jksLink = await makeLink(jks, path.basename(jks));
        download.keystore = jksLink;
      }
      return json(res, 200, {
        ok: out.exitCode === 0, ...out, signedApk: signed, keystore: jks, download
      });
    }

    if (url.pathname === '/artifact/link') {
      const p = safeJoin(WORKSPACE, body.path);
      const link = await makeLink(p, body.filename || path.basename(p), body.ttl_sec || 3600);
      return json(res, 200, { ok: true, ...link });
    }

    return json(res, 404, { error: 'not found' });
  } catch (err) {
    return json(res, 500, { error: String(err?.message || err) });
  }
});

server.listen(PORT, () => console.log(`[Axygin Worker] :${PORT} | workspace=${WORKSPACE}`));
