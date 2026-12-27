import { CONFIG } from './config.js';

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
    apiKey: CONFIG.openrouter.apiKey || CONFIG.unified.apiKey,
    headers: { 'HTTP-Referer': 'https://axygin0-1-3.onrender.com', 'X-Title': 'Axygin HybridMind Forge' },
  };
}

export async function callEngine(model, messages, opts = {}) {
  const cand = model || CONFIG.hybridmind.deepseekModel;
  const provider = resolveProvider(cand);
  if (!provider.apiKey) throw new Error(`Chave ausente para ${provider.name}`);

  const controller = new AbortController();
  const to = setTimeout(() => controller.abort(), opts.timeoutMs || CONFIG.timeoutMs);
  try {
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        ...provider.headers,
      },
      body: JSON.stringify({
        model: cand,
        messages,
        temperature: opts.temperature ?? 0.6,
        max_tokens: opts.maxTokens ?? 4096,
        stream: false,
      }),
      signal: controller.signal,
    });
    const txt = await res.text();
    if (!res.ok) {
      const err = new Error(`LLM ${cand} [${provider.name}]: HTTP ${res.status} ${txt.slice(0, 300)}`);
      err.status = res.status;
      err.body = txt;
      throw err;
    }
    const data = JSON.parse(txt);
    const choice = data?.choices?.[0];
    return {
      content: choice?.message?.content || '',
      finishReason: choice?.finish_reason || 'stop',
      provider: provider.name,
      model: cand,
      usage: data?.usage || null,
    };
  } finally {
    clearTimeout(to);
  }
}

export async function* callEngineStream(model, messages, opts = {}) {
  const cand = model || CONFIG.hybridmind.deepseekModel;
  const provider = resolveProvider(cand);
  if (!provider.apiKey) throw new Error(`Chave ausente para ${provider.name}`);

  const controller = new AbortController();
  const to = setTimeout(() => controller.abort(), opts.timeoutMs || CONFIG.timeoutMs);
  try {
    const res = await fetch(`${provider.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.apiKey}`,
        'Content-Type': 'application/json',
        ...provider.headers,
      },
      body: JSON.stringify({
        model: cand,
        messages,
        temperature: opts.temperature ?? 0.65,
        max_tokens: opts.maxTokens ?? 4096,
        stream: true,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      const err = new Error(`Stream ${cand}: HTTP ${res.status} ${txt.slice(0, 300)}`);
      err.status = res.status;
      err.body = txt;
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
          const delta = json?.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta) yield delta;
        } catch {}
      }
    }
  } finally {
    clearTimeout(to);
  }
}
