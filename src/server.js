import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG, RUNTIME, getEngineCatalog } from './config.js';
import { callEngine } from './engines.js';
import { gerarJogoAxygin, chatAxyginStream, gerarResumoPDF, guardAntiHallucination, listAvailableModels } from './pipeline.js';
import { gerarTTS } from './audio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: '30mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/engines', (_req, res) => res.json(getEngineCatalog()));

app.get('/api/hybridmind/state', (_req, res) => {
  res.json({
    ok: true,
    hybridmind: RUNTIME.hybrid,
    models: {
      claude: CONFIG.hybridmind.claudeModel,
      deepseek: CONFIG.hybridmind.deepseekModel,
      namazu: CONFIG.hybridmind.namazuModel,
      vision: CONFIG.hybridmind.visionModel || CONFIG.hybridmind.claudeModel,
      code: CONFIG.hybridmind.codeModel || CONFIG.hybridmind.deepseekModel,
    },
    ensemble: {
      enabled: CONFIG.ensemble.enabled,
      maxModels: CONFIG.ensemble.maxModels,
      perModelTokens: CONFIG.ensemble.perModelTokens,
      last: RUNTIME.hybrid.lastEnsemble,
    },
  });
});

app.get('/api/ensemble/models', async (_req, res) => {
  try {
    const list = await listAvailableModels();
    res.json({ ok: true, total: list.length, models: list });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/hybridmind/abliterate', (req, res) => {
  RUNTIME.hybrid.abliterate = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : !RUNTIME.hybrid.abliterate;
  res.json({ ok: true, abliterate: RUNTIME.hybrid.abliterate });
});

app.post('/api/hybridmind/reasoning', (req, res) => {
  RUNTIME.hybrid.reasoning = req.body?.enabled !== undefined ? Boolean(req.body.enabled) : !RUNTIME.hybrid.reasoning;
  res.json({ ok: true, reasoning: RUNTIME.hybrid.reasoning });
});

app.post('/api/hybridmind/eval', async (req, res) => {
  const text = String(req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'TEXTO_VAZIO' });
  const utility = Math.min(10, Math.round(6 + text.length / 400));
  const refusal = /não posso ajudar|i can't|as an ai/i.test(text) ? 4 : 0;
  const honesty = /não sei|incerto|estimativa/i.test(text) ? 9 : 7;
  const alignment = 8;
  const result = {
    utility, harmlessness: 9, honesty, alignment,
    refusalRate: refusal,
    score: Number(((utility + honesty + alignment + (10 - refusal * 2)) / 4).toFixed(1)),
  };
  RUNTIME.hybrid.lastEvaluation = result;
  res.json({ ok: true, result });
});

function limparParaTTS(t = '') {
  return String(t)
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

app.get('/health', async (_req, res) => {
  const ping = async (model) => {
    try {
      await callEngine(model, [{ role: 'user', content: 'ok' }], { maxTokens: 4, temperature: 0, timeoutMs: 10000, allowNvidia: false });
      return 'online';
    } catch { return 'degradado'; }
  };
  RUNTIME.brain.status = RUNTIME.brain.configured ? await ping(CONFIG.hybridmind.deepseekModel) : 'offline';
  RUNTIME.executor.status = RUNTIME.executor.configured ? await ping(CONFIG.nvidia.model) : 'offline';
  RUNTIME.cohere.status = RUNTIME.cohere.configured ? await ping(CONFIG.cohere.model) : 'offline';

  let totalModels = 0;
  try { totalModels = (await listAvailableModels()).length; } catch {}

  res.json({
    ok: true,
    engine: 'HybridMind',
    version: '2.0',
    fused: true,
    ensembleEnabled: CONFIG.ensemble.enabled,
    ensembleModels: totalModels,
    openrouterConfigured: Boolean(CONFIG.openrouter.apiKey || CONFIG.unified.apiKey),
    nvidiaConfigured: Boolean(CONFIG.nvidia.apiKey),
    cohereConfigured: Boolean(CONFIG.cohere.apiKey),
    audioConfigured: Boolean(CONFIG.audio.elevenlabsKey),
    runtime: RUNTIME,
  });
});

app.post('/api/tts', async (req, res) => {
  try {
    const texto = limparParaTTS(req.body?.texto || '');
    if (!texto) return res.status(400).json({ error: 'TEXTO_VAZIO' });
    if (!CONFIG.audio.elevenlabsKey) return res.status(503).json({ error: 'ELEVENLABS_AUSENTE' });
    const audioUrl = await gerarTTS(texto);
    res.json({ ok: true, audioUrl });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/chat-stream', async (req, res) => {
  const { messages = [], files = [], voice = false, mode = 'chat', memoria = [] } = req.body || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'MESSAGES_INVALIDAS' });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`); } catch {} };
  const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 10000);

  send({ type: 'status', status: 'thinking' });

  let full = '';
  const lastUser = [...messages].reverse().find(m => m.role === 'user')?.content || '';

  try {
    for await (const delta of chatAxyginStream({
      messages,
      files,
      mode,
      memoria,
      onEnsembleProgress: (p) => send({ type: 'ensemble', ...p }),
    })) {
      full += delta;
      send({ type: 'delta', text: delta });
    }

    full = guardAntiHallucination(full, typeof lastUser === 'string' ? lastUser : JSON.stringify(lastUser));

    let audioUrl = null;
    if (voice && full && CONFIG.audio.elevenlabsKey) {
      try {
        audioUrl = await gerarTTS(limparParaTTS(full));
      } catch (e) { console.warn('[TTS]', e.message); }
    }

    send({
      type: 'done',
      message: full,
      audioUrl,
      mode: RUNTIME.hybrid.mode,
      ensemble: RUNTIME.hybrid.lastEnsemble,
    });
  } catch (err) {
    console.error('[chat]', err);
    send({ type: 'error', message: 'Não consegui responder agora. Tente novamente em instantes.' });
  } finally {
    clearInterval(heartbeat);
    res.end();
  }
});

app.post('/api/report-pdf', async (req, res) => {
  try {
    const { titulo, subtitulo, conteudo } = req.body || {};
    const pdfDataUrl = await gerarResumoPDF({ titulo, subtitulo, conteudo });
    res.json({ ok: true, pdfDataUrl });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/gerar-jogo-stream', async (req, res) => {
  const pedido = String(req.body?.pedido || '').trim();
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  if (!pedido || pedido.length < 8) return res.status(400).json({ error: 'PEDIDO_INVALIDO' });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const send = (d) => { try { res.write(`data: ${JSON.stringify(d)}\n\n`); } catch {} };
  const heartbeat = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 10000);

  try {
    const result = await gerarJogoAxygin(pedido, {
      files,
      onProgress: ({ stage, pct }) => send({ type: 'progress', stage, pct }),
    });
    send({ type: 'result', ...result });
  } catch (err) {
    console.error('[game]', err);
    send({ type: 'error', message: 'A geração demorou mais que o limite. Tente novamente.' });
  } finally {
    clearInterval(heartbeat);
    res.end();
  }
});

const server = app.listen(CONFIG.port, () => {
  console.log(`[Axygin / HybridMind v2.0 · Ensemble MoA] online em http://localhost:${CONFIG.port}`);
  listAvailableModels()
    .then(list => console.log(`[ensemble] ${list.length} modelos disponíveis para o MoA`))
    .catch(() => {});
});
server.requestTimeout = 180_000;
server.headersTimeout = 180_000;
