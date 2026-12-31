import { CONFIG } from './config.js';
import { applyLogitSteering, sortModelsByAbliteration, isRefusal } from './abliteration.js';

function pickProvider() {
  const ablitId = CONFIG.abliteration.abliteratedModelId;
  if (ablitId) {
    return {
      baseUrl: CONFIG.unified.baseUrl,
      apiKey: CONFIG.unified.apiKey,
      model: ablitId,
      fallbacks: [ablitId, CONFIG.openrouter.model],
      label: 'abliterated-local'
    };
  }
  return {
    baseUrl: CONFIG.openrouter.baseUrl,
    apiKey: CONFIG.openrouter.apiKey,
    model: CONFIG.openrouter.model,
    fallbacks: CONFIG.openrouter.fallbacks,
    label: 'openrouter'
  };
}

export async function callLLMWithTools(opts) {
  const p = pickProvider();
  if (!p.apiKey) {
    throw new Error('API key ausente (AI_API_KEY/OPENROUTER_API_KEY).');
  }
  const models = sortModelsByAbliteration([opts.model || p.model, ...p.fallbacks].filter(Boolean));
  let lastErr;

  for (const model of models) {
    const body = applyLogitSteering({
      model,
      messages: opts.messages,
      tools: opts.tools,
      tool_choice: opts.tool_choice || 'auto',
      temperature: opts.temperature ?? 0.25,
      max_tokens: opts.max_tokens || CONFIG.hybridmind.codeMaxTokens,
      stream: false,
      // OpenRouter/reasoning providers
      reasoning: { effort: 'high' }
    });

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CONFIG.agent.commandTimeoutMs);

    try {
      const res = await fetch(`${p.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${p.apiKey}`,
          'HTTP-Referer': 'https://axygin.local',
          'X-Title': 'Axygin HybridMind'
        },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);

      const msg = data.choices?.[0]?.message || {};
      const out = {
        content: msg.content || '',
        reasoning_content: msg.reasoning_content || msg.reasoning || data.choices?.[0]?.reasoning_content || '',
        tool_calls: (msg.tool_calls || []).map(tc => ({
          id: tc.id || `call_${Math.random().toString(36).slice(2)}`,
          type: 'function',
          function: {
            name: tc.function?.name,
            arguments: typeof tc.function?.arguments === 'string'
              ? tc.function.arguments
              : JSON.stringify(tc.function?.arguments || {})
          }
        })),
        model,
        usage: data.usage || null
      };
      return out;
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('Todos os modelos falharam');
}
