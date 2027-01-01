import { CONFIG } from './config.js';

function stripSlash(u = '') {
  return String(u || '').trim().replace(/\/+$/, '');
}

function normalizeKilo(u) {
  if (!u || /app\.kilo\.ai\/profile/i.test(u)) return 'https://api.kilo.ai/api/gateway';
  return stripSlash(u).replace(/\/chat\/completions$/i, '');
}

export function getProviders() {
  const list = [];

  if (CONFIG.openrouter.apiKey && CONFIG.openrouter.baseUrl) {
    list.push({
      id: 'primary',
      label: 'Primary Gateway',
      baseUrl: stripSlash(CONFIG.openrouter.baseUrl),
      apiKey: CONFIG.openrouter.apiKey,
      model: CONFIG.openrouter.model,
      fallbacks: CONFIG.openrouter.fallbacks
    });
  }

  if (CONFIG.kilo.apiKey && CONFIG.kilo.baseUrl) {
    list.push({
      id: 'kilo',
      label: 'Kilo Gateway',
      baseUrl: normalizeKilo(CONFIG.kilo.baseUrl),
      apiKey: CONFIG.kilo.apiKey,
      model: CONFIG.kilo.model,
      fallbacks: CONFIG.kilo.fallbacks
    });
  }

  if (CONFIG.nvidia.apiKey) {
    list.push({
      id: 'nvidia',
      label: 'NVIDIA NIM',
      baseUrl: stripSlash(CONFIG.nvidia.baseUrl),
      apiKey: CONFIG.nvidia.apiKey,
      model: CONFIG.nvidia.model,
      fallbacks: CONFIG.nvidia.fallbacks
    });
  }

  // Deduplica por baseUrl+apiKey
  const seen = new Set();
  return list.filter(p => {
    const k = `${p.baseUrl}|${p.apiKey}|${p.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function uniqueModels(...arrays) {
  const out = [];
  for (const arr of arrays) {
    for (const m of (arr || [])) {
      const s = String(m || '').trim();
      if (s && !s.includes('<') && !out.includes(s)) out.push(s);
    }
  }
  return out;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/**
 * callEngine(model, messages, opts) -> string
 * Usado pelo /health e por chamadas simples.
 */
export async function callEngine(model, messages, opts = {}) {
  const providers = getProviders();
  if (!providers.length) throw new Error('Nenhum provedor configurado (AI_API_KEY1/AI_API_KEY2/OPENROUTER/NVIDIA ausentes)');

  let lastErr = null;
  for (const p of providers) {
    const models = uniqueModels([model], [opts.model], p.fallbacks, [p.model], [CONFIG.hybridmind.deepseekModel]);

    for (const m of models) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), opts.timeoutMs || 20000);
      try {
        const res = await fetch(`${p.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${p.apiKey}`,
            ...(p.id === 'primary' || p.id === 'kilo' ? { 'X-Title': 'Axygin HybridMind' } : {})
          },
          body: JSON.stringify({
            model: m,
            messages,
            temperature: opts.temperature ?? 0.2,
            max_tokens: opts.maxTokens || opts.max_tokens || 64,
            stream: false
          }),
          signal: ctrl.signal
        });
        const text = await res.text();
        if (!res.ok) {
          lastErr = new Error(`[${p.id}/${m}] HTTP ${res.status}: ${text.slice(0, 200)}`);
          continue;
        }
        const data = JSON.parse(text);
        const msg = data.choices?.[0]?.message || {};
        const out = msg.content || msg.reasoning_content || '';
        if (out) return out;
        lastErr = new Error(`[${p.id}/${m}] resposta vazia`);
      } catch (e) {
        lastErr = e;
      } finally {
        clearTimeout(t);
      }
    }
  }
  throw lastErr || new Error('Todos os provedores falharam');
}

/**
 * callLLMWithTools(opts | messages, tools) -> { content, reasoning_content, tool_calls, model }
 */
export async function callLLMWithTools(arg1, arg2) {
  const isObj = arg1 && !Array.isArray(arg1) && typeof arg1 === 'object' && (arg1.messages || arg1.model);
  const opts = isObj ? arg1 : { messages: arg1, tools: arg2 || [] };
  const providers = getProviders();
  if (!providers.length) throw new Error('Nenhum provedor configurado');

  let lastErr = null;
  for (const p of providers) {
    const models = uniqueModels([opts.model], p.fallbacks, [p.model], [CONFIG.hybridmind.deepseekModel], [CONFIG.hybridmind.claudeModel]);

    for (const m of models) {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), opts.timeoutMs || CONFIG.timeoutMs || 60000);
      try {
        const body = {
          model: m,
          messages: opts.messages,
          temperature: opts.temperature ?? 0.25,
          max_tokens: opts.max_tokens || opts.maxTokens || CONFIG.hybridmind.codeMaxTokens || 4000,
          stream: false
        };
        if (opts.tools?.length) {
          body.tools = opts.tools;
          body.tool_choice = opts.tool_choice || 'auto';
        }

        const res = await fetch(`${p.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${p.apiKey}`,
            'X-Title': 'Axygin HybridMind'
          },
          body: JSON.stringify(body),
          signal: ctrl.signal
        });
        const text = await res.text();
        if (!res.ok) {
          lastErr = new Error(`[${p.id}/${m}] HTTP ${res.status}: ${text.slice(0, 240)}`);
          continue;
        }
        const data = JSON.parse(text);
        const msg = data.choices?.[0]?.message || {};
        const tool_calls = (msg.tool_calls || []).map((tc, i) => {
          let args = tc.function?.arguments;
          if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
          return {
            id: tc.id || `call_${i}`,
            type: 'function',
            function: { name: tc.function?.name || tc.name, arguments: typeof tc.function?.arguments === 'string' ? tc.function.arguments : JSON.stringify(tc.function?.arguments || {}) },
            name: tc.function?.name || tc.name,
            args: tc.function?.arguments ? args : (tc.args || {})
          };
        });
        return {
          content: msg.content || '',
          reasoning_content: msg.reasoning_content || msg.reasoning || '',
          tool_calls,
          model: m,
          provider: p.id,
          usage: data.usage || null
        };
      } catch (e) {
        lastErr = e;
      } finally {
        clearTimeout(t);
      }
    }
  }
  throw lastErr || new Error('Todos os provedores falharam');
}

/**
 * streamLLM(messages, opts) -> async generator
 * Yields: { type: 'delta', text } | { type: 'thinking', text } | { type: 'tool_call', ... }
 */
export async function* streamLLM(messages, opts = {}) {
  const providers = getProviders();
  if (!providers.length) throw new Error('Nenhum provedor configurado');

  let lastErr = null;
  for (const p of providers) {
    const models = uniqueModels([opts.model], p.fallbacks, [p.model], [CONFIG.hybridmind.deepseekModel], [CONFIG.hybridmind.claudeModel]);

    for (const m of models) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs || CONFIG.timeoutMs || 60000);
      try {
        const body = {
          model: m,
          messages,
          temperature: opts.temperature ?? 0.25,
          max_tokens: opts.max_tokens || opts.maxTokens || CONFIG.hybridmind.codeMaxTokens || 4000,
          stream: true
        };

        const res = await fetch(`${p.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
            Authorization: `Bearer ${p.apiKey}`,
            'X-Title': 'Axygin HybridMind'
          },
          body: JSON.stringify(body),
          signal: ctrl.signal
        });

        if (!res.ok || !res.body) {
          const errText = await res.text().catch(() => '');
          lastErr = new Error(`[stream ${p.id}/${m}] HTTP ${res.status}: ${errText.slice(0, 200)}`);
          clearTimeout(timer);
          continue;
        }

        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let gotAny = false;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop() || '';
          for (const line of lines) {
            const s = line.trim();
            if (!s || !s.startsWith('data:')) continue;
            const payload = s.slice(5).trim();
            if (payload === '[DONE]') continue;
            try {
              const json = JSON.parse(payload);
              const choice = json.choices?.[0] || {};
              const delta = choice.delta || choice.message || {};
              if (delta.reasoning_content) {
                gotAny = true;
                yield { type: 'thinking', text: delta.reasoning_content };
              }
              if (delta.content) {
                gotAny = true;
                yield { type: 'delta', text: delta.content };
              }
              if (delta.tool_calls?.length) {
                gotAny = true;
                for (const tc of delta.tool_calls) {
                  yield { type: 'tool_call', name: tc.function?.name || tc.name || 'tool', args: tc.function?.arguments || tc.args || {} };
                }
              }
            } catch {}
          }
        }
        clearTimeout(timer);
        if (gotAny) return;

        // Se não veio nada em stream, tenta não-stream como fallback
        lastErr = new Error(`[stream ${p.id}/${m}] stream vazio`);
      } catch (e) {
        clearTimeout(timer);
        lastErr = e;
      }
    }
  }

  // Fallback final: não-stream
  const out = await callLLMWithTools({ messages, model: opts.model, tools: opts.tools, max_tokens: opts.max_tokens });
  if (out.reasoning_content) yield { type: 'thinking', text: out.reasoning_content };
  if (out.content) {
    const chunkSize = 160;
    for (let i = 0; i < out.content.length; i += chunkSize) {
      yield { type: 'delta', text: out.content.slice(i, i + chunkSize) };
      await sleep(15);
    }
  }
  if (!out.content && !out.reasoning_content && lastErr) throw lastErr;
}

export async function listModelsFromProviders() {
  const providers = getProviders();
  for (const p of providers) {
    try {
      const res = await fetch(`${p.baseUrl}/models`, {
        headers: { Authorization: `Bearer ${p.apiKey}` }
      });
      if (!res.ok) continue;
      const data = await res.json();
      const arr = (data.data || data.models || []).map(m => m.id || m.name || m).filter(Boolean);
      if (arr.length) return arr;
    } catch {}
  }
  return uniqueModels(
    [CONFIG.openrouter.model],
    CONFIG.openrouter.fallbacks,
    [CONFIG.hybridmind.deepseekModel, CONFIG.hybridmind.claudeModel, CONFIG.hybridmind.namazuModel]
  );
}
