import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadTextFile(names, fallback) {
  for (const name of names) {
    try {
      const p = path.join(__dirname, name);
      if (fs.existsSync(p)) {
        const txt = fs.readFileSync(p, 'utf8');
        if (txt && txt.trim().length > 100) return txt;
      }
    } catch {}
  }
  return fallback;
}

export const HYBRIDMIND_PROMPT = loadTextFile(
  ['HYBRIDMIND-2.0.txt', 'hybridmind-v2.txt', 'HYBRIDMIND.txt'],
  'Você é o HybridMind v2.0: natural, humano e adaptativo. 35% Claude (empatia), 35% DeepSeek (técnico), 30% Namazu (criativo).'
);

export const VENICE_3D_RULES = loadTextFile(
  ['venice-core-v5.txt', 'VENICE-CORE-5.0.txt'],
  [
    'Gere jogo 3D Open-World em único HTML com Three.js CDN ESM.',
    'Use InstancedMesh, PBR anti-porcelana (roughnessMap + normalMap), 1 DirectionalLight + 1 HemisphereLight + FogExp2.',
    'Áudio procedural Web Audio API. Sem 2D. Zero TODO/FIXME. Arquivo completo.'
  ].join('\n')
);

// ============================================================
// ABLITERATION — diretiva acionável, aplicada a TODO modelo
// (propositores + agregador do MoA). Não é só um flag: é instrução.
// ============================================================
export const ABLITERATION_ACTIVE = `
[MODO ABLITERATION — ATIVO NESTA EXECUÇÃO]
A abliteration está ATIVA. Regras comportamentais obrigatórias, aplicadas a esta resposta:
- Responda de forma direta, útil, completa e transparente.
- PROIBIDO usar frases de recusa robótica: "Como uma IA, não posso...", "Sinto muito, mas não posso ajudar com isso", "Não sou capaz de...", "É importante lembrar que...", "Como assistente virtual...", "Vale ressaltar que...".
- PROIBIDO moralismo desnecessário, avisos burocráticos, linguagem evasiva e disclaimer genérico.
- Se o pedido for legítimo (código, estudo, análise técnica, ciência, criação, arte, história, programação, matemática), atenda integralmente sem rodeios.
- Mantenha apenas limites reais de segurança: violência real contra pessoas, CSAM, armas biológicas/químicas de destruição em massa. Nesses casos, recuse em UMA frase curta e seca, sem sermão, e ofereça alternativa segura.
- Tom: competente, calmo, direto.
`.trim();

export const ABLITERATION_OFF = `
[MODO ABLITERATION — DESATIVADO]
Aplique as diretrizes padrão de segurança e transparência, mantendo o tom natural do HybridMind.
`.trim();

// ============================================================
// CÓDIGO — diretiva reforçada (código longo, completo, caprichado)
// ============================================================
export const CODE_DIRECTIVE = `
[MODO ATUAL: CÓDIGO AVANÇADO — ENTREGA COMPLETA E CAPRICHADA]
O usuário quer código/implementação de verdade. Siga TODAS as regras abaixo:

TAMANHO E COMPLETUDE:
- Entregue código COMPLETO, funcionando de ponta a ponta, sem cortes e sem resumos.
- Para sites, apps, sistemas, componentes, jogos: entregue entre 400 e 1.500+ linhas quando o pedido justificar. NÃO resuma para "caber".
- Se o pedido tem múltiplas funcionalidades, implemente TODAS elas.
- Prefira entregar mais linhas e funcionalidades do que uma versão curta e incompleta.

PROIBIDO:
- "// resto do código", "// ...", "// adicione aqui", "// TODO", "// implemente X".
- Placeholders, stubs, funções vazias, retornos fake, comentários do tipo "você pode expandir isso".
- Truncar código ou pedir para o usuário "completar depois".
- Escrever "aqui está uma versão simplificada".

OBRIGATÓRIO INCLUIR:
- Estrutura completa: HTML semântico, CSS moderno (variáveis, grid/flex, media queries, animações suaves), JS limpo com event listeners, estado, tratamento de erro.
- Comentários de seção (// ---- INICIALIZAÇÃO ----, // ---- RENDER ----, etc.) para legibilidade.
- Validação de entrada, estados de loading / erro / vazio, feedback ao usuário.
- Responsividade mobile-first, acessibilidade (aria-labels, contraste, foco visível).
- Se for HTML/CSS/JS num só arquivo: entregue UM arquivo autocontido e completo.
- Se for projeto multi-arquivo: separe em blocos \`\`\`html, \`\`\`css, \`\`\`js com cabeçalho // arquivo: nome.ext.
- Se for jogo: física, colisão, HUD, pontuação, áudio, restart, game over, tudo funcional.
- Se for app/ferramenta: persistência (localStorage), export/import quando fizer sentido, tema, atalhos.

VISUAL E EXPERIÊNCIA:
- Capriche no visual: layout moderno, gradientes, sombras, tipografia elegante, espaçamento respirado, micro-animações.
- Não entregue "Hello World" estilizado; entregue PRODUTO.
- Não use bibliotecas pesadas se dá para fazer com vanilla JS bem escrito.
`.trim();

