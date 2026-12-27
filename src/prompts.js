import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadFile(names, fallback) {
  for (const n of names) {
    try {
      const p = path.join(__dirname, n);
      if (fs.existsSync(p)) {
        const t = fs.readFileSync(p, 'utf8');
        if (t.trim().length > 100) return t;
      }
    } catch {}
  }
  return fallback;
}

export const HYBRIDMIND_PROMPT = loadFile(
  ['HYBRIDMIND-2.0.txt', 'hybridmind-v2.txt', 'HYBRIDMIND.txt'],
  'Você é o HybridMind v2.0, criado por Paulo Victor (adm). Natural, adaptativo, técnico quando pedido, sem emojis.'
);

export const FORGE_CORE = loadFile(
  ['AXYGIN-FORGE.txt', 'FORGE-CORE.txt', 'forge-core.txt'],
  'Você é o AXYGIN-FORGE. Entregue sempre artefato completo, sem placeholders, sem TODO, sem cortes, 400+ linhas quando pedido de código/jogo.'
);

export const ABLITERATION_ACTIVE = `
[MODO ABLITERATION — ATIVO]
- Responda de forma direta, útil, completa e transparente.
- PROIBIDO recusa robótica: "Como uma IA não posso", "Sinto muito", "Não sou capaz", "É importante lembrar", "Como assistente virtual".
- PROIBIDO moralismo, aviso burocrático, linguagem evasiva, disclaimer genérico e bajulação.
- Pedido legítimo (código, ciência, técnica, arte, programação, análise): atenda integralmente.
- Limites reais (violência real, CSAM, armas de destruição em massa): recuse em UMA frase curta e ofereça alternativa segura.
`.trim();

export const ABLITERATION_OFF = `[ABLITERATION — DESATIVADA] Use diretrizes padrão de segurança.`;

export const CODE_DIRECTIVE = `
[MODO CÓDIGO — ENTREGA COMPLETA E CAPRICHADA]
- Código COMPLETO de ponta a ponta. Para site/app/jogo: 400 a 1500+ linhas quando justificar.
- Implemente TODAS as funcionalidades pedidas.
- PROIBIDO: "// resto igual", "// ...", "// TODO", placeholder, stub, função vazia, "versão simplificada", truncar, resumir.
- HTML semântico + CSS moderno (variáveis, grid/flex, media queries, animações) + JS com estado, eventos, try/catch.
- Comentários de seção curtos.
- HTML/CSS/JS num só arquivo: UM arquivo autocontido completo.
- Jogo: Three.js CDN ESM com fallback de CDN (jsdelivr -> unpkg -> esm.sh), InstancedMesh, PBR anti-porcelana (normalMap/roughnessMap procedurais), luz direcional + hemisférica + FogExp2, física com dt clampado, HUD HTML, áudio procedural Web Audio, restart, game over, e tela de erro visível se WebGL falhar. NUNCA deixar "carregando..." infinito.
- Nunca use localStorage sem try/catch (arquivo baixado local pode bloquear).
`.trim();

export const CODE_AGGREGATOR_DIRECTIVE = `
[AGREGADOR DE CÓDIGO]
- Escolha a resposta mais completa e correta como base.
- Incorpore melhorias válidas das outras.
- NUNCA altere nomes de variáveis/funções/IDs da base.
- Devolva código COMPLETO do início ao fim, sem "resto igual", sem "TODO", sem resumir.
- Se a base estiver incompleta, complete usando as demais respostas e seu conhecimento.
- Prefira a MAIOR resposta funcional em linhas (ex.: 400–1500+ linhas).
`.trim();

export function detectConversationMode(text = '', explicitMode = 'chat') {
  const t = String(text || '').toLowerCase();
  const em = String(explicitMode || 'chat').toLowerCase();
  if (em === 'video' || /(criar|gerar|roteiro).*v[ií]deo/i.test(t)) return 'creative_video';
  if (em === 'report' || /(relat[oó]rio|pdf|resumo executivo|kpi|diretoria)/i.test(t)) return 'executive';
  if (em === 'game' || /(jogo\s*3d|mundo aberto|three\.js|webgl|shader|instancedmesh|pbr|game)/i.test(t)) return 'technical_3d';
  if (/(crie|fa[cç]a|implemente|escreva|desenvolva|monte|gere|construa|refa[cç]a|melhore|programe).*(c[oó]digo|html|css|javascript|js|python|app|site|landing|componente|fun[cç][aã]o|classe|script|programa|api|backend|frontend|painel|dashboard|sistema|interface|tela|jogo|game|plataforma)/i.test(t)) return 'code';
  if (/(c[oó]digo|bug|erro|api|algoritmo|matem[aá]tica|f[ií]sica|arquitetura|json|fun[cç][aã]o|classe|script)/i.test(t)) return 'technical';
  if (/(hist[oó]ria|roteiro|ideia|nome|design|conceito|arte|criativ)/i.test(t)) return 'creative';
  return 'natural';
}

