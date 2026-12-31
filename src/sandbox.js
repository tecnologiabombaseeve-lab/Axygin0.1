import { CONFIG } from './config.js';

async function workerFetch(path, body, timeoutMs = 300000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${CONFIG.sandbox.workerUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(CONFIG.sandbox.workerToken ? { 'x-worker-token': CONFIG.sandbox.workerToken } : {})
      },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `Worker HTTP ${res.status}`);
    return data;
  } finally {
    clearTimeout(t);
  }
}

export async function executeToolInSandbox(toolName, args = {}) {
  switch (toolName) {
    case 'run_shell_command':
      return workerFetch('/exec', {
        command: args.command, cwd: args.cwd || '.',
        timeout_ms: args.timeout_ms || CONFIG.agent.commandTimeoutMs
      }, (args.timeout_ms || CONFIG.agent.commandTimeoutMs) + 5000);

    case 'run_python_tool':
      return workerFetch('/python', {
        script_path: args.script_path, args: args.args || [],
        install: args.install || [], cwd: args.cwd || '.',
        timeout_ms: args.timeout_ms || 180000
      }, (args.timeout_ms || 180000) + 5000);

    case 'run_rust_build':
      return workerFetch('/rust/build', {
        cwd: args.cwd || '.', rust_module: args.rust_module !== false,
        release: args.release !== false,
        output_jni_dir: args.output_jni_dir || 'app/src/main/jniLibs'
      }, 600000);

    case 'write_file':
      return workerFetch('/fs/write', { path: args.path, content: args.content, mode: args.mode || '644' });

    case 'read_file':
      return workerFetch('/fs/read', { path: args.path, max_chars: args.max_chars || 20000 });

    case 'list_directory':
      return workerFetch('/fs/list', { path: args.path || '.', depth: args.depth ?? 2 });

    case 'init_android_project':
      return workerFetch('/android/init', {
        app_name: args.app_name, package_name: args.package_name,
        language: args.language || 'kotlin',
        include_ndk: args.include_ndk !== false,
        include_rust: args.include_rust !== false,
        include_python: args.include_python !== false
      });

    case 'build_android_apk':
      return workerFetch('/android/build', {
        project_dir: args.project_dir, variant: args.variant || 'release',
        rust_module: args.rust_module !== false, clean: Boolean(args.clean)
      }, 600000);

    case 'sign_android_apk':
      return workerFetch('/android/sign', {
        apk_path: args.apk_path,
        alias: args.alias || CONFIG.android.keystoreService.keyAlias,
        user_id: args.user_id || 'anon'
      }, 180000);

    case 'create_artifact_link':
      return workerFetch('/artifact/link', {
        path: args.path, filename: args.filename,
        ttl_sec: args.ttl_sec || CONFIG.artifacts.signedUrlTtlSec
      });

    default:
      throw new Error(`Ferramenta desconhecida: ${toolName}`);
  }
}