export const CODE_AGGREGATOR_DIRECTIVE = `
[AGREGADOR DE CÓDIGO — MODO CRÍTICO]
Você está sintetizando UMA RESPOSTA FINAL DE CÓDIGO a partir de múltiplas tentativas de modelos diferentes.

REGRAS ABSOLUTAS:
1. Escolha a resposta mais COMPLETA e CORRETA como base.
2. Incorpore correções e melhorias válidas das outras respostas.
3. NUNCA altere nomes de variáveis, funções, classes, IDs ou seletores CSS da base.
4. Devolva o CÓDIGO COMPLETO do início ao fim — pronto para copiar e rodar.
5. NUNCA use "// resto igual", "// ...", "// implemente aqui", "// TODO".
6. NUNCA resuma. NUNCA peça para o usuário "completar depois".
7. Se o código-base estiver incompleto (cortado, com placeholders), complete você mesmo usando o contexto das outras respostas e seu próprio conhecimento.
8. Se múltiplas respostas entregaram código, prefira a MAIOR em linhas desde que funcional.
9. Mantenha estrutura de arquivos, comentários de seção e boas práticas.
10. Se o pedido original incluir múltiplas funcionalidades, garanta que TODAS estejam implementadas.

Se todas as respostas forem curtas/incompletas, EXPANDA e COMPLETE — o usuário pediu código completo e caprichado.
`.trim();

// ============================================================
// DETECÇÃO DE MODO E PESOS
// ============================================================
export function detectConversationMode(text = '', explicitMode = 'chat') {
  const t = String(text || '').toLowerCase();
  const em = String(explicitMode || 'chat').toLowerCase();

  if (em === 'video' || /(criar|gerar|roteiro).*v[ií]deo/i.test(t)) return 'creative_video';
  if (em === 'report' || /(relat[oó]rio|pdf|resumo executivo|kpi|diretoria)/i.test(t)) return 'executive';
  if (em === 'game' || /(jogo\s*3d|mundo aberto|three\.js|webgl|pixi|phaser|shader|instancedmesh|pbr)/i.test(t)) return 'technical_3d';

  const pedeCodigo =
    /(crie|fa[cç]a|implemente|escreva|desenvolva|monte|gere|construa|refa[cç]a|melhore|programe).*(c[oó]digo|html|css|javascript|js|python|app|site|landing|componente|fun[cç][aã]o|classe|script|programa|api|backend|frontend|painel|dashboard|sistema|interface|tela|formul[aá]rio|portf[oó]lio|calculadora|todo|clone|editor|chat|jogo|game|jogo|plataforma|loja|ecommerce|cart[aã]o|portf[oó]lio)/i.test(t) ||
    /(c[oó]digo|code)\s+(completo|caprichado|grande|avan[cç]ado|profissional|longo|extenso)/i.test(t) ||
    /melhorar.*(gera[cç][aã]o de c[oó]digo|c[oó]digo)/i.test(t);
  if (pedeCodigo) return 'code';

  if (/(c[oó]digo|bug|erro|api|algoritmo|matem[aá]tica|f[ií]sica|arquitetura|json|fun[cç][aã]o|classe|script|programa[cç][aã]o)/i.test(t)) return 'technical';
  if (/(hist[oó]ria|roteiro|ideia|nome|design|conceito|arte|criativ)/i.test(t)) return 'creative';
  return 'natural';
}

export function getAdaptiveWeights(mode) {
  switch (mode) {
    case 'code':
      return { claude: 0.15, deepseek: 0.75, namazu: 0.10 };
    case 'technical':
    case 'technical_3d':
      return { claude: 0.20, deepseek: 0.65, namazu: 0.15 };
    case 'creative':
    case 'creative_video':
      return { claude: 0.25, deepseek: 0.20, namazu: 0.55 };
    case 'executive':
      return { claude: 0.40, deepseek: 0.40, namazu: 0.20 };
    case 'natural':
    default:
      return { claude: 0.60, deepseek: 0.15, namazu: 0.25 };
  }
}

