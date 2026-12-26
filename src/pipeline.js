import { CONFIG, RUNTIME, ENGINE_NAME } from './config.js';
import {
  detectConversationMode,
  getAdaptiveWeights,
  buildHybridChatPrompt,
  buildGameArchitectPrompt,
  buildGameConstructorPrompt,
  buildSynthesisPrompt,
} from './prompts.js';
import { callEngine, callEngineStream, pickHybridModel } from './engines.js';
import { gerarTTS, gerarSFX } from './audio.js';
import { resolverAssets } from './assets.js';
import { getCachedGDD, setCachedGDD, getCachedAudio, setCachedAudio } from './cache.js';
import { gerarPDFBase64 } from './pdf.js';

const stripFences = (s = '') =>
  s.replace(/^```[a-z0-9_-]*\s*$/gim, '').replace(/^```$/gim, '').trim();

const LIXO_RE = /\/\/\s*(TODO|FIXME)|\{\s*\/\*\s*placeholder|\.\.\.\s*restante\b/i;
const MANIFEST_RE = /```json\s*\n([\s\S]*?)\n```/i;

export function buildFileContext(files = []) {
  if (!Array.isArray(files) || !files.length) return '';
  const parts = [];
  for (const f of files.slice(0, 8)) {
    const name = f?.name || 'arquivo';
    if (f.kind === 'text' && typeof f.content === 'string') {
      parts.push(`Arquivo anexado ${name}:\n\`\`\`\n${f.content.slice(0, 16000)}\n\`\`\``);
    } else if (f.kind === 'image') {
      parts.push(`Imagem anexada: ${name} (referência visual recebida).`);
    } else if (f.kind === 'audio') {
      parts.push(`Áudio anexado: ${name} (referência sonora recebida).`);
    } else {
      parts.push(`Arquivo binário anexado: ${name} (${f.size || 0} bytes).`);
    }
  }
  return parts.length ? `\n\nANEXOS DO USUÁRIO:\n${parts.join('\n\n')}` : '';
}

function extractManifest(gdd) {
  const m = gdd.match(MANIFEST_RE);
  if (!m) return { audio: null, assets: null };
  try {
    const obj = JSON.parse(m[1].trim());
    return { audio: obj?.audio || null, assets: obj?.assets || null };
  } catch {
    return { audio: null, assets: null };
  }
}

async function gerarAudio(manifest) {
  if (!manifest || !CONFIG.audio.elevenlabsKey) return { tts: {}, sfx: {} };
  const jobs = [];
  if (manifest.tts) {
    const key = `tts:${manifest.tts}`;
    const cached = getCachedAudio(key);
    jobs.push(cached
      ? Promise.resolve({ kind: 'tts', id: 'welcome', url: cached })
      : gerarTTS(manifest.tts).then(url => { setCachedAudio(key, url); return { kind: 'tts', id: 'welcome', url }; }).catch(() => null));
  }
  for (const s of (manifest.sfx || []).slice(0, 2)) {
    if (!s?.id || !s?.prompt) continue;
    const key = `sfx:${s.prompt}`;
    const cached = getCachedAudio(key);
    jobs.push(cached
      ? Promise.resolve({ kind: 'sfx', id: s.id, url: cached })
      : gerarSFX(s.prompt).then(url => { setCachedAudio(key, url); return { kind: 'sfx', id: s.id, url }; }).catch(() => null));
  }
  const results = await Promise.allSettled(jobs);
  const tts = {}, sfx = {};
  for (const r of results) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    if (r.value.kind === 'tts') tts[r.value.id] = r.value.url;
    else sfx[r.value.id] = r.value.url;
  }
  return { tts, sfx };
}

