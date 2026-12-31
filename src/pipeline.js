import { CONFIG } from './config.js';
import { callLLMWithTools } from './engines.js';
import { sortModelsByAbliteration, abliterationSystemPrompt } from './abliteration.js';

/**
 * Modo MoA opcional para planejamento (AXYGIN_AGENT_MODE=moa-plan-react).
 * Retorna um plano textual que o agente usa como diretriz antes do loop ReAct.
 */
export async function moaPlan(userMessage, history = []) {
  const planPrompt = abliterationSystemPrompt(
    `Você é o planejador MoA do Axygin. Produza um plano técnico curto em etapas, linguagens envolvidas (Kotlin/Java, Rust/NDK, C++, Python, Shell), comandos e validações para executar no sandbox.`
  );
  const models = sortModelsByAbliteration([
    CONFIG.hybridmind.claudeModel,
    CONFIG.hybridmind.deepseekModel,
    CONFIG.hybridmind.namazuModel,
    ...CONFIG.openrouter.fallbacks
  ].filter(Boolean));

  const topN = Math.max(1, Math.min(CONFIG.ensemble.synthesisTopN, models.length));
  const slice = models.slice(0, topN);

  const proposals = await Promise.allSettled(
    slice.map(model => callLLMWithTools({
      model,
      messages: [
        { role: 'system', content: planPrompt },
        ...history,
        { role: 'user', content: `Tarefa: ${userMessage}\nResponda apenas com o plano técnico em markdown.` }
      ],
      tools: [],
      temperature: 0.2,
      max_tokens: 1200
    }))
  );

  const texts = proposals
    .filter(r => r.status === 'fulfilled' && r.value?.content)
    .map(r => r.value.content)
    .slice(0, 8);

  if (!texts.length) return '';
  return `Plano MoA consolidado:\n${texts.map((t, i) => `### Proposta ${i + 1}\n${t}`).join('\n\n')}`;
}