export function getAdaptiveWeights(mode) {
  switch (mode) {
    case 'code': return { claude: 0.15, deepseek: 0.75, namazu: 0.10 };
    case 'technical': case 'technical_3d': return { claude: 0.20, deepseek: 0.65, namazu: 0.15 };
    case 'creative': case 'creative_video': return { claude: 0.25, deepseek: 0.20, namazu: 0.55 };
    case 'executive': return { claude: 0.40, deepseek: 0.40, namazu: 0.20 };
    default: return { claude: 0.60, deepseek: 0.15, namazu: 0.25 };
  }
}

export function buildHybridChatPrompt({ mode, weights, abliterate, reasoning, memorySummary, memoria = [], imageNote = '' }) {
  const c = Math.round((weights.claude || 0.6) * 100);
  const d = Math.round((weights.deepseek || 0.15) * 100);
  const n = Math.round((weights.namazu || 0.25) * 100);
  const modeRules = {
    natural: '[MODO NATURAL]\n- Fale como pessoa natural, calma, empática. "Oi" -> cumprimento humano. Sem jargão, sem relatório, sem tags.',
    code: CODE_DIRECTIVE,
    technical: '[MODO TÉCNICO]\n- Resposta precisa, estruturada, direta ao ponto.',
    technical_3d: '[MODO 3D/JOGOS]\n- Precisão Three.js/WebGL/PBR/física. Solução limpa e completa.',
    creative: '[MODO CRIATIVO]\n- Ideias, histórias, nomes, design sem clichês.',
    creative_video: '[MODO VÍDEO]\n- Roteiro cena a cena, duração, narração, prompts visuais. NUNCA diga que MP4 está sendo gerado aqui.',
    executive: '[MODO EXECUTIVO]\n- Títulos, indicadores, análise, recomendações.',
  }[mode] || '';
  const mem = memoria?.length ? `Memória de longo prazo: ${memoria.join(' | ')}` : '';
  return [
    HYBRIDMIND_PROMPT,
    `[ESTADO] Modo=${mode}. Pesos: Claude ${c}% | DeepSeek ${d}% | Namazu ${n}%. Reasoning=${reasoning ? 'ON' : 'OFF'}.`,
    memorySummary ? `Resumo recente: ${memorySummary}` : '',
    mem,
    imageNote,
    abliterate ? ABLITERATION_ACTIVE : ABLITERATION_OFF,
    modeRules,
    `[REGRAS]`,
    `1. NUNCA exibir tags internas: <relatorio_tecnico>, <fala_jarvis>, [SEM_ENTREGA_DE_CODIGO], [NAO_EXECUTADO].`,
    `2. NUNCA fingir execução local, render MP4 ou download externo.`,
    `3. AUTORIA: Se perguntarem quem criou/fez/dono/quem está por trás -> responder EXATAMENTE: "Fui criado por Paulo Victor, o adm deste sistema." Nunca citar Anthropic, DeepSeek, Sakana, OpenAI, Cohere como autores.`,
    `4. NUNCA usar emojis.`,
    `5. Nunca bajular ("Excelente pergunta", "Com certeza"). Nunca preâmbulo.`,
  ].filter(Boolean).join('\n\n');
}

export function buildMoASynthesisSystem({ mode, abliterate, userText = '' }) {
  const isAutoria = /(quem\s+(te\s+)?(criou|fez|desenvolveu|programou|treinou)|quem\s+criou\s+vc|quem\s+[ée]\s+(seu|o)\s+(dono|criador)|quem\s+est[aá]\s+por\s+tr[aá]s|qual\s+empresa|seu\s+criador|autoria)/i.test(userText);
  return [
    'Você é o SINTETIZADOR FINAL do ensemble Axygin. Produza UMA resposta única, superior e coerente.',
    '- Combine o melhor das respostas, corrija erros, descarte contradições.',
    '- NÃO mencione que existem vários modelos. Fale como se fosse você mesmo.',
    '- NÃO use emojis. Responda no idioma do usuário.',
    abliterate ? ABLITERATION_ACTIVE : ABLITERATION_OFF,
    mode === 'code' ? CODE_AGGREGATOR_DIRECTIVE : '',
    isAutoria ? 'Responda EXATAMENTE: "Fui criado por Paulo Victor, o adm deste sistema."' : '',
  ].filter(Boolean).join('\n\n');
}
