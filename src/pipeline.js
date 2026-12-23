import { CONFIG, RUNTIME, ENGINE_NAME } from './config.js';
import { buildSystemPrompt } from './prompts.js';
import { callEngine, callEngineStream } from './engines.js';
import { gerarTTS, gerarSFX } from './audio.js';
import { resolverAssets } from './assets.js';
import { getCachedGDD, setCachedGDD, getCachedAudio, setCachedAudio } from './cache.js';
import { gerarPDFBase64 } from './pdf.js';

const stripFences = (s = '') =>
  s.replace(/^```[a-z0-9_-]*\s*$/gim, '').replace(/^```$/gim, '').trim();

const LIXO_RE =
  /\/\/\s*(TODO|FIXME)|\/\*\s*(TODO|FIXME)|\{\s*\/\*\s*placeholder|\.\.\.\s*restante\b/i;

const MANIFEST_RE = /```json\s*\n([\s\S]*?)\n```/i;

export function buildFileContext(files = []) {
  if (!Array.isArray(files) || !files.length) return '';
  const parts = [];
  for (const f of files.slice(0, 10)) {
    const name = f?.name || 'arquivo';
    if (f.kind === 'text' && typeof f.content === 'string') {
      parts.push(`### Arquivo anexado: ${name}\n\`\`\`\n${f.content.slice(0, 22000)}\n\`\`\``);
    } else if (f.kind === 'image' && f.dataUrl) {
      parts.push(`### Imagem anexada: ${name} (referência visual)`);
    } else if (f.kind === 'audio' && f.dataUrl) {
      parts.push(`### Áudio anexado: ${name} (referência sonora)`);
    } else {
      parts.push(`### Arquivo binário: ${name} (${f.size || 0} bytes)`);
    }
  }
  return `\n\nANEXOS DO USUÁRIO:\n${parts.join('\n\n')}`;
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
    if (cached) {
      jobs.push(Promise.resolve({ kind: 'tts', id: 'welcome', url: cached }));
    } else {
      jobs.push(
        gerarTTS(manifest.tts)
          .then(url => {
            setCachedAudio(key, url);
            return { kind: 'tts', id: 'welcome', url };
          })
          .catch(() => null)
      );
    }
  }

  for (const s of (manifest.sfx || []).slice(0, 3)) {
    if (!s?.id || !s?.prompt) continue;
    const key = `sfx:${s.prompt}`;
    const cached = getCachedAudio(key);
    if (cached) {
      jobs.push(Promise.resolve({ kind: 'sfx', id: s.id, url: cached }));
    } else {
      jobs.push(
        gerarSFX(s.prompt)
          .then(url => {
            setCachedAudio(key, url);
            return { kind: 'sfx', id: s.id, url };
          })
          .catch(() => null)
      );
    }
  }

  const results = await Promise.allSettled(jobs);
  const tts = {};
  const sfx = {};
  for (const r of results) {
    if (r.status !== 'fulfilled' || !r.value) continue;
    if (r.value.kind === 'tts') tts[r.value.id] = r.value.url;
    else sfx[r.value.id] = r.value.url;
  }
  return { tts, sfx };
}

