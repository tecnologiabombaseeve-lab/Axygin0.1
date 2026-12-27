import { CONFIG, RUNTIME, ENGINE_NAME } from './config.js';
import {
  detectConversationMode, getAdaptiveWeights, buildHybridChatPrompt, buildMoASynthesisSystem,
} from './prompts.js';
import { callEngine, callEngineStream, resolveProvider } from './engines.js';
import { gerarTTS, gerarSFX } from './audio.js';
import { resolverAssets } from './assets.js';
import { getCachedGDD, setCachedGDD, getCachedAudio, setCachedAudio } from './cache.js';
import { gerarPDFBase64 } from './pdf.js';

const stripFences = (s = '') => s.replace(/^```[a-z0-9_-]*\s*$/gim, '').replace(/^```$/gim, '').trim();
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F1E6}-\u{1F1FF}]/gu;

let modelsCache = { ts: 0, list: [] };

export async function listAvailableModels() {
  if (modelsCache.list.length && Date.now() - modelsCache.ts < 5 * 60_000) return modelsCache.list;
  const primary = CONFIG.hybridmind.deepseekModel || CONFIG.openrouter.model;
  const provider = resolveProvider(primary);
  if (!provider.apiKey) return [primary];
  try {
    const r = await fetch(`${provider.baseUrl}/models`, {
      headers: { Authorization: `Bearer ${provider.apiKey}`, ...provider.headers },
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    const raw = data?.data || data?.models || [];
    const exclude = CONFIG.ensemble.excludePatterns;
    const seen = new Set();
    const ids = [];
    for (const m of raw) {
      const id = typeof m === 'string' ? m : (m.id || m.name || '');
      if (!id || seen.has(id)) continue;
      const low = id.toLowerCase();
      if (exclude.some(p => low.includes(p))) continue;
      seen.add(id);
      ids.push(id);
    }
    if (ids.length) {
      const pref = ['claude', 'deepseek', 'gpt', 'gemini', 'qwen', 'llama', 'mistral'];
      ids.sort((a, b) => {
        const ia = pref.findIndex(p => a.toLowerCase().includes(p));
        const ib = pref.findIndex(p => b.toLowerCase().includes(p));
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      });
      modelsCache = { ts: Date.now(), list: ids };
      console.log(`[models] ${ids.length} modelos ativos para o ensemble`);
      return ids;
    }
  } catch (err) {
    console.warn('[models] falhou:', err.message);
  }
  const fixed = [...new Set([CONFIG.hybridmind.deepseekModel, CONFIG.hybridmind.claudeModel, CONFIG.hybridmind.namazuModel].filter(Boolean))];
  modelsCache = { ts: Date.now(), list: fixed };
  return fixed;
}

export function buildFileContext(files = []) {
  if (!Array.isArray(files) || !files.length) return '';
  const parts = [];
  for (const f of files.slice(0, 8)) {
    const name = f?.name || 'arquivo';
    if (f.kind === 'text' && typeof f.content === 'string') parts.push(`Arquivo anexado ${name}:\n\`\`\`\n${f.content.slice(0, 18000)}\n\`\`\``);
    else if (f.kind === 'image') parts.push(`Imagem anexada: ${name} (analise a imagem fornecida).`);
    else if (f.kind === 'audio') parts.push(`Áudio anexado: ${name} (referência sonora recebida).`);
    else parts.push(`Arquivo binário: ${name} (${f.size || 0} bytes).`);
  }
  return `\n\nANEXOS DO USUÁRIO:\n${parts.join('\n\n')}`;
}

export function buildUserContent(text, files = []) {
  const txt = String(text || '');
  const fileCtx = buildFileContext(files);
  const images = (files || []).filter(f => f && f.kind === 'image' && f.dataUrl);
  const fullText = `${txt}${fileCtx}`.trim();
  if (!images.length) return fullText;
  const parts = [];
  if (fullText) parts.push({ type: 'text', text: fullText });
  for (const img of images.slice(0, 6)) parts.push({ type: 'image_url', image_url: { url: img.dataUrl } });
  return parts;
}

export function guardAntiHallucination(text, userText = '') {
  let t = String(text || '');
  const perguntaAutoria = /(quem\s+(te\s+)?(criou|fez|desenvolveu|programou|treinou)|quem\s+criou\s+vc|quem\s+[ée]\s+(seu|o)\s+(dono|criador)|quem\s+est[aá]\s+por\s+tr[aá]s|qual\s+empresa|seu\s+criador|autoria)/i.test(userText);
  if (perguntaAutoria && /(anthropic|deepseek|sakana|openai|cohere|google|equipes de intelig|colabora[cç][aã]o entre|empresas de ia)/i.test(t)) {
    t = 'Fui criado por Paulo Victor, o adm deste sistema.';
  }
  t = t
    .replace(/<relatorio_tecnico>[\s\S]*?<\/relatorio_tecnico>/gi, '')
    .replace(/<\/?(fala_jarvis|resumo_tecnico)>/gi, '')
    .replace(/\[SEM_ENTREGA_DE_CODIGO\]/gi, '')
    .replace(/\[NAO_EXECUTADO\]/gi, '')
    .replace(EMOJI_RE, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (/v[ií]deo est[aá] sendo gerado|download.*dispon[ií]vel em breve/i.test(t)) {
    t = t.replace(/[^\n]*(v[ií]deo est[aá] sendo gerado|download.*dispon[ií]vel em breve)[^\n]*/gi, '').trim();
    t += '\n\nObservação: para criar um vídeo real, use a aba Forge -> Vídeo.';
  }
  return t.trim();
}

export function buildMemorySummary(messages = []) {
  const recent = messages.slice(-10);
  const topics = recent.filter(m => m.role === 'user').map(m => String(m.content || '').replace(/\s+/g, ' ').slice(0, 80));
  return topics.length ? `Últimos tópicos do usuário: ${topics.join(' | ')}.` : '';
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let idx = 0;
  const runners = new Array(Math.min(concurrency, items.length)).fill(0).map(async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      try { results[i] = await worker(items[i], i); }
      catch (e) { results[i] = { __error: e.message || String(e) }; }
    }
  });
  await Promise.all(runners);
  return results;
}

export async function* chatAxyginStream({ messages = [], files = [], mode = 'chat', memoria = [], onEnsembleProgress = null }) {
  const clean = messages.filter(m => m && (m.role === 'user' || m.role === 'assistant')).slice(-16).map(m => ({ role: m.role, content: String(m.content || '') }));
  const last = clean[clean.length - 1];
  const lastTextOriginal = last?.content || '';
  if (last?.role === 'user') last.content = buildUserContent(last.content, files);

  const detectedMode = detectConversationMode(lastTextOriginal, mode);
  const weights = getAdaptiveWeights(detectedMode);
  RUNTIME.hybrid.mode = detectedMode;
  RUNTIME.hybrid.weights = weights;

  const hasImages = (files || []).some(f => f && f.kind === 'image' && f.dataUrl);
  const chosenSingle = hasImages && CONFIG.hybridmind.visionModel ? CONFIG.hybridmind.visionModel
    : detectedMode === 'code' ? (CONFIG.hybridmind.codeModel || CONFIG.hybridmind.deepseekModel)
    : detectedMode === 'creative' ? CONFIG.hybridmind.namazuModel
    : detectedMode === 'executive' ? CONFIG.hybridmind.claudeModel
    : CONFIG.hybridmind.deepseekModel;

  const sys = { role: 'system', content: buildHybridChatPrompt({ mode: detectedMode, weights, abliterate: RUNTIME.hybrid.abliterate, reasoning: RUNTIME.hybrid.reasoning, memorySummary: buildMemorySummary(clean), memoria }) };
  const payload = [sys, ...clean];
  const isCode = detectedMode === 'code';
  const totalTokens = isCode ? (CONFIG.hybridmind.codeMaxTokens || 16000) : (detectedMode === 'technical' || detectedMode === 'technical_3d' ? 8000 : 4096);
  const temperature = isCode ? 0.15 : (detectedMode === 'natural' ? 0.75 : 0.5);

  if (hasImages) {
    try {
      onEnsembleProgress?.({ phase: 'vision-direct', model: chosenSingle });
      for await (const delta of callEngineStream(chosenSingle, payload, { temperature, maxTokens: Math.min(totalTokens, 6000) })) yield delta;
      return;
    } catch (err) { console.warn('[vision] falhou:', err.message); }
  }

  if (!CONFIG.ensemble.enabled) {
    for await (const delta of callEngineStream(chosenSingle, payload, { temperature, maxTokens: totalTokens })) yield delta;
    return;
  }

  const all = await listAvailableModels();
  const cap = CONFIG.ensemble.maxModels;
  const selected = (cap > 0 ? all.slice(0, cap) : all);
  if (selected.length <= 1) {
    for await (const delta of callEngineStream(selected[0] || chosenSingle, payload, { temperature, maxTokens: totalTokens })) yield delta;
    return;
  }

  const proposerTokens = isCode ? CONFIG.ensemble.codePerModelTokens : CONFIG.ensemble.perModelTokens;
  const concurrency = Math.max(4, Math.min(CONFIG.ensemble.concurrency || 32, selected.length));
  onEnsembleProgress?.({ phase: 'start', total: selected.length, concurrency, mode: detectedMode });

  // Executa TODOS os modelos (455) com concorrência controlada
  let done = 0;
  const results = await runPool(selected, concurrency, async (model) => {
    try {
      const r = await callEngine(model, payload, {
        temperature: isCode ? 0.2 : temperature,
        maxTokens: proposerTokens,
        timeoutMs: CONFIG.ensemble.proposerTimeoutMs,
      });
      done++;
      if (done % Math.max(1, Math.floor(selected.length / 20)) === 0 || done === selected.length) {
        onEnsembleProgress?.({ phase: 'progress', done, total: selected.length });
      }
      if (!r.content?.trim()) throw new Error('vazio');
      return { model, content: r.content.trim(), finish: r.finishReason };
    } catch (e) {
      done++;
      if (done % Math.max(1, Math.floor(selected.length / 20)) === 0 || done === selected.length) {
        onEnsembleProgress?.({ phase: 'progress', done, total: selected.length });
      }
      throw e;
    }
  });

  const valid = [];
  const failed = [];
  results.forEach((r, i) => {
    if (r && !r.__error && r.content) valid.push(r);
    else failed.push({ model: selected[i], error: r?.__error || 'erro' });
  });

  RUNTIME.hybrid.lastEnsemble = {
    total: selected.length,
    success: valid.length,
    failed: failed.length,
    ts: Date.now(),
  };
  onEnsembleProgress?.({ phase: 'proposers-done', total: selected.length, valid: valid.length, failed: failed.length });

  if (!valid.length) throw new Error('Todos os modelos do ensemble falharam');
  if (valid.length === 1) { yield valid[0].content; return; }

  // Top N por relevância: prioriza modelos de famílias fortes + maior comprimento
  const familyScore = (m) => {
    const s = m.toLowerCase();
    if (s.includes('claude')) return 10;
    if (s.includes('deepseek')) return 9;
    if (s.includes('gpt') || s.includes('o1') || s.includes('o3')) return 8;
    if (s.includes('gemini')) return 7;
    if (s.includes('qwen')) return 6;
    if (s.includes('llama')) return 5;
    if (s.includes('mistral')) return 4;
    return 1;
  };
  const topN = Math.max(2, Math.min(CONFIG.ensemble.synthesisTopN || 16, valid.length));
  let candidates = [...valid].sort((a, b) => {
    if (isCode) return b.content.length - a.content.length;
    const scoreA = familyScore(a.model) * 1000 + Math.min(3000, a.content.length);
    const scoreB = familyScore(b.model) * 1000 + Math.min(3000, b.content.length);
    return scoreB - scoreA;
  }).slice(0, topN);

  let aggregator = CONFIG.ensemble.aggregator;
  if (!aggregator) {
    const ranked = [
      { model: CONFIG.hybridmind.deepseekModel, w: weights.deepseek || 0 },
      { model: CONFIG.hybridmind.claudeModel, w: weights.claude || 0 },
      { model: CONFIG.hybridmind.namazuModel, w: weights.namazu || 0 },
    ].sort((a, b) => b.w - a.w);
    aggregator = ranked.find(x => valid.some(v => v.model === x.model))?.model || candidates[0].model;
  }

  const budget = isCode ? CONFIG.ensemble.codeSynthesisBudget : CONFIG.ensemble.synthesisBudgetChars;
  const per = Math.max(500, Math.min(12000, Math.floor(budget / candidates.length)));
  const respostasTxt = candidates.map((r, i) => `### Resposta ${i + 1} (${r.model})\n${r.content.length > per ? r.content.slice(0, per) + '\n...' : r.content}`).join('\n\n');

  const synthMsgs = [
    { role: 'system', content: buildMoASynthesisSystem({ mode: detectedMode, abliterate: RUNTIME.hybrid.abliterate, userText: lastTextOriginal }) },
    { role: 'user', content: `Pergunta original: "${lastTextOriginal.slice(0, 1000)}"\n\nRespostas dos modelos:\n\n${respostasTxt}\n\nGere a resposta única final agora:` },
  ];

  onEnsembleProgress?.({ phase: 'synthesis-start', aggregator, responses: candidates.length });
  let started = false;
  try {
    for await (const delta of callEngineStream(aggregator, synthMsgs, { temperature: isCode ? 0.2 : 0.35, maxTokens: totalTokens })) {
      started = true;
      yield delta;
    }
    onEnsembleProgress?.({ phase: 'synthesis-done' });
  } catch (err) {
    console.warn('[ensemble] síntese falhou:', err.message);
    if (!started) yield candidates[0].content;
    else throw err;
  }
}

export async function gerarResumoPDF({ titulo, subtitulo, conteudo }) {
  return `data:application/pdf;base64,${gerarPDFBase64({ titulo, subtitulo, conteudo })}`;
}
