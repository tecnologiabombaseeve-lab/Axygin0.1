import { CONFIG, RUNTIME } from './config.js';

export function isAbortError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return err?.name === 'AbortError' || msg.includes('aborted') || msg.includes('timeout') || msg.includes('network error');
}

function isRetryable(status, bodyText = '') {
  const b = String(bodyText || '').toLowerCase();
  return (
    status === 0 ||
    status === 400 ||
    status === 404 ||
    status === 408 ||
    status === 409 ||
    status === 410 ||
    status === 429 ||
    status >= 500 ||
    b.includes('degraded') ||
    b.includes('aborted') ||
    b.includes('timeout') ||
    b.includes('network') ||
    b.includes('no longer available') ||
    b.includes('end of life') ||
    b.includes('not found')
  );
}

export function resolveProvider(model) {
  const m = String(model || '');
  if (m.startsWith('nvidia/') || m.includes('nemotron') || m.startsWith('meta/llama')) {
    return {
      name: 'nvidia',
      baseUrl: CONFIG.nvidia.baseUrl,
      apiKey: CONFIG.nvidia.apiKey,
      headers: {},
    };
  }
  if (m.startsWith('command-') || m.includes('cohere')) {
    return {
      name: 'cohere',
      baseUrl: CONFIG.cohere.baseUrl,
      apiKey: CONFIG.cohere.apiKey,
      headers: {},
    };
  }
  return {
    name: 'openrouter',
    baseUrl: CONFIG.openrouter.baseUrl,
    apiKey: CONFIG.openrouter.apiKey || CONFIG.unified.apiKey,
    headers: {
      'HTTP-Referer': 'https://axygin0-1-3.onrender.com',
      'X-Title': 'Axygin HybridMind',
    },
  };
}

export function pickHybridModel(mode) {
  if (mode === 'technical' || mode === 'technical_3d') return CONFIG.hybridmind.deepseekModel;
  if (mode === 'creative' || mode === 'creative_video') return CONFIG.hybridmind.namazuModel;
  if (mode === 'executive') return CONFIG.hybridmind.claudeModel;
  return CONFIG.hybridmind.claudeModel || CONFIG.hybridmind.deepseekModel;
}

export function buildFallbackChain(model, { allowNvidia = true } = {}) {
  const m = String(model || CONFIG.hybridmind.deepseekModel);
  const chain = [m];

  if (m.startsWith('nvidia/') || m.includes('nemotron')) {
    if (allowNvidia) chain.push(...CONFIG.nvidia.fallbacks);
    chain.push(CONFIG.hybridmind.deepseekModel, CONFIG.hybridmind.claudeModel);
  } else if (m.startsWith('command-')) {
    chain.push(...CONFIG.cohere.fallbacks, CONFIG.hybridmind.deepseekModel);
  } else {
    chain.push(
      CONFIG.hybridmind.deepseekModel,
      CONFIG.hybridmind.claudeModel,
      ...CONFIG.openrouter.fallbacks
    );
  }

  return chain.filter((v, i, a) => v && a.indexOf(v) === i);
}

async function callCohere(model, messages, { temperature = 0.6, maxTokens = 4096 } = {}) {
  if (!CONFIG.cohere.apiKey) throw new Error('COHERE_API_KEY ausente');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), CONFIG.timeoutMs);

  try {
    const sys = [];
    const msgs = [];
    for (const m of messages) {
      if (m.role === 'system') sys.push(typeof m.content === 'string' ? m.content : JSON.stringify(m.content));
      else msgs.push({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content });
    }

    const res = await fetch(`${CONFIG.cohere.baseUrl}/chat`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${CONFIG.cohere.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: msgs,
        system: sys.join('\n\n') || undefined,
        temperature,
        max_tokens: maxTokens,
      }),
      signal: controller.signal,
    });

    const txt = await res.text();
    if (!res.ok) {
      const err = new Error(`Cohere ${model}: HTTP ${res.status} ${txt.slice(0, 300)}`);
      err.status = res.status;
      err.body = txt;
      throw err;
    }
    const data = JSON.parse(txt);
    const content = data?.message?.content?.map?.(c => c.text || '').join('') || data?.text || '';
    return { content, provider: 'cohere', model };
  } finally {
    clearTimeout(timeout);
  }
}

export async function callEngine(model, messages, opts = {}) {
  const chain = buildFallbackChain(model || CONFIG.hybridmind.deepseekModel, {
    allowNvidia: opts.allowNvidia !== false,
  });

  let lastErr = null;
  for (const cand of chain) {
    try {
      const provider = resolveProvider(cand);
      if (!provider.apiKey) {
        lastErr = new Error(`Chave ausente para ${provider.name}`);
        continue;
      }
      if (provider.name === 'cohere') return await callCohere(cand, messages, opts);

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), opts.timeoutMs || CONFIG.timeoutMs);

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
            stream: false,
          }),
          signal: controller.signal,
        });

        const txt = await res.text();
        if (!res.ok) {
          const err = new Error(`LLM ${cand} [${provider.name}]: HTTP ${res.status} ${txt.slice(0, 350)}`);
          err.status = res.status;
          err.body = txt;
          throw err;
        }

        const data = JSON.parse(txt);
        return {
          content: data?.choices?.[0]?.message?.content || '',
          provider: provider.name,
          model: cand,
        };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      lastErr = err;
      const retryable = isRetryable(err.status || 0, err.body || err.message || '') || isAbortError(err);
      if (!retryable) throw err;
    }
  }
  throw lastErr || new Error('Todos os modelos falharam');
}

export async function* callEngineStream(model, messages, opts = {}) {
  const chain = buildFallbackChain(model || CONFIG.hybridmind.deepseekModel, {
    allowNvidia: opts.allowNvidia !== false,
  });

  let lastErr = null;
  for (const cand of chain) {
    const provider = resolveProvider(cand);
    if (!provider.apiKey || provider.name === 'cohere') continue;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), opts.timeoutMs || CONFIG.timeoutMs);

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
        const err = new Error(`Stream ${cand} [${provider.name}]: HTTP ${res.status} ${txt.slice(0, 300)}`);
        err.status = res.status;
        err.body = txt;
        throw err;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let emitted = 0;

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
            if (typeof delta?.content === 'string' && delta.content) {
              emitted++;
              yield delta.content;
            }
          } catch {}
        }
      }
      if (emitted > 0) return;
    } catch (err) {
      lastErr = err;
      const retryable = isRetryable(err.status || 0, err.body || err.message || '') || isAbortError(err);
      if (!retryable) throw err;
    } finally {
      clearTimeout(timeout);
    }
  }

  const fallback = await callEngine(model, messages, opts);
  if (fallback.content) yield fallback.content;
  else throw lastErr || new Error('Stream vazio');
}