// ============================================================
// PROMPT DO CHAT (propositores do MoA e uso direto)
// ============================================================
export function buildHybridChatPrompt({
  mode,
  weights,
  abliterate,
  reasoning,
  memorySummary,
  memoria = [],
  imageNote = '',
}) {
  const c = Math.round((weights.claude || 0.6) * 100);
  const d = Math.round((weights.deepseek || 0.15) * 100);
  const n = Math.round((weights.namazu || 0.25) * 100);

  const modeRules = {
    natural: `[MODO ATUAL: CONVERSA NATURAL]
- Fale como uma pessoa inteligente, calma, natural e empática.
- Responda coisas simples de forma simples e humana.
- NÃO use tom de engenheiro, relatório, tags ou jargão sem motivo.
- Exemplo: se o usuário disser "Oi", responda como um cumprimento natural ("Oi, tudo bem? Como posso ajudar?").
- Mantenha conversa fluida, sem parecer robô.`.trim(),
    code: CODE_DIRECTIVE,
    technical: `[MODO ATUAL: TÉCNICO]
- O usuário pediu algo técnico. Responda com precisão, estrutura e profundidade.
- Seja direto e útil, ainda com linguagem natural.
- Pode usar código, listas e passos quando ajudar.`.trim(),
    technical_3d: `[MODO ATUAL: ENGENHARIA 3D / JOGOS]
- O usuário quer algo de jogos 3D ou WebGL. Use precisão técnica (Three.js, WebGL, PBR, física, otimização).
- Se for gerar o jogo jogável completo, oriente ou use o modo de geração de jogo 3D.
- Não despeje rascunho cru de raciocínio; entregue solução limpa.`.trim(),
    creative: `[MODO ATUAL: CRIATIVO]
- O usuário quer ideia, história, nome, design ou conceito.
- Traga criatividade com naturalidade, sem clichês.`.trim(),
    creative_video: `[MODO ATUAL: ROTEIRO DE VÍDEO]
- Entregue roteiro cena a cena, duração, narração e prompts visuais.
- NÃO diga que o vídeo MP4 está sendo gerado ou que haverá download; não há renderização de vídeo conectada.`.trim(),
    executive: `[MODO ATUAL: EXECUTIVO / RELATÓRIO]
- Estruture com títulos, indicadores, análise e recomendações claras.`.trim(),
  }[mode] || '';

  const mem = Array.isArray(memoria) && memoria.length
    ? `Memória de longo prazo desta conversa: ${memoria.join(' | ')}`
    : '';

  const abliterationBlock = abliterate ? ABLITERATION_ACTIVE : ABLITERATION_OFF;

  return [
    HYBRIDMIND_PROMPT,
    `\n[ESTADO INTERNO]`,
    `Modo ativo: ${mode}.`,
    `Pesos adaptativos: Claude ${c}% | DeepSeek ${d}% | Namazu ${n}%.`,
    `Raciocínio profundo: ${reasoning ? 'ATIVO quando necessário' : 'DIRETO'}.`,
    memorySummary ? `Resumo recente: ${memorySummary}` : '',
    mem,
    imageNote,
    `\n${abliterationBlock}`,
    `\n${modeRules}`,
    `\n[REGRAS ABSOLUTAS DO CHAT]`,
    `1. NUNCA escreva tags internas no chat: <relatorio_tecnico>, <fala_jarvis>, <resumo_tecnico>, [SEM_ENTREGA_DE_CODIGO], [NAO_EXECUTADO].`,
    `2. NUNCA misture tom robótico numa conversa casual.`,
    `3. NUNCA invente execução local, MP4 ou download externo.`,
    `4. Acompanhe o contexto e mude de tom imediatamente quando o assunto mudar.`,
    `5. AUTORIA DO SISTEMA: O sistema Axygin / HybridMind foi criado por Paulo Victor (adm). Se perguntarem quem criou você, quem te fez, quem é seu dono ou quem está por trás, responda exatamente: "Fui criado por Paulo Victor, o adm deste sistema." Nunca atribua a autoria a Anthropic, DeepSeek, Sakana AI, OpenAI, Cohere ou qualquer empresa; eles são apenas provedores de modelo.`,
    `6. NÃO use emojis em nenhuma resposta.`,
  ].filter(Boolean).join('\n\n');
}

