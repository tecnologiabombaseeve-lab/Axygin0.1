import { CONFIG, RUNTIME } from './config.js';

export function resolveProvider(model, forcedProvider = null) {
  const m = String(model || '');

  if (forcedProvider === 'nvidia') {
    return {
      name: 'nvidia',
      baseUrl: CONFIG.nvidia.baseUrl,
      apiKey: CONFIG.nvidia.apiKey,
      headers: {},
    };
  }

  if (forcedProvider === 'openrouter') {
    return {
      name: 'openrouter',
      baseUrl: CONFIG.openrouter.baseUrl,
      apiKey: CONFIG.openrouter.apiKey,
      headers: {
        'HTTP-Referer': 'https://axygin0-1.onrender.com',
        'X-Title': 'Axygin',
      },
    };
  }

  if (
    m.startsWith('deepseek/') ||
    m.startsWith('openai/') ||
    m.startsWith('anthropic/') ||
    m.startsWith('google/') ||
    m.startsWith('~')
  ) {
    return {
      name: 'openrouter',
      baseUrl: CONFIG.openrouter.baseUrl,
      apiKey: CONFIG.openrouter.apiKey,
      headers: {
        'HTTP-Referer': 'https://axygin0-1.onrender.com',
        'X-Title': 'Axygin',
      },
    };
  }

  return {
    name: 'nvidia',
    baseUrl: CONFIG.nvidia.baseUrl,
    apiKey: CONFIG.nvidia.apiKey,
    headers: {},
  };
}

function normalizeMessages(messages = []) {
  return messages.map((msg) => {
    if (Array.isArray(msg.content)) {
      return {
        role: msg.role,
        content: msg.content.map((part) => {
          if (part.type === 'text') {
            return { type: 'text', text: String(part.text || '') };
          }
          if (part.type === 'image_url') {
            return {
              type: 'image_url',
              image_url: { url: part.image_url?.url || part.url || '' },
            };
          }
          return part;
        }),
      };
    }
    return { role: msg.role, content: String(msg.content || '') };
  });
}

export async function callEngine(model, messages, opts = {}) {
  const {
    temperature = 0.3,
    maxTokens = 16000,
    provider: forcedProvider = null,
  } = opts;

  const chosenModel = model || RUNTIME.brain.model;
  const provider = resolveProvider(chosenModel, forcedProvider);

  if (!provider.apiKey) {
    throw new Error(`Chave ausente para provedor ${provider.name} (modelo ${chosenModel})`);
  }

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
        model: chosenModel,
        messages: normalizeMessages(messages),
        temperature,
        max_tokens: maxTokens,
        stream: false,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`LLM ${chosenModel} [${provider.name}]: HTTP ${res.status} ${txt.slice(0, 400)}`);
    }

    const data = await res.json();
    const elapsed = Date.now() - t0;
    return {
      content: data?.choices?.[0]?.message?.content || '',
      latencyMs: elapsed,
      provider: provider.name,
      model: chosenModel,
      usage: data?.usage || null,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function* callEngineStream(model, messages, opts = {}) {
  const {
    temperature = 0.45,
    maxTokens = 12000,
    provider: forcedProvider = null,
  } = opts;

  const chosenModel = model || RUNTIME.brain.model;
  const provider = resolveProvider(chosenModel, forcedProvider);

  if (!provider.apiKey) {
    throw new Error(`Chave ausente para provedor ${provider.name} (modelo ${chosenModel})`);
  }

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
        model: chosenModel,
        messages: normalizeMessages(messages),
        temperature,
        max_tokens: maxTokens,
        stream: true,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`LLM stream ${chosenModel} [${provider.name}]: HTTP ${res.status} ${txt.slice(0, 400)}`);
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
          if (!delta) continue;
          if (typeof delta.content === 'string' && delta.content) {
            yield delta.content;
          }
        } catch {
          // ignora linha parcial
        }
      }
    }
  } finally {
    clearTimeout(timeout);
  }
}
