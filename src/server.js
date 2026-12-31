import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG, RUNTIME, getEngineCatalog } from './config.js';
import { callEngine } from './engines.js';
import { chatAxyginStream, gerarResumoPDF, guardAntiHallucination, listAvailableModels } from './pipeline.js';
import { gerarArtefatoForge, gerarImagem, gerarStoryboardVideo } from './forge.js';
import { gerarTTS } from './audio.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '30mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/engines', (_req, res) => res.json(getEngineCatalog()));

app.get('/api/ensemble/models', async (_req, res) => {
  try {
    const all = await listAvailableModels();
    res.json({ ok: true, total: all.length, cap: CONFIG.ensemble.maxModels, concurrency: CONFIG.ensemble.concurrency, models: all });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.get('/health', async (_req, res) => {
  const ping = async (m) => { try { await callEngine(m, [{ role: 'user', content: 'ok' }], { maxTokens: 4, temperature: 0, timeoutMs: 8000 }); return 'online'; } catch { return 'degradado'; } };
  RUNTIME.brain.status = RUNTIME.brain.configured ? await ping(CONFIG.hybridmind.deepseekModel) : 'offline';
  RUNTIME.executor.status = RUNTIME.executor.configured ? await ping(CONFIG.nvidia.model) : 'offline';
  RUNTIME.cohere.status = RUNTIME.cohere.configured ? await ping(CONFIG.cohere.model) : 'offline';
  let total = 0; try { total = (await listAvailableModels()).length; } catch {}
  res.json({ ok: true, engine: 'HybridMind/Forge', ensembleModels: total, ensembleCap: CONFIG.ensemble.maxModels, openrouterConfigured: Boolean(CONFIG.openrouter.apiKey || CONFIG.unified.apiKey), audioConfigured: Boolean(CONFIG.audio.elevenlabsKey) });
});

app.post('/api/tts', async (req, res) => {
  try {
    const texto = String(req.body?.texto || '').replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!texto) return res.status(400).json({ error: 'TEXTO_VAZIO' });
    if (!CONFIG.audio.elevenlabsKey) return res.status(503).json({ error: 'ELEVENLABS_AUSENTE' });
    res.json({ ok: true, audioUrl: await gerarTTS(texto) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/image', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || req.body?.pedido || '').trim();
    if (!prompt) return res.status(400).json({ error: 'PROMPT_VAZIO' });
    const out = await gerarImagem(prompt, { width: Number(req.body?.width) || 1024, height: Number(req.body?.height) || 1024 });
    res.json(out);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/chat-stream', async (req, res) => {
  const { messages = [], files = [], voice = false, mode = 'chat', memoria = [] } = req.body || {};
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: 'MESSAGES_INVALIDAS' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`); } catch {} };
  const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 8000);
  send({ type: 'status', status: 'thinking' });
  let full = '';
  const lastUser = [...messages].reverse().find(m => m.role === 'user')?.content || '';
  try {
    for await (const delta of chatAxyginStream({ messages, files, mode, memoria, onEnsembleProgress: (p) => send({ type: 'ensemble', ...p }) })) {
      full += delta;
      send({ type: 'delta', text: delta });
    }
    full = guardAntiHallucination(full, typeof lastUser === 'string' ? lastUser : '');
    let audioUrl = null;
    if (voice && full && CONFIG.audio.elevenlabsKey) {
      try { audioUrl = await gerarTTS(full.replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300)); } catch {}
    }
    send({ type: 'done', message: full, audioUrl, mode: RUNTIME.hybrid.mode, ensemble: RUNTIME.hybrid.lastEnsemble });
  } catch (err) {
    console.error('[chat]', err);
    send({ type: 'error', message: 'Não consegui responder agora. Tente novamente.' });
  } finally { clearInterval(hb); res.end(); }
});

app.post('/api/forge/artifact', async (req, res) => {
  const pedido = String(req.body?.pedido || '').trim();
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  if (!pedido || pedido.length < 6) return res.status(400).json({ error: 'PEDIDO_INVALIDO' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`); } catch {} };
  const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 8000);
  try {
    const result = await gerarArtefatoForge(pedido, { files, onProgress: (p) => send({ type: 'progress', ...p }) });
    send({ type: 'result', ...result });
  } catch (err) { console.error('[forge]', err); send({ type: 'error', message: err.message || 'Erro no Forge' }); }
  finally { clearInterval(hb); res.end(); }
});

app.post('/api/forge/video', async (req, res) => {
  const pedido = String(req.body?.pedido || '').trim();
  if (!pedido || pedido.length < 4) return res.status(400).json({ error: 'PEDIDO_INVALIDO' });
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`); } catch {} };
  const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 8000);
  try {
    const result = await gerarStoryboardVideo(pedido, { onProgress: (p) => send({ type: 'progress', ...p }) });
    send({ type: 'result', ...result });
  } catch (err) { console.error('[forge video]', err); send({ type: 'error', message: err.message || 'Erro no storyboard' }); }
  finally { clearInterval(hb); res.end(); }
});

app.post('/api/report-pdf', async (req, res) => {
  try {
    const { titulo, subtitulo, conteudo } = req.body || {};
    res.json({ ok: true, pdfDataUrl: await gerarResumoPDF({ titulo, subtitulo, conteudo }) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

const server = app.listen(CONFIG.port, () => {
  console.log(`[Axygin HybridMind + Forge] online em http://localhost:${CONFIG.port} | MoA cap=${CONFIG.ensemble.maxModels || 'ALL'} | conc=${CONFIG.ensemble.concurrency}`);
  listAvailableModels().then(l => console.log(`[models] ${l.length} modelos ativos`)).catch(() => {});
});
server.requestTimeout = 300_000;
server.headersTimeout = 300_000;
