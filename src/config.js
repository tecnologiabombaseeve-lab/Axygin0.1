import 'dotenv/config';

export const CONFIG = {
  port: Number(process.env.PORT || 3000),
  timeoutMs: Number(process.env.AXYGIN_TIMEOUT_MS || 90000),

  // Chave unificada (OpenRouter ou agregador compatível com OpenAI)
  unified: {
    baseUrl: process.env.AI_BASE_URL || process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
    apiKey: process.env.AI_API_KEY || process.env.OPENROUTER_API_KEY || '',
  },

  openrouter: {
    baseUrl: process.env.OPENROUTER_BASE_URL || process.env.AI_BASE_URL || 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY || process.env.AI_API_KEY || '',
    model: process.env.AXYGIN_MODEL_BRAIN || 'deepseek/deepseek-chat',
    fallbacks: [
      'deepseek/deepseek-chat',
      'anthropic/claude-3.5-sonnet',
      'deepseek/deepseek-r1',
      'openai/gpt-4o-mini',
    ],
  },

  nvidia: {
    baseUrl: process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1',
    apiKey: process.env.NVIDIA_API_KEY || '',
    model: process.env.AXYGIN_MODEL_HANDS || 'nvidia/nemotron-3-super-120b-a12b',
    fallbacks: [
      'nvidia/nemotron-3-super-120b-a12b',
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      'nvidia/llama-3.1-nemotron-70b-instruct',
      'nvidia/llama-3.3-nemotron-super-49b-v1',
    ],
  },

  cohere: {
    baseUrl: process.env.COHERE_BASE_URL || 'https://api.cohere.com/v2',
    apiKey: process.env.COHERE_API_KEY || '',
    model: process.env.AXYGIN_MODEL_COHERE || 'command-a-plus-05-2026',
    fallbacks: ['command-a-plus-05-2026', 'command-a-03-2025', 'command-r-plus-08-2024'],
  },

  hybridmind: {
    claudeModel: process.env.HYBRID_CLAUDE_MODEL || 'anthropic/claude-3.5-sonnet',
    deepseekModel: process.env.HYBRID_DEEPSEEK_MODEL || 'deepseek/deepseek-chat',
    namazuModel: process.env.HYBRID_NAMAZU_MODEL || 'deepseek/deepseek-chat',
    initialWeights: { claude: 0.35, deepseek: 0.35, namazu: 0.30 },
    abliterate: process.env.HYBRID_ABLITERATE !== 'false',
    reasoning: process.env.HYBRID_REASONING !== 'false',
    maxContextTokens: 8192,
    summaryEveryMessages: 10,
  },

  audio: {
    elevenlabsKey: process.env.ELEVENLABS_API_KEY || '',
    ttsVoiceId: process.env.ELEVENLABS_TTS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM',
    sfxEnabled: process.env.ELEVENLABS_SFX_ENABLED === 'true',
  },

  assets: {
    enablePolyHaven: true,
    enableAmbientCG: true,
    maxModelsPerRequest: 2,
    maxTexturesPerRequest: 3,
  },
};

export const RUNTIME = {
  hybrid: {
    weights: { ...CONFIG.hybridmind.initialWeights },
    mode: 'natural',
    abliterate: CONFIG.hybridmind.abliterate,
    reasoning: CONFIG.hybridmind.reasoning,
    memoryCount: 0,
    lastEvaluation: null,
  },
  brain: {
    role: 'HybridMind v2.0 (Claude + DeepSeek + Namazu)',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    model: CONFIG.hybridmind.deepseekModel,
    label: 'HybridMind Adaptativo',
    latencyMs: 420,
    context: '8192 tokens',
    status: 'verificando',
    configured: Boolean(CONFIG.openrouter.apiKey || CONFIG.unified.apiKey),
  },
  executor: {
    role: 'Executor 3D (VENICE-CORE)',
    provider: 'nvidia',
    providerLabel: 'NVIDIA NIM',
    model: CONFIG.nvidia.model,
    label: 'Nemotron 3 Super 120B',
    latencyMs: 670,
    context: '1M tokens',
    status: 'verificando',
    configured: Boolean(CONFIG.nvidia.apiKey),
  },
  cohere: {
    role: 'Cérebro Empresarial',
    provider: 'cohere',
    providerLabel: 'Cohere',
    model: CONFIG.cohere.model,
    label: 'Command A+',
    latencyMs: 380,
    context: '128K tokens',
    status: 'verificando',
    configured: Boolean(CONFIG.cohere.apiKey),
  },
  audio: {
    role: 'Voz & Áudio (DSP v5.0)',
    provider: 'elevenlabs',
    providerLabel: 'ElevenLabs + Web Audio DSP',
    model: 'venice-dsp-5.0',
    label: 'Lowshelf +9dB · Delay 14ms · Convolver 1.8s',
    latencyMs: 160,
    context: 'Sync facial em tempo real',
    status: CONFIG.audio.elevenlabsKey ? 'online' : 'procedural',
    configured: Boolean(CONFIG.audio.elevenlabsKey),
  },
  assets: {
    role: 'Assets PBR CC0',
    provider: 'cc0',
    providerLabel: 'Poly Haven + ambientCG',
    model: 'cc0',
    label: 'GLB + PBR + Fallback procedural',
    latencyMs: 90,
    context: 'Sem chave',
    status: 'online',
    configured: true,
  },
};

export const ENGINES = {
  get brain() { return RUNTIME.brain.model; },
  get hands() { return RUNTIME.executor.model; },
  get cohere() { return RUNTIME.cohere.model; },
};

export const ENGINE_NAME = 'HybridMind';

export function getEngineCatalog() {
  return {
    name: 'Axygin',
    core: 'HybridMind v2.0',
    version: '2.0',
    mode: 'Natural + Técnico Adaptativo + 3D Open-World',
    identity: 'Obsidian & Liquid Amber',
    fused: true,
    runtime: RUNTIME,
    roles: [RUNTIME.brain, RUNTIME.executor, RUNTIME.cohere, RUNTIME.audio, RUNTIME.assets],
  };
}