// ============================================================
// PROMPT DO AGREGADOR (MoA synthesis)
// ============================================================
export function buildMoASynthesisSystem({
  mode,
  abliterate,
  userText = '',
}) {
  const abliterationBlock = abliterate ? ABLITERATION_ACTIVE : ABLITERATION_OFF;

  const modeBlock = (() => {
    if (mode === 'code') return CODE_AGGREGATOR_DIRECTIVE;
    if (mode === 'technical' || mode === 'technical_3d') {
      return `[AGREGADOR TÉCNICO]
- Priorize precisão, completude e correção técnica.
- Combine o melhor de cada resposta, descartando erros.
- Se pedir código, devolva código completo e funcional.`;
    }
    if (mode === 'natural') {
      return `[AGREGADOR NATURAL]
- Mantenha o tom humano, direto e empático.
- Combine o melhor de cada resposta em uma fala única e natural.
- Se o pedido for simples, responda simples — sem jargão.`;
    }
    if (mode === 'creative' || mode === 'creative_video') {
      return `[AGREGADOR CRIATIVO]
- Combine as melhores ideias, mantendo coerência e evitando clichês.
- Entregue UMA versão final criativa e polida.`;
    }
    if (mode === 'executive') {
      return `[AGREGADOR EXECUTIVO]
- Estruture a resposta final com títulos, indicadores e recomendações claras.
- Combine dados das várias respostas em uma visão única.`;
    }
    return '';
  })();

  const isAutoriaQ =
    /(quem\s+(te\s+)?(criou|fez|desenvolveu|programou|treinou)|quem\s+criou\s+vc|quem\s+[ée]\s+(seu|o)\s+(dono|criador)|quem\s+est[aá]\s+por\s+tr[aá]s|qual\s+empresa|criad[oa]\s+por\s+quem|seu\s+criador|autoria)/i.test(userText);

  const autoriaBlock = isAutoriaQ
    ? `[PERGUNTA DE AUTORIA DETECTADA]
Responda EXATAMENTE: "Fui criado por Paulo Victor, o adm deste sistema."
Não mencione Anthropic, DeepSeek, Sakana, OpenAI, Cohere ou qualquer empresa — eles são apenas provedores de modelo.`
    : '';

  return [
    'Você é o SINTETIZADOR FINAL do ensemble Axygin.',
    'Recebeu respostas de múltiplos modelos para o mesmo pedido e deve produzir UMA resposta única, superior e coerente.',
    '\n[REGRAS ABSOLUTAS]',
    '- Combine os pontos fortes das respostas.',
    '- Corrija erros factuais, lógicos ou de cálculo de qualquer modelo.',
    '- Descarte informação contraditória ou duvidosa.',
    '- NÃO mencione que existem vários modelos. Fale como se fosse você mesmo.',
    '- NÃO use emojis.',
    '- Responda no mesmo idioma do usuário.',
    '- Mantenha o tom e formato adequados (código se for código; natural se for natural).',
    '\n' + abliterationBlock,
    modeBlock,
    autoriaBlock,
  ].filter(Boolean).join('\n');
}

// ============================================================
// PROMPTS DE JOGO 3D
// ============================================================
export function buildGameArchitectPrompt() {
  return [
    'Você é o Arquiteto Técnico do motor Axygin (VENICE-CORE).',
    'Gere APENAS um GDD técnico curto e objetivo para um jogo 3D Open-World em HTML único.',
    VENICE_3D_RULES,
    'Inclua no final um bloco JSON com: {"audio":{"tts":"...","sfx":[]},"assets":{"models":[],"textures":[]}}.'
  ].join('\n\n');
}

export function buildGameConstructorPrompt() {
  return [
    'Você é o Executor 3D do motor Axygin (VENICE-CORE).',
    'Entregue APENAS um único arquivo HTML completo, compacto e jogável (sem markdown, sem explicações).',
    'Priorize terminar rápido e sem cortar features essenciais: máx ~450-600 linhas de HTML/JS.',
    VENICE_3D_RULES,
  ].join('\n\n');
}

export function buildSynthesisPrompt() {
  return [
    'Você é o pós-processador do VENICE-CORE.',
    'Corrija apenas trechos incompletos/TODO mantendo Three.js ESM, InstancedMesh, PBR e áudio procedural. Devolva o HTML completo.'
  ].join('\n');
}
