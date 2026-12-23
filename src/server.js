import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG, RUNTIME, getEngineCatalog } from './config.js';
import { callEngine, refreshModelCatalog } from './engines.js';
import {
  gerarJogoAxygin,
  chatAxyginStream,
  gerarResumoPDF,
  guardAntiHallucination,
} from './pipeline.js';
import { gerarTTS } from './audio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: '30mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Catálogo do núcleo fundido (sem troca manual)
app.get('/api/engines', (_req, res) => res.json(getEngineCatalog()));

// Health-check real: testa os provedores ativos e reporta online/degradado/offline
app.get('/health', async (_req, res) => {
  await refreshModelCatalog(true);

  const ping = async (model) => {
    try {
      await callEngine(
        model,
        [{ role: 'user', content: 'Responda apenas: ok' }],
        { maxTokens: 4, temperature: 0 }
      );
      return 'online';
    } catch {
      return 'degradado';
    }
  };

  RUNTIME.brain.status = RUNTIME.brain.configured
    ? await ping(RUNTIME.brain.model)
    : 'offline';

  RUNTIME.executor.status = RUNTIME.executor.configured
    ? await ping(RUNTIME.executor.model)
    : 'offline';

  RUNTIME.cohere.status = RUNTIME.cohere.configured
    ? await ping(RUNTIME.cohere.model)
    : 'offline';

  RUNTIME.audio.status = CONFIG.audio.elevenlabsKey ? 'online' : 'procedural';
  RUNTIME.assets.status = 'online';

  res.json({
    ok: true,
    engine: 'VENICE-CORE',
    fused: true,
    version: '5.0',
    openrouterConfigured: Boolean(CONFIG.openrouter.apiKey),
    nvidiaConfigured: Boolean(CONFIG.nvidia.apiKey),
    cohereConfigured: Boolean(CONFIG.cohere.apiKey),
    audioConfigured: Boolean(CONFIG.audio.elevenlabsKey),
    ttsVoiceId: CONFIG.audio.ttsVoiceId,
    runtime: RUNTIME,
  });
});

// ============================================================
// TTS sob demanda (botão 🔊 do topo e respostas)
// ============================================================
app.post('/api/tts', async (req, res) => {
  try {
    const texto = (req.body?.texto || '').toString().trim().slice(0, 450);
    if (!texto) {
      return res.status(400).json({ error: 'TEXTO_VAZIO', message: 'Envie um texto para a voz.' });
    }
    if (!CONFIG.audio.elevenlabsKey) {
      return res.status(503).json({
        error: 'ELEVENLABS_AUSENTE',
        message: 'ELEVENLABS_API_KEY não configurada. O rosto usa sincronia simulada e o jogo usa Web Audio procedural.',
      });
    }
    const audioUrl = await gerarTTS(texto);
    res.json({ ok: true, audioUrl, voiceId: CONFIG.audio.ttsVoiceId });
  } catch (err) {
    console.error('[TTS]', err);
    res.status(500).json({ error: 'TTS_ERROR', message: err.message || 'Falha ao gerar voz' });
  }
});

// ============================================================
// CHAT STREAM (SSE)
// ============================================================
app.post('/api/chat-stream', async (req, res) => {
  const { messages = [], files = [], voice = false, mode = 'chat' } = req.body || {};

  if (!Array.isArray(messages) || !messages.length) {
    return res.status(400).json({ error: 'MESSAGES_INVALIDAS' });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
  send({ type: 'status', status: 'thinking' });

  let full = '';
  const lastUser = [...messages].reverse().find(m => m.role === 'user')?.content || '';
  const t0 = Date.now();

  try {
    for await (const delta of chatAxyginStream({ messages, files, mode })) {
      full += delta;
      send({ type: 'delta', text: delta });
    }

    full = guardAntiHallucination(full, lastUser, mode);

    let audioUrl = null;
    if (voice && full && CONFIG.audio.elevenlabsKey) {
      try {
        const falaTag = full.match(/<fala_jarvis>([\s\S]*?)<\/fala_jarvis>/i)?.[1];
        const resumoTags = full
          .replace(/<relatorio_tecnico>[\s\S]*?<\/relatorio_tecnico>/gi, '')
          .replace(/<fala_jarvis>[\s\S]*?<\/fala_jarvis>/gi, '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const fala = (falaTag || resumoTags || full).slice(0, 320);
        audioUrl = await gerarTTS(fala);
      } catch (e) {
        console.warn('[chat TTS]', e.message);
      }
    }

    const elapsed = Date.now() - t0;
    RUNTIME.brain.latencyMs = Math.round(elapsed);

    send({
      type: 'done',
      message: full,
      audioUrl,
      latencyMs: elapsed,
      provider: RUNTIME.brain.provider,
      model: RUNTIME.brain.model,
    });
  } catch (err) {
    console.error('[chat]', err);
    send({ type: 'error', message: err.message || 'Erro no chat' });
  } finally {
    res.end();
  }
});

// ============================================================
// PDF EXECUTIVO REAL
// ============================================================
app.post('/api/report-pdf', async (req, res) => {
  try {
    const { titulo, subtitulo, conteudo } = req.body || {};
    const pdfDataUrl = await gerarResumoPDF({ titulo, subtitulo, conteudo });
    res.json({ ok: true, pdfDataUrl });
  } catch (err) {
    res.status(500).json({ error: 'PDF_ERROR', message: err.message });
  }
});

// ============================================================
// GERAR JOGO 3D STREAM (SSE)
// ============================================================
app.post('/api/gerar-jogo-stream', async (req, res) => {
  const pedido = (req.body?.pedido || '').toString().trim();
  const files = Array.isArray(req.body?.files) ? req.body.files : [];

  if (!pedido || pedido.length < 8) {
    return res.status(400).json({
      error: 'PEDIDO_INVALIDO',
      message: 'Descreva o jogo com pelo menos 8 caracteres.',
    });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  const send = (d) => res.write(`data: ${JSON.stringify(d)}\n\n`);

  try {
    const result = await gerarJogoAxygin(pedido, {
      files,
      onProgress: ({ stage, pct }) => send({ type: 'progress', stage, pct }),
    });
    send({ type: 'result', ...result });
  } catch (err) {
    console.error('[game]', err);
    send({ type: 'error', message: err.message || 'Erro na geração' });
  } finally {
    res.end();
  }
});

const server = app.listen(CONFIG.port, () => {
  console.log(`[VENICE-CORE / Axygin] online em http://localhost:${CONFIG.port}`);
});

server.requestTimeout = 180_000;
server.headersTimeout = 180_000;
