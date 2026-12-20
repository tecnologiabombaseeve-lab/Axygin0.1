import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONFIG,
  RUNTIME,
  MODEL_CATALOG,
  ENGINES,
  getEngineCatalog,
} from './config.js';
import {
  gerarJogoAxygin,
  chatAxyginStream,
  gerarResumoPDF,
} from './pipeline.js';
import { gerarTTS } from './audio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: '30mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Catálogo + runtime atual dos motores
app.get('/api/engines', (_req, res) => {
  res.json(getEngineCatalog());
});

// Troca + salva configuração imediatamente em runtime (Cérebro e Executor)
app.post('/api/engines/config', (req, res) => {
  const { brainModel, executorModel } = req.body || {};

  const allModels = [...MODEL_CATALOG.openrouter, ...MODEL_CATALOG.nvidia];

  if (brainModel) {
    const found = allModels.find(m => m.id === brainModel);
    RUNTIME.brain.model = brainModel;
    RUNTIME.brain.provider = found?.provider?.toLowerCase().includes('nvidia') ? 'nvidia' : 'openrouter';
    if (found) {
      RUNTIME.brain.context = found.context;
      RUNTIME.brain.latencyMs = found.baseLatency;
    }
  }

  if (executorModel) {
    const found = allModels.find(m => m.id === executorModel);
    RUNTIME.executor.model = executorModel;
    RUNTIME.executor.provider = found?.provider?.toLowerCase().includes('openrouter') ? 'openrouter' : 'nvidia';
    if (found) {
      RUNTIME.executor.context = found.context;
      RUNTIME.executor.latencyMs = found.baseLatency;
    }
  }

  res.json({
    ok: true,
    message: 'Alterações aplicadas imediatamente ao agente.',
    runtime: RUNTIME,
    configured: {
      openrouter: Boolean(CONFIG.openrouter.apiKey),
      nvidia: Boolean(CONFIG.nvidia.apiKey),
      elevenlabs: Boolean(CONFIG.audio.elevenlabsKey),
    },
  });
});

// ============================================================
// CHAT STREAM (SSE)
// ============================================================
app.post('/api/chat-stream', async (req, res) => {
  const {
    messages = [],
    model,
    executorModel,
    files = [],
    voice = false,
    mode = 'chat',
  } = req.body || {};

  if (!Array.isArray(messages) || !messages.length) {
    return res.status(400).json({ error: 'MESSAGES_INVALIDAS' });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  send({ type: 'status', status: 'thinking' });

  let fullText = '';
  const t0 = Date.now();

  try {
    for await (const delta of chatAxyginStream({
      messages,
      brainModel: model || RUNTIME.brain.model,
      executorModel: executorModel || RUNTIME.executor.model,
      files,
      mode,
    })) {
      fullText += delta;
      send({ type: 'delta', text: delta });
    }

    const elapsed = Date.now() - t0;
    RUNTIME.brain.latencyMs = Math.round(elapsed);

    let audioUrl = null;
    if (voice && fullText && CONFIG.audio.elevenlabsKey) {
      try {
        const trecho = fullText.replace(/\s+/g, ' ').slice(0, 320);
        audioUrl = await gerarTTS(trecho);
      } catch (e) {
        console.warn('[AXYGIN] TTS chat falhou:', e.message);
      }
    }

    send({
      type: 'done',
      message: fullText,
      audioUrl,
      latencyMs: elapsed,
      model: model || RUNTIME.brain.model,
      provider: RUNTIME.brain.provider,
    });
  } catch (err) {
    console.error('[AXYGIN] chat error:', err);
    send({ type: 'error', message: err?.message || 'Erro no chat' });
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
    const pdfDataUrl = await gerarResumoPDF({
      titulo: titulo || 'Resumo Executivo — Axygin',
      subtitulo: subtitulo || new Date().toLocaleString('pt-BR'),
      conteudo: conteudo || '',
    });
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

  const send = (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);

  try {
    const result = await gerarJogoAxygin(pedido, {
      files,
      onProgress: ({ stage, pct }) => send({ type: 'progress', stage, pct }),
    });
    send({ type: 'result', ...result });
  } catch (err) {
    console.error('[AXYGIN] pipeline error:', err);
    send({ type: 'error', message: err?.message || 'Erro na geração' });
  } finally {
    res.end();
  }
});

// Fallback síncrono
app.post('/api/gerar-jogo', async (req, res) => {
  const pedido = (req.body?.pedido || '').toString().trim();
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  if (!pedido || pedido.length < 8) {
    return res.status(400).json({ error: 'PEDIDO_INVALIDO' });
  }
  try {
    const result = await gerarJogoAxygin(pedido, { files });
    res.json(result);
  } catch (err) {
    console.error('[AXYGIN] error:', err);
    res.status(500).json({ error: 'PIPELINE_ERROR', message: err?.message });
  }
});

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    engine: 'Axygin',
    mode: '3D-open-world + corporate-assistant',
    openrouterConfigured: Boolean(CONFIG.openrouter.apiKey),
    nvidiaConfigured: Boolean(CONFIG.nvidia.apiKey),
    audioConfigured: Boolean(CONFIG.audio.elevenlabsKey),
    runtime: RUNTIME,
  });
});

const server = app.listen(CONFIG.port, () => {
  console.log(`[AXYGIN] motor 3D + assistente online em http://localhost:${CONFIG.port}`);
});

server.requestTimeout = 130_000;
server.headersTimeout = 130_000;
