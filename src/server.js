import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG, RUNTIME, getEngineCatalog } from './config.js';
import { callEngine, refreshModelCatalog } from './engines.js';
import { gerarJogoAxygin, chatAxyginStream, gerarResumoPDF, guardAntiHallucination } from './pipeline.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(express.json({ limit: '30mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/engines', (_req, res) => res.json(getEngineCatalog()));

app.get('/health', async (_req, res) => {
  await refreshModelCatalog(true);
  const ping = async (model) => {
    try {
      await callEngine(model, [{ role: 'user', content: 'Responda apenas: ok' }], { maxTokens: 4, temperature: 0 });
      return 'online';
    } catch {
      return 'degradado';
    }
  };

  RUNTIME.brain.status = RUNTIME.brain.configured ? await ping(RUNTIME.brain.model) : 'offline';
  RUNTIME.executor.status = RUNTIME.executor.configured ? await ping(RUNTIME.executor.model) : 'offline';
  RUNTIME.cohere.status = RUNTIME.cohere.configured ? await ping(RUNTIME.cohere.model) : 'offline';
  RUNTIME.audio.status = 'online';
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
    runtime: RUNTIME,
  });
});

app.post('/api/chat-stream', async (req, res) => {
  const { messages = [], files = [], voice = false, mode = 'chat' } = req.body || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'MESSAGES_INVALIDAS' });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
  send({ type: 'status', status: 'thinking' });

  let full = '';
  const lastUser = [...messages].reverse().find(m => m.role === 'user')?.content || '';

  try {
    for await (const delta of chatAxyginStream({ messages, files, mode })) {
      full += delta;
      send({ type: 'delta', text: delta });
    }

    full = guardAntiHallucination(full, lastUser, mode);

    let audioUrl = null;
    if (voice && full && CONFIG.audio.elevenlabsKey) {
      try {
        const fala = (full.match(/<fala_jarvis>([\s\S]*?)<\/fala_jarvis>/i)?.[1] || full)
          .replace(/\s+/g, ' ').slice(0, 320);
        audioUrl = await gerarTTS(fala);
      } catch (e) {
        console.warn('[TTS]', e.message);
      }
    }

    send({ type: 'done', message: full, audioUrl, provider: RUNTIME.brain.provider, model: RUNTIME.brain.model });
  } catch (err) {
    console.error('[chat]', err);
    send({ type: 'error', message: err.message || 'Erro no chat' });
  } finally {
    res.end();
  }
});

app.post('/api/report-pdf', async (req, res) => {
  try {
    const { titulo, subtitulo, conteudo } = req.body || {};
    const pdfDataUrl = await gerarResumoPDF({ titulo, subtitulo, conteudo });
    res.json({ ok: true, pdfDataUrl });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/gerar-jogo-stream', async (req, res) => {
  const pedido = (req.body?.pedido || '').toString().trim();
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  if (!pedido || pedido.length < 8) return res.status(400).json({ error: 'PEDIDO_INVALIDO' });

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
  console.log(`[VENICE-CORE/Axygin] online em http://localhost:${CONFIG.port}`);
});
server.requestTimeout = 130_000;
server.headersTimeout = 130_000;
