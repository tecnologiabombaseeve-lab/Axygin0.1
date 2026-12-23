import { CONFIG, RUNTIME, ENGINE_NAME } from './config.js';
import { buildSystemPrompt } from './prompts.js';
import { callEngine, callEngineStream } from './engines.js';
import { gerarTTS, gerarSFX } from './audio.js';
import { resolverAssets } from './assets.js';
import { getCachedGDD, setCachedGDD, getCachedAudio, setCachedAudio } from './cache.js';
import { gerarPDFBase64 } from './pdf.js';

const stripFences = (s = '') => s.replace(/^```[a-z0-9_-]*\s*$/gim, '').replace(/^```$/gim, '').trim();
const LIXO_RE = /\/\/\s*(TODO|FIXME)|\/\*\s*(TODO|FIXME)|\{\s*\/\*\s*placeholder|\.\.\.\s*restante\b/i;
const MANIFEST_RE = /```json\s*\n([\s\S]*?)\n```/i;

export function buildFileContext(files = []) {
  if (!Array.isArray(files) || !files.length) return '';
  const parts = [];
  for (const f of files.slice(0, 10)) {
    const name = f?.name || 'arquivo';
    if (f.kind === 'text' && typeof f.content === 'string') {
      parts.push(`### Arquivo anexado: ${name}\n\`\`\`\n${f.content.slice(0, 22000)}\n\`\`\``);
    } else if (f.kind === 'image') parts.push(`### Imagem anexada: ${name}`);
    else if (f.kind === 'audio') parts.push(`### Áudio anexado: ${name}`);
    else parts.push(`### Binário: ${name} (${f.size || 0} bytes)`);
  }
  return `\n\nANEXOS DO USUÁRIO:\n${parts.join('\n\n')}`;
}

function extractManifest(gdd) {
  const m = gdd.match(MANIFEST_RE);
  if (!m) return { audio: null, assets: null };
  try {
    const obj = JSON.parse(m[1].trim());
    return { audio: obj?.audio || null, assets: obj?.assets || null };
  } catch { return { audio: null, assets: null }; }
}

async function gerarAudio(manifest) {
  if (!manifest || !CONFIG.audio.elevenlabsKey) return { tts: {}, sfx: {} };
  const jobs = [];
  if (manifest.tts) {
    const cached = getCachedAudio(`tts:${manifest.tts}`);
    if (cached) jobs.push(Promise.resolve({ kind: 'tts', id: 'welcome', url: cached }));
    else jobs.push(gerarTTS(manifest.tts).then(url => { setCachedAudio(`tts:${manifest.tts}`, url); return { kind: 'tts', id: 'welcome', url }; }).catch(() => null));
  }
  for (const s of (manifest.sfx || []).slice(0, 3)) {
    if (!s?.id || !s?.prompt) continue;
    const cached = getCachedAudio(`sfx:${s.prompt}`);
    if (cached) jobs.push(Promise.resolve({ kind: 'sfx', id: s.id, url: cached }));
    else jobs.push(gerarSFX(s.prompt).then(url => { setCachedAudio(`sfx:${s.prompt}`, url); return { kind: 'sfx', id: s.id, url }; }).catch(() => null));
  }
  const res = await Promise.allSettled(jobs);
  const tts = {}, sfx = {};
  for (const r of res) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    if (r.value.kind === 'tts') tts[r.value.id] = r.value.url;
    else sfx[r.value.id] = r.value.url;
  }
  return { tts, sfx };
}

function injetarRuntime(html, { audio, assets }) {
  const payload = JSON.stringify({ audio: audio || { tts: {}, sfx: {} }, assets: assets || { models: [], textures: [] } });
  const bridge = `<script>
window.__AXYGIN__ = ${payload};
window.AxyginAssets = { models: window.__AXYGIN__.assets.models || [], textures: window.__AXYGIN__.assets.textures || [] };
</script>`;
  return html.includes('</body>') ? html.replace('</body>', `${bridge}\n</body>`) : html + bridge;
}

function auditarHTML(html) {
  const issues = [];
  if (!/<canvas/i.test(html)) issues.push('sem <canvas>');
  if (!/three/i.test(html)) issues.push('sem Three.js');
  if (!/requestAnimationFrame/.test(html)) issues.push('sem loop RAF');
  if (!/InstancedMesh/.test(html)) issues.push('sem InstancedMesh');
  if (!/roughnessMap|normalMap/i.test(html)) issues.push('sem PBR procedural');
  return { ok: issues.length === 0, issues };
}

// Trava de código contra fingimento de vídeo/download/execução
export function guardAntiHallucination(text, userText, mode) {
  const t = String(text || '');
  const claimsVideo = /v[ií]deo est[aá] sendo gerado|download.*dispon[ií]vel em breve|renderizando.*4k|h\.264/i.test(t);
  const claimsExec = /\b(executei|rodei|testei|compilei|baixei)\b/i.test(t) && !/\[NAO_EXECUTADO\]/i.test(t);

  if (mode === 'video' && claimsVideo) {
    const clean = t
      .replace(/[^\n]*(v[ií]deo est[aá] sendo gerado|download.*dispon[ií]vel em breve|status:\s*gera[cç][aã]o em andamento)[^\n]*/gi, '')
      .trim();
    return `${clean}\n\n[NAO_EXECUTADO] Não há API de geração/renderização de vídeo conectada neste backend. Acima está apenas o roteiro e os prompts visuais; nenhum arquivo MP4 foi gerado.`.trim();
  }

  if (claimsExec) {
    return `${t}\n\n[NAO_EXECUTADO] O sistema não executou código local nem renderizou mídia externa; a saída acima é geração de texto/código.`.trim();
  }

  return t;
}

