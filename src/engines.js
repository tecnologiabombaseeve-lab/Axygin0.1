import { CONFIG, RUNTIME } from './config.js';

const modelCache = {
  nvidia: null,
  openrouter: null,
  cohere: null,
  ts: 0,
};

function isRetryableProviderError(status, bodyText = '') {
  const b = bodyText.toLowerCase();
  return (
    status === 400 ||
    status === 404 ||
    status === 410 ||
    status === 429 ||
    status >= 500 ||
    b.includes('degraded') ||
    b.includes('no longer available') ||
    b.includes('end of life') ||
    b.includes('not found')
  );
}

export function resolveProvider(model) {
  const m = String(model || '');
  if (m.startsWith('nvidia/') || m.includes('nemotron') || m.startsWith('meta/llama')) {
    return { name: 'nvidia', baseUrl: CONFIG.nvidia.baseUrl, apiKey: CONFIG.nvidia.apiKey, headers: {} };
  }
  if (m.startsWith('command-') || m.includes('cohere')) {
    return { name: 'cohere', baseUrl: CONFIG.cohere.baseUrl, apiKey: CONFIG.cohere.apiKey, headers: {} };
  }
  return {
    name: 'openrouter',
    baseUrl: CONFIG.openrouter.baseUrl,
    apiKey: CONFIG.openrouter.apiKey,
    headers: {
      'HTTP-Referer': 'https://axygin0-1.onrender.com',
      'X-Title': 'VENICE-CORE',
    },
  };
}

export async function refreshModelCatalog(force = false) {
  const now = Date.now();
  if (!force && modelCache.ts && now - modelCache.ts < 5 * 60_000) return modelCache;

  const safeJson = async (url, headers) => {
    try {
      const r = await fetch(url, { headers });
      if (!r.ok) return null;
      return await r.json();
    } catch {
      return null;
    }
  };

  if (CONFIG.nvidia.apiKey) {
    const data = await safeJson(`${CONFIG.nvidia.baseUrl}/models`, {
      Authorization: `Bearer ${CONFIG.nvidia.apiKey}`,
    });
    if (Array.isArray(data?.data)) {
      modelCache.nvidia = data.data.map(x => x.id).filter(Boolean);
    }
  }

  if (CONFIG.openrouter.apiKey) {
    const data = await safeJson(`${CONFIG.openrouter.baseUrl}/models`, {
      Authorization: `Bearer ${CONFIG.openrouter.apiKey}`,
    });
    if (Array.isArray(data?.data)) {
      modelCache.openrouter = data.data.map(x => x.id).filter(Boolean);
    }
  }

  if (CONFIG.cohere.apiKey) {
    const data = await safeJson('https://api.cohere.com/v1/models', {
      Authorization: `Bearer ${CONFIG.cohere.apiKey}`,
    });
    if (Array.isArray(data?.models)) {
      modelCache.cohere = data.models.map(x => x.name).filter(Boolean);
    }
  }

  modelCache.ts = now;
  return modelCache;
}

function pickActiveModel(providerName, preferred, fallbacks = []) {
  const list = modelCache[providerName];
  const chain = [preferred, ...fallbacks].filter(Boolean);
  if (!Array.isArray(list) || !list.length) return chain[0];
  const lowerSet = new Map(list.map(id => [id.toLowerCase(), id]));
  for (const cand of chain) {
    const found = lowerSet.get(cand.toLowerCase());
    if (found) return found;
  }
  if (providerName === 'nvidia') {
    const nem = list.find(id => /nemotron/i.test(id));
    if (nem) return nem;
  }
  return chain[0];
}

function normalizeMessages(messages = []) {
  return messages.map(msg => {
    if (Array.isArray(msg.content)) return msg;
    return { role: msg.role, content: String(msg.content ?? '') };
  });
}

