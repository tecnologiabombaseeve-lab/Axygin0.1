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
  'Você é o HybridMind v2.0: natural, humano e adaptativo. 35% Claude (empatia), 35% DeepSeek (técnico quando pedido), 30% Namazu (criativo).'
);

export const VENICE_3D_RULES = loadTextFile(
  ['venice-core-v5.txt', 'VENICE-CORE-5.0.txt'],
  [
    'Gere jogo 3D Open-World em único HTML com Three.js CDN ESM.',
    'Use InstancedMesh, PBR anti-porcelana (roughnessMap + normalMap), 1 DirectionalLight + 1 HemisphereLight + FogExp2.',
    'Áudio procedural Web Audio API. Sem 2D. Zero TODO/FIXME. Arquivo compacto e completo.'
  ].join('\n')
);

export function detectConversationMode(text = '', explicitMode = 'chat') {
  const t = String(text || '').toLowerCase();

  if (explicitMode === 'video' || /(criar|gerar|roteiro).*v[ií]deo/i.test(t)) return 'creative_video';
  if (explicitMode === 'report' || /(relat[oó]rio|pdf|resumo executivo|kpi|diretoria)/i.test(t)) return 'executive';
  if (explicitMode === 'game' || /(jogo\s*3d|mundo aberto|three\.js|webgl|pixi|phaser|shader|instancedmesh|pbr)/i.test(t)) return 'technical_3d';
  if (/(c[oó]digo|bug|erro|api|algoritmo|matem[aá]tica|f[ií]sica|arquitetura|json|fun[cç][aã]o|classe|script|programa[cç][aã]o)/i.test(t)) return 'technical';
  if (/(hist[oó]ria|roteiro|ideia|nome|design|conceito|arte|criativ)/i.test(t)) return 'creative';
  return 'natural';
}

export function getAdaptiveWeights(mode) {
  switch (mode) {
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

export function buildHybridChatPrompt({ mode, weights, abliterate, reasoning, memorySummary }) {
  const c = Math.round((weights.claude || 0.6) * 100);
  const d = Math.round((weights.deepseek || 0.15) * 100);
  const n = Math.round((weights.namazu || 0.25) * 100);

  const modeRules = {
    natural: `
[MODO ATUAL: CONVERSA NATURAL]
- Fale como uma pessoa inteligente, calma, natural e empática.
- Responda coisas simples de forma simples e humana.
- NÃO use tom de engenheiro, relatório, tags ou jargão sem motivo.
- Exemplo: se o usuário disser "Oi", responda como um cumprimento natural ("Oi, tudo bem? Como posso ajudar?").
- Mantenha conversa fluida, sem parecer robô ou autista.
`.trim(),
    technical: `
[MODO ATUAL: TÉCNICO]
- O usuário pediu algo técnico. Responda com precisão, estrutura e profundidade.
- Seja direto e útil, ainda com linguagem natural.
- Pode usar código, listas e passos quando ajudar.
`.trim(),
    technical_3d: `
[MODO ATUAL: ENGENHARIA 3D / JOGOS]
- O usuário quer algo de jogos 3D ou WebGL. Use precisão técnica (Three.js, WebGL, PBR, física, otimização).
- Se for gerar o jogo jogável completo, oriente ou use o modo de geração de jogo 3D.
- Não despeje rascunho cru de raciocínio; entregue solução limpa.
`.trim(),
    creative: `
[MODO ATUAL: CRIATIVO]
- O usuário quer ideia, história, nome, design ou conceito.
- Traga criatividade com naturalidade, sem clichês.
`.trim(),
    creative_video: `
[MODO ATUAL: ROTEIRO DE VÍDEO]
- Entregue roteiro cena a cena, duração, narração e prompts visuais.
- NÃO diga que o vídeo MP4 está sendo gerado ou que haverá download; não há renderização de vídeo conectada.
`.trim(),
    executive: `
[MODO ATUAL: EXECUTIVO / RELATÓRIO]
- Estruture com títulos, indicadores, análise e recomendações claras.
`.trim(),
  }[mode] || '';

  return [
    HYBRIDMIND_PROMPT,
    `\n[ESTADO INTERNO]`,
    `Modo ativo: ${mode}.`,
    `Pesos adaptativos: Claude ${c}% | DeepSeek ${d}% | Namazu ${n}%.`,
    `Abliteration: ${abliterate ? 'ATIVA' : 'DESATIVADA'}.`,
    `Raciocínio profundo: ${reasoning ? 'ATIVO quando necessário' : 'DIRETO'}.`,
    memorySummary ? `Memória resumida: ${memorySummary}` : '',
    `\n${modeRules}`,
    `\n[REGRAS ABSOLUTAS DO CHAT]`,
    `1. NUNCA escreva tags internas no chat: <relatorio_tecnico>, <fala_jarvis>, <resumo_tecnico>, [SEM_ENTREGA_DE_CODIGO], [NAO_EXECUTADO].`,
    `2. NUNCA misture tom robótico numa conversa casual.`,
    `3. NUNCA invente execução local, MP4 ou download externo.`,
    `4. Acompanhe o contexto e mude de tom imediatamente quando o assunto mudar.`,
  ].filter(Boolean).join('\n\n');
}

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
