import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { CONFIG, getEngineCatalog } from './config.js';
import { runAgentLoop } from './agent.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '8mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/catalog', (_, res) => res.json(getEngineCatalog()));

app.post('/api/chat/agent', async (req, res) => {
  const { message, history = [], userId = 'anon' } = req.body || {};
  if (!message) return res.status(400).json({ error: 'message obrigatório' });

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no'
  });

  const emit = (type, payload) => res.write(`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`);

  try {
    emit('status', { phase: 'thinking', abliterate: CONFIG.abliteration.enabled, mode: CONFIG.agent.mode });
    const result = await runAgentLoop({ userMessage: message, history, emit });
    emit('final', { text: result.finalResponse, artifacts: result.artifacts, stats: result.stats });
  } catch (err) {
    emit('error', { message: String(err?.message || err) });
  } finally {
    res.end();
  }
});

// Proxy opcional de download para esconder URL interna do worker
app.get('/api/download/:token', async (req, res) => {
  try {
    const url = `${CONFIG.sandbox.workerUrl}/download/${req.params.token}`;
    const r = await fetch(url, {
      headers: CONFIG.sandbox.workerToken ? { 'x-worker-token': CONFIG.sandbox.workerToken } : {}
    });
    if (!r.ok) return res.status(r.status).send(await r.text());
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/octet-stream');
    const cd = r.headers.get('content-disposition');
    if (cd) res.setHeader('Content-Disposition', cd);
    const buf = Buffer.from(await r.arrayBuffer());
    res.end(buf);
  } catch (e) {
    res.status(500).json({ error: String(e?.message || e) });
  }
});

app.listen(CONFIG.port, () => console.log(`[Axygin] backend :${CONFIG.port}`));