async function callCohereV2(model, messages, { temperature = 0.3, maxTokens = 8000 } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.timeoutMs);
  const t0 = Date.now();

  try {
    const sysParts = [];
    const chatMsgs = [];
    for (const m of normalizeMessages(messages)) {
      if (m.role === 'system') sysParts.push(typeof m.content === 'string' ? m.content : JSON.stringify(m.content));
      else chatMsgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
    }

    const body = {
      model,
      messages: chatMsgs,
      temperature,
      max_tokens: maxTokens,
      stream: false,
    };
    if (sysParts.length) body.system = sysParts.join('\n\n');

    const res = await fetch(`${CONFIG.cohere.baseUrl}/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CONFIG.cohere.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const txt = await res.text();
    if (!res.ok) throw new Error(`Cohere ${model}: HTTP ${res.status} ${txt.slice(0, 300)}`);

    const data = JSON.parse(txt);
    const content =
      data?.message?.content?.map?.(c => c?.text || '').join('') ||
      data?.text ||
      '';

    return { content, latencyMs: Date.now() - t0, provider: 'cohere', model };
  } finally {
    clearTimeout(timeout);
  }
}

async function* streamCohereV2(model, messages, { temperature = 0.4, maxTokens = 8000 } = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.timeoutMs);

  try {
    const sysParts = [];
    const chatMsgs = [];
    for (const m of normalizeMessages(messages)) {
      if (m.role === 'system') sysParts.push(typeof m.content === 'string' ? m.content : JSON.stringify(m.content));
      else chatMsgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
    }

    const body = {
      model,
      messages: chatMsgs,
      temperature,
      max_tokens: maxTokens,
      stream: true,
    };
    if (sysParts.length) body.system = sysParts.join('\n\n');

    const res = await fetch(`${CONFIG.cohere.baseUrl}/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CONFIG.cohere.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Cohere stream ${model}: HTTP ${res.status} ${txt.slice(0, 300)}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const json = JSON.parse(payload);
          if (json.type === 'content-delta') {
            const t = json?.delta?.message?.content?.text;
            if (t) yield t;
          } else if (json.type === 'message-end') {
            return;
          }
        } catch {}
      }
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function callOpenAICompatible(providerName, model, messages, { temperature = 0.3, maxTokens = 16000 } = {}) {
  const provider = resolveProvider(model);
  if (!provider.apiKey) throw new Error(`Chave ausente para ${provider.name}`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.timeoutMs);
  const t0 = Date.now();

  try {
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        ...provider.headers,
      },
      body: JSON.stringify({
        model,
        messages: normalizeMessages(messages),
        temperature,
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: controller.signal,
    });

    const txt = await res.text().catch(() => '');
    if (!res.ok) {
      const err = new Error(`LLM ${model} [${provider.name}]: HTTP ${res.status} ${txt.slice(0, 350)}`);
      err.status = res.status;
      err.body = txt;
      err.providerName = provider.name;
      throw err;
    }

    const data = JSON.parse(txt);
    return {
      content: data?.choices?.[0]?.message?.content || '',
      latencyMs: Date.now() - t0,
      provider: provider.name,
      model,
      raw: data,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function* streamOpenAICompatible(model, messages, { temperature = 0.4, maxTokens = 14000 } = {}) {
  const provider = resolveProvider(model);
  if (!provider.apiKey) throw new Error(`Chave ausente para ${provider.name}`);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.timeoutMs);

  try {
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        ...provider.headers,
      },
      body: JSON.stringify({
        model,
        messages: normalizeMessages(messages),
        temperature,
        max_tokens: maxTokens,
        stream: true,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`LLM stream ${model} [${provider.name}]: HTTP ${res.status} ${txt.slice(0, 350)}`);
      err.status = res.status;
      err.body = txt;
      err.providerName = provider.name;
      throw err;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (payload === '[DONE]') return;
        try {
          const json = JSON.parse(payload);
          const delta = json?.choices?.[0]?.delta;
          if (typeof delta?.content === 'string' && delta.content) yield delta.content;
        } catch {}
      }
    }
  } finally {
    clearTimeout(timeout);
  }
}

function buildFallbackChain(model) {
  const m = String(model || '');
  if (m.startsWith('nvidia/') || m.includes('nemotron')) {
    const active = pickActiveModel('nvidia', RUNTIME.executor.model, CONFIG.nvidia.fallbacks);
    const chain = [m, active, ...CONFIG.nvidia.fallbacks].filter((v, i, a) => v && a.indexOf(v) === i);
    chain.push(CONFIG.openrouter.model);
    return chain;
  }
  if (m.startsWith('command-')) {
    return [m, ...CONFIG.cohere.fallbacks, CONFIG.openrouter.model].filter((v, i, a) => a.indexOf(v) === i);
  }
  return [m, ...CONFIG.openrouter.fallbacks].filter((v, i, a) => a.indexOf(v) === i);
}

export async function callEngine(model, messages, opts = {}) {
  await refreshModelCatalog(false);
  const chain = buildFallbackChain(model || RUNTIME.brain.model);
  let lastErr = null;

  for (const cand of chain) {
    try {
      let out;
      if (cand.startsWith('command-')) {
        if (!CONFIG.cohere.apiKey) throw new Error('COHERE_API_KEY ausente');
        out = await callCohereV2(cand, messages, opts);
      } else {
        out = await callOpenAICompatible(cand.includes('nemotron') || cand.startsWith('nvidia/') ? 'nvidia' : 'openrouter', cand, messages, opts);
      }
      if (cand.includes('nemotron') || cand.startsWith('nvidia/')) {
        RUNTIME.executor.resolvedModel = cand;
      }
      return out;
    } catch (err) {
      lastErr = err;
      const retryable = isRetryableProviderError(err.status || 0, err.body || err.message || '');
      if (!retryable) throw err;
    }
  }
  throw lastErr || new Error('Todos os provedores falharam');
}

export async function* callEngineStream(model, messages, opts = {}) {
  await refreshModelCatalog(false);
  const chain = buildFallbackChain(model || RUNTIME.brain.model);
  let lastErr = null;

  for (const cand of chain) {
    try {
      if (cand.startsWith('command-')) {
        if (!CONFIG.cohere.apiKey) throw new Error('COHERE_API_KEY ausente');
        let emitted = 0;
        for await (const part of streamCohereV2(cand, messages, opts)) {
          emitted++;
          yield part;
        }
        if (emitted > 0) return;
      } else {
        let emitted = 0;
        for await (const part of streamOpenAICompatible(cand, messages, opts)) {
          emitted++;
          yield part;
        }
        if (emitted > 0) return;
      }
    } catch (err) {
      lastErr = err;
      const retryable = isRetryableProviderError(err.status || 0, err.body || err.message || '');
      if (!retryable) throw err;
    }
  }
  throw lastErr || new Error('Stream: todos os provedores falharam');
}
