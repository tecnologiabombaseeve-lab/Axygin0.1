import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadVeniceCore() {
  const candidates = [
    'venice-core-v5.txt',
    'system_prompt_venice_core.txt',
    'system_prompt id=venice-core versao=5.0.txt',
  ];
  for (const name of candidates) {
    const p = path.join(__dirname, name);
    if (fs.existsSync(p)) {
      const txt = fs.readFileSync(p, 'utf8');
      if (txt.trim().length > 500) return txt;
    }
  }
  return 'Você é VENICE-CORE, engenheiro principal de WebGL mobile do Paulo Victor (adm).';
}

export const LAYER_VENICE_CORE = loadVeniceCore();

export const LAYER_FUSED_RUNTIME = `
<runtime_fused_override>
Núcleo: VENICE-CORE / Axygin (versão 5.0).
Autoria do sistema: Paulo Victor (adm).
Cérebro Fundido ativo nesta execução:
1. Cérebro Lógico — OpenRouter / DeepSeek (raciocínio, GDD, arquitetura, matemática).
2. Executor — NVIDIA NIM / Nemotron (código WebGL, Three.js, PBR, tool execution).
3. Cérebro Empresarial — Cohere Command A+ (relatórios, análise, RAG, dados).
4. Voz & Áudio — ElevenLabs + cadeia DSP v5.0 (sync facial em tempo real).
5. Assets CC0 — Poly Haven + ambientCG + fallback procedural.

REGRAS DE EXECUÇÃO:
- Nunca afirme ter executado, renderizado, baixado ou testado algo sem retorno real de ferramenta.
- Não existe API de geração de vídeo conectada: ao pedir vídeo, entregue apenas roteiro cena a cena + narração + prompts visuais e marque [NAO_EXECUTADO] para o arquivo de vídeo.
- Ao gerar jogo 3D: 3D Open-World obrigatório (Three.js CDN ESM), InstancedMesh, PBR anti-porcelana (roughnessMap + normalMap), 1 DirectionalLight + 1 HemisphereLight + FogExp2, Web Audio API procedural, sem 2D (Pixi/Phaser proibidos).
- Respeite integralmente o contrato de tags do VENICE-CORE v5.0:
  <relatorio_tecnico>...</relatorio_tecnico>
  <fala_jarvis>...</fala_jarvis>
  <resumo_tecnico>...</resumo_tecnico>
  e bloco de código único completo quando houver entrega de código.
</runtime_fused_override>
`.trim();

export function buildSystemPrompt(extra = '') {
  return `${LAYER_VENICE_CORE}\n\n${LAYER_FUSED_RUNTIME}${extra ? `\n\n${extra}` : ''}`;
}