export async function* chatAxyginStream({ messages = [], files = [], mode = 'chat' }) {
  const clean = messages
    .filter(m => m && (m.role === 'user' || m.role === 'assistant'))
    .slice(-24)
    .map(m => ({ role: m.role, content: String(m.content || '') }));

  const last = clean[clean.length - 1];
  const fileCtx = buildFileContext(files);
  if (last && last.role === 'user') last.content += fileCtx;

  const lastText = last?.content || '';
  const isEnterprise = mode === 'report' || /(relat[oó]rio|empresarial|cohere|rag|an[aá]lise de dados|kpi|executivo)/i.test(lastText);

  let modeExtra = '';
  if (mode === 'video') modeExtra = '\nMODO: CRIAR VÍDEO. Gere apenas roteiro cena a cena + narração + prompt visual. NUNCA diga que o vídeo está sendo gerado ou que haverá botão de download.';
  if (mode === 'report') modeExtra = '\nMODO: RELATÓRIO EXECUTIVO. Estruture indicadores, análise, recomendações e conclusão.';
  if (mode === 'game') modeExtra = '\nMODO: JOGO 3D OPEN-WORLD. Se for gerar código de jogo, use HTML único Three.js ESM, InstancedMesh e PBR anti-porcelana.';

  const sys = {
    role: 'system',
    content: buildSystemPrompt(modeExtra),
  };

  const payload = [sys, ...clean];
  const targetModel = isEnterprise ? RUNTIME.cohere.model : RUNTIME.brain.model;

  try {
    for await (const delta of callEngineStream(targetModel, payload, { temperature: 0.4 })) {
      yield delta;
    }
  } catch {
    const res = await callEngine(RUNTIME.brain.model, payload, { temperature: 0.4 });
    yield res.content;
  }
}

export async function gerarJogoAxygin(pedidoBase, { onProgress, files = [] } = {}) {
  const pedido = `${pedidoBase}${buildFileContext(files)}`;
  const meta = { t0: Date.now(), engine: ENGINE_NAME, synthesized: false, audio: 'none', assets: 'none' };
  const emit = (stage, pct) => onProgress?.({ stage, pct });

  emit('architect', 10);
  let gdd = getCachedGDD(pedido);
  if (!gdd) {
    const arch = await callEngine(RUNTIME.brain.model, [
      { role: 'system', content: buildSystemPrompt('Você está no papel de Arquiteto: gere apenas o GDD técnico 3D com bloco JSON de manifesto de áudio/assets.') },
      { role: 'user', content: pedido },
    ], { temperature: 0.4 });
    gdd = stripFences(arch.content);
    if (!gdd) throw new Error('ARCHITECT: GDD vazio');
    setCachedGDD(pedido, gdd);
  }
  emit('architect', 30);

  const { audio: audioManifest, assets: assetsManifest } = extractManifest(gdd);
  const audioPromise = gerarAudio(audioManifest).catch(() => ({ tts: {}, sfx: {} }));
  const assetsPromise = resolverAssets(assetsManifest).catch(() => ({ models: [], textures: [] }));

  emit('constructor', 40);
  const execRes = await callEngine(RUNTIME.executor.model, [
    { role: 'system', content: buildSystemPrompt('Você está no papel de Executor: gere apenas o arquivo HTML completo do jogo 3D Open-World, sem markdown, sem explicações.') },
    { role: 'user', content: `Pedido original:\n${pedido}\n\nGDD aprovado:\n${gdd}\n\nEntregue o HTML completo.` },
  ], { temperature: 0.25, maxTokens: 32000 });

  let final = stripFences(execRes.content).replace(/^\s*\/\/\s*(TODO|FIXME).*$/gim, '').trim();
  if (!final) throw new Error('CONSTRUCTOR: código vazio');
  emit('constructor', 75);

  const lixo = final.match(LIXO_RE);
  if (lixo) {
    meta.synthesized = true;
    emit('synthesis', 80);
    const synth = await callEngine(RUNTIME.executor.model, [
      { role: 'system', content: buildSystemPrompt('Você é o pós-processador: corrija apenas trechos incompletos mantendo toda a arquitetura e regras VENICE-CORE. Devolva o HTML completo.') },
      { role: 'user', content: `GDD:\n${gdd}\n\nCÓDIGO:\n${final}\n\nTrecho detectado: ${lixo[0]}\nDevolva o arquivo completo corrigido.` },
    ], { temperature: 0.0, maxTokens: 32000 });
    if (synth.content?.trim()) final = stripFences(synth.content);
  }

  emit('assets', 88);
  const [audio, assets] = await Promise.all([audioPromise, assetsPromise]);
  if (Object.keys(audio.tts || {}).length || Object.keys(audio.sfx || {}).length) meta.audio = 'injected';
  if ((assets.models || []).length || (assets.textures || []).length) meta.assets = 'injected';

  final = injetarRuntime(final, { audio, assets });

  emit('audit', 96);
  meta.audit = auditarHTML(final);
  meta.totalMs = Date.now() - meta.t0;
  emit('done', 100);

  return { gdd, final, audio, assets, meta };
}

export async function gerarResumoPDF({ titulo, subtitulo, conteudo }) {
  const b64 = gerarPDFBase64({ titulo, subtitulo, conteudo });
  return `data:application/pdf;base64,${b64}`;
}