function injetarRuntime(html, { audio, assets }) {
  const hasAudio = audio && (Object.keys(audio.tts || {}).length || Object.keys(audio.sfx || {}).length);
  const hasAssets = assets && ((assets.models || []).length || (assets.textures || []).length);
  if (!hasAudio && !hasAssets) return html;

  const payload = JSON.stringify({
    audio: audio || { tts: {}, sfx: {} },
    assets: assets || { models: [], textures: [] },
  });

  const bridge = `<script>
window.__AXYGIN__ = ${payload};
window.AxyginAudio = (() => {
  let ctx = null; const buffers = {};
  const manifest = window.__AXYGIN__?.audio || { sfx: {}, tts: {} };
  async function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch {} }
    await Promise.all(Object.entries(manifest.sfx || {}).map(async ([id, url]) => {
      try {
        const res = await fetch(url); if (!res.ok) return;
        buffers[id] = await ctx.decodeAudioData(await res.arrayBuffer());
      } catch {}
    }));
  }
  function play(id, opts) {
    if (!ctx || !buffers[id]) return false;
    try {
      const src = ctx.createBufferSource(); src.buffer = buffers[id];
      const g = ctx.createGain();
      g.gain.value = Math.max(0, Math.min(1, opts?.volume ?? 1));
      src.connect(g).connect(ctx.destination);
      src.start(); return true;
    } catch { return false; }
  }
  return { init, play, has: id => !!buffers[id] };
})();
window.AxyginAssets = {
  models: window.__AXYGIN__?.assets?.models || [],
  textures: window.__AXYGIN__?.assets?.textures || [],
  hasModels: () => (window.__AXYGIN__?.assets?.models || []).length > 0,
  hasTextures: () => (window.__AXYGIN__?.assets?.textures || []).length > 0,
};
</script>`;

  return html.includes('</body>') ? html.replace('</body>', `${bridge}\n</body>`) : html + bridge;
}

function auditarHTML(html) {
  const issues = [];
  if (!/<canvas/i.test(html)) issues.push('sem canvas');
  if (!/three/i.test(html)) issues.push('sem Three.js');
  if (!/requestAnimationFrame/.test(html)) issues.push('sem RAF');
  if (!/InstancedMesh/.test(html)) issues.push('sem InstancedMesh');
  if (!/roughnessMap|normalMap/i.test(html)) issues.push('sem PBR procedural');
  return { ok: issues.length === 0, issues };
}

export function guardAntiHallucination(text) {
  let t = String(text || '');
  // Remove tags internas que nunca devem aparecer no chat
  t = t
    .replace(/<relatorio_tecnico>[\s\S]*?<\/relatorio_tecnico>/gi, '')
    .replace(/<\/?(fala_jarvis|resumo_tecnico)>/gi, '')
    .replace(/\[SEM_ENTREGA_DE_CODIGO\]/gi, '')
    .replace(/\[NAO_EXECUTADO\]/gi, '')
    .trim();

  const claimsVideo = /v[ií]deo est[aá] sendo gerado|download.*dispon[ií]vel em breve/i.test(t);
  if (claimsVideo) {
    t = t.replace(/[^\n]*(v[ií]deo est[aá] sendo gerado|download.*dispon[ií]vel em breve)[^\n]*/gi, '').trim();
    t += '\n\nObservação: não há renderização de vídeo MP4 conectada aqui; acima está o roteiro/prompt visual.';
  }
  return t.trim();
}

export function buildMemorySummary(messages = []) {
  const recent = messages.slice(-10);
  const userTopics = recent
    .filter(m => m.role === 'user')
    .map(m => String(m.content || '').replace(/\s+/g, ' ').slice(0, 80));
  if (!userTopics.length) return '';
  return `Últimos tópicos do usuário: ${userTopics.join(' | ')}.`;
}