function injetarRuntime(html, { audio, assets }) {
  const hasAudio =
    audio && (Object.keys(audio.tts || {}).length || Object.keys(audio.sfx || {}).length);
  const hasAssets =
    assets && ((assets.models || []).length || (assets.textures || []).length);

  if (!hasAudio && !hasAssets) return html;

  const payload = JSON.stringify({
    audio: audio || { tts: {}, sfx: {} },
    assets: assets || { models: [], textures: [] },
  });

  const bridge = `<script>
window.__AXYGIN__ = ${payload};

window.AxyginAudio = (() => {
  let ctx = null;
  const buffers = {};
  const manifest = window.__AXYGIN__?.audio || { sfx: {}, tts: {} };

  async function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    if (ctx.state === 'suspended') { try { await ctx.resume(); } catch {} }
    await Promise.all(Object.entries(manifest.sfx || {}).map(async ([id, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        buffers[id] = await ctx.decodeAudioData(await res.arrayBuffer());
      } catch {}
    }));
  }

  function play(id, opts) {
    if (!ctx || !buffers[id]) return false;
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffers[id];
      if (opts?.volume != null) {
        const g = ctx.createGain();
        g.gain.value = Math.max(0, Math.min(1, opts.volume));
        src.connect(g).connect(ctx.destination);
      } else {
        src.connect(ctx.destination);
      }
      src.start();
      return true;
    } catch { return false; }
  }

  function playWelcomeTTS() {
    const url = manifest.tts?.welcome;
    if (!url) return false;
    try {
      if (!ctx) return false;
      const src = ctx.createBufferSource();
      const audioEl = new Audio(url);
      audioEl.crossOrigin = 'anonymous';
      audioEl.play().catch(() => {});
      return true;
    } catch { return false; }
  }

  function has(id) { return !!buffers[id]; }

  return { init, play, has, playWelcomeTTS };
})();

window.AxyginAssets = {
  models: (window.__AXYGIN__?.assets?.models || []),
  textures: (window.__AXYGIN__?.assets?.textures || []),
  hasModels: () => (window.__AXYGIN__?.assets?.models || []).length > 0,
  hasTextures: () => (window.__AXYGIN__?.assets?.textures || []).length > 0,
};
</script>`;

  return html.includes('</body>')
    ? html.replace('</body>', `${bridge}\n</body>`)
    : html + bridge;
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

// Trava de código contra alucinação de execução/vídeo/download
export function guardAntiHallucination(text, userText, mode) {
  const t = String(text || '');

  const claimsVideo =
    /v[ií]deo est[aá] sendo gerado|download.*dispon[ií]vel em breve|renderizando.*(4k|h\.264)|status:\s*gera[cç][aã]o em andamento/i.test(t);

  const claimsExec =
    /\b(executei|rodei|testei|compilei|baixei)\b/i.test(t) && !/\[NAO_EXECUTADO\]/i.test(t);

  if ((mode === 'video' || /v[ií]deo/i.test(userText)) && claimsVideo) {
    const clean = t
      .replace(/[^\n]*(v[ií]deo est[aá] sendo gerado|download.*dispon[ií]vel em breve|status:\s*gera[cç][aã]o em andamento|aguarde alguns instantes)[^\n]*/gi, '')
      .trim();
    return `${clean}\n\n[NAO_EXECUTADO] Não há API de geração/renderização de vídeo conectada neste backend. A entrega acima é o roteiro cena a cena + prompts visuais; nenhum arquivo MP4 foi gerado.`.trim();
  }

  if (claimsExec) {
    return `${t}\n\n[NAO_EXECUTADO] Não houve execução local nem renderização externa; a saída é geração de texto/código.`.trim();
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
  const isEnterprise =
    mode === 'report' ||
    /(relat[oó]rio|empresarial|cohere|rag|an[aá]lise de dados|kpi|executivo)/i.test(lastText);

  let modeExtra = '';
  if (mode === 'video') {
    modeExtra =
      '\nMODO ATUAL: CRIAR VÍDEO. Entregue apenas roteiro cena a cena, duração estimada, narração e prompts visuais. NUNCA diga que o vídeo está sendo gerado nem prometa botão de download.';
  } else if (mode === 'report') {
    modeExtra =
      '\nMODO ATUAL: RELATÓRIO EXECUTIVO. Estruture indicadores, análise, recomendações e conclusão.';
  } else if (mode === 'game') {
    modeExtra =
      '\nMODO ATUAL: JOGO 3D OPEN-WORLD. Se for gerar o jogo, use HTML único com Three.js ESM, InstancedMesh e PBR anti-porcelana.';
  }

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
  const meta = {
    t0: Date.now(),
    engine: ENGINE_NAME,
    synthesized: false,
    audio: 'procedural',
    assets: 'procedural',
  };
  const emit = (stage, pct) => onProgress?.({ stage, pct });

  // 1. ARCHITECT (Cérebro Lógico — OpenRouter / DeepSeek)
  emit('architect', 10);
  let gdd = getCachedGDD(pedido);
  if (!gdd) {
    const arch = await callEngine(
      RUNTIME.brain.model,
      [
        {
          role: 'system',
          content: buildSystemPrompt(
            'Você está no papel de Arquiteto Técnico: gere APENAS o GDD técnico 3D Open-World, com bloco JSON de manifesto de áudio e assets CC0 no final.'
          ),
        },
        { role: 'user', content: pedido },
      ],
      { temperature: 0.4 }
    );
    gdd = stripFences(arch.content);
    if (!gdd) throw new Error('ARCHITECT: GDD vazio');
    setCachedGDD(pedido, gdd);
  }
  emit('architect', 30);

  const { audio: audioManifest, assets: assetsManifest } = extractManifest(gdd);
  const audioPromise = gerarAudio(audioManifest).catch(() => ({ tts: {}, sfx: {} }));
  const assetsPromise = resolverAssets(assetsManifest).catch(() => ({ models: [], textures: [] }));

  // 2. CONSTRUCTOR (Executor — NVIDIA Nemotron com fallback automático)
  emit('constructor', 40);
  const execRes = await callEngine(
    RUNTIME.executor.model,
    [
      {
        role: 'system',
        content: buildSystemPrompt(
          'Você está no papel de Executor 3D: gere APENAS o arquivo HTML completo e autocontido do jogo 3D Open-World, sem markdown, sem explicações e sem placeholders.'
        ),
      },
      {
        role: 'user',
        content: `Pedido original:\n${pedido}\n\nGDD aprovado:\n${gdd}\n\nEntregue o HTML completo.`,
      },
    ],
    { temperature: 0.25, maxTokens: 32000 }
  );

  let final = stripFences(execRes.content).replace(/^\s*\/\/\s*(TODO|FIXME).*$/gim, '').trim();
  if (!final) throw new Error('CONSTRUCTOR: código vazio');
  emit('constructor', 75);

  // 3. SYNTHESIS só se houver lixo/placeholder real
  const lixo = final.match(LIXO_RE);
  if (lixo) {
    meta.synthesized = true;
    emit('synthesis', 80);
    const synth = await callEngine(
      RUNTIME.executor.model,
      [
        {
          role: 'system',
          content: buildSystemPrompt(
            'Você é o pós-processador do VENICE-CORE: complete apenas os trechos incompletos mantendo arquitetura, InstancedMesh, PBR anti-porcelana e áudio procedural. Devolva o HTML completo.'
          ),
        },
        {
          role: 'user',
          content: `GDD:\n${gdd}\n\nCÓDIGO:\n${final}\n\nTrecho detectado: ${lixo[0]}\nDevolva o arquivo completo corrigido.`,
        },
      ],
      { temperature: 0.0, maxTokens: 32000 }
    );
    if (synth.content?.trim()) final = stripFences(synth.content);
  }
  if (!final) throw new Error('PIPELINE: saída vazia');

  // 4. ASSETS + ÁUDIO em paralelo
  emit('assets', 88);
  const [audio, assets] = await Promise.all([audioPromise, assetsPromise]);

  const hasAudio = Object.keys(audio.tts || {}).length || Object.keys(audio.sfx || {}).length;
  const hasAssets = (assets.models || []).length || (assets.textures || []).length;

  if (hasAudio) meta.audio = 'injected';
  if (hasAssets) meta.assets = 'injected';

  final = injetarRuntime(final, { audio, assets });

  // 5. Auditoria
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