export async function* chatAxyginStream({ messages = [], files = [], mode = 'chat', temperature = 0.65 }) {
  const clean = messages
    .filter(m => m && (m.role === 'user' || m.role === 'assistant'))
    .slice(-16)
    .map(m => ({ role: m.role, content: String(m.content || '') }));

  const last = clean[clean.length - 1];
  if (last?.role === 'user') {
    last.content = `${last.content}${buildFileContext(files)}`.trim();
  }

  const lastUserText = last?.content || '';
  const detectedMode = detectConversationMode(lastUserText, mode);
  const weights = getAdaptiveWeights(detectedMode);

  RUNTIME.hybrid.mode = detectedMode;
  RUNTIME.hybrid.weights = weights;
  RUNTIME.hybrid.memoryCount = clean.length;

  const chosenModel = pickHybridModel(detectedMode);

  const sys = {
    role: 'system',
    content: buildHybridChatPrompt({
      mode: detectedMode,
      weights,
      abliterate: RUNTIME.hybrid.abliterate,
      reasoning: RUNTIME.hybrid.reasoning,
      memorySummary: buildMemorySummary(clean),
    }),
  };

  const payload = [sys, ...clean];

  try {
    for await (const delta of callEngineStream(chosenModel, payload, {
      temperature: detectedMode === 'natural' ? 0.75 : 0.55,
      maxTokens: 3072,
      allowNvidia: false,
    })) {
      yield delta;
    }
  } catch {
    const res = await callEngine(chosenModel, payload, {
      temperature: detectedMode === 'natural' ? 0.75 : 0.55,
      maxTokens: 3072,
      allowNvidia: false,
    });
    yield res.content;
  }
}

export async function gerarJogoAxygin(pedidoBase, { onProgress, files = [] } = {}) {
  const pedido = `${pedidoBase}${buildFileContext(files)}`;
  const meta = { t0: Date.now(), engine: ENGINE_NAME, synthesized: false, audio: 'procedural', assets: 'procedural' };
  const emit = (stage, pct) => onProgress?.({ stage, pct });

  emit('architect', 10);
  let gdd = getCachedGDD(pedido);
  if (!gdd) {
    const arch = await callEngine(CONFIG.hybridmind.deepseekModel, [
      { role: 'system', content: buildGameArchitectPrompt() },
      { role: 'user', content: pedido },
    ], { temperature: 0.35, maxTokens: 1500, timeoutMs: 45000 });
    gdd = stripFences(arch.content);
    if (!gdd) throw new Error('ARCHITECT: GDD vazio');
    setCachedGDD(pedido, gdd);
  }
  emit('architect', 25);

  const { audio: audioManifest, assets: assetsManifest } = extractManifest(gdd);
  const audioPromise = gerarAudio(audioManifest).catch(() => ({ tts: {}, sfx: {} }));
  const assetsPromise = resolverAssets(assetsManifest).catch(() => ({ models: [], textures: [] }));

  emit('constructor', 40);
  const execRes = await callEngine(CONFIG.nvidia.model, [
    { role: 'system', content: buildGameConstructorPrompt() },
    {
      role: 'user',
      content: `Pedido:\n${pedido}\n\nGDD:\n${gdd.slice(0, 3500)}\n\nEntregue apenas o HTML completo, compacto (máx ~450-600 linhas), otimizado e jogável.`,
    },
  ], { temperature: 0.2, maxTokens: 6500, timeoutMs: 75000, allowNvidia: true });

  let final = stripFences(execRes.content).replace(/^\s*\/\/\s*(TODO|FIXME).*$/gim, '').trim();
  if (!final) throw new Error('CONSTRUCTOR: código vazio');
  emit('constructor', 78);

  if (LIXO_RE.test(final)) {
    meta.synthesized = true;
    emit('synthesis', 84);
    const synth = await callEngine(CONFIG.hybridmind.deepseekModel, [
      { role: 'system', content: buildSynthesisPrompt() },
      { role: 'user', content: `Código:\n${final}\n\nCorrija trechos incompletos e devolva o HTML completo.` },
    ], { temperature: 0.0, maxTokens: 6500, timeoutMs: 60000, allowNvidia: false });
    if (synth.content?.trim()) final = stripFences(synth.content);
  }

  emit('assets', 92);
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
