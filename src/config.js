import 'dotenv/config';

export const CONFIG = {
  port: Number(process.env.PORT || 3000),
  timeoutMs: Number(process.env.AXYGIN_TIMEOUT_MS || 120000),

  openrouter: {
    baseUrl: process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY || '',
    model: process.env.AXYGIN_MODEL_BRAIN || 'deepseek/deepseek-v4.1-flash-1017',
    fallbacks: [
      'deepseek/deepseek-v4.1-flash-1017',
      'deepseek/deepseek-chat',
      'deepseek/deepseek-r1',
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
    fallbacks: [
      'command-a-plus-05-2026',
      'command-a-03-2025',
      'command-r-plus-08-2024',
    ],
  },

  audio: {
    elevenlabsKey: process.env.ELEVENLABS_API_KEY || '',
    ttsVoiceId: process.env.ELEVENLABS_TTS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM',
    sfxEnabled: process.env.ELEVENLABS_SFX_ENABLED === 'true',
  },

  assets: {
    enablePolyHaven: true,
    enableAmbientCG: true,
    maxModelsPerRequest: 3,
    maxTexturesPerRequest: 4,
  },
};

export const RUNTIME = {
  brain: {
    role: 'Cérebro Lógico (Axygin)',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    model: CONFIG.openrouter.model,
    label: 'DeepSeek V4.1 Flash',
    latencyMs: 420,
    context: '1M tokens',
    status: 'verificando',
    configured: Boolean(CONFIG.openrouter.apiKey),
  },
  executor: {
    role: 'Executor (Mãos)',
    provider: 'nvidia',
    providerLabel: 'NVIDIA NIM',
    model: CONFIG.nvidia.model,
    label: 'Nemotron 3 Super 120B',
    latencyMs: 670,
    context: '1M tokens',
    status: 'verificando',
    configured: Boolean(CONFIG.nvidia.apiKey),
    resolvedModel: null,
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
    label: 'Lowshelf +9dB · Delay 14ms · Convolver 1.8s · Compressor -14dB',
    latencyMs: 160,
    context: 'Sync facial em tempo real',
    status: 'operacional',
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
    status: 'operacional',
    configured: true,
  },
};

export const ENGINES = {
  get brain() { return RUNTIME.brain.model; },
  get hands() { return RUNTIME.executor.resolvedModel || RUNTIME.executor.model; },
  get cohere() { return RUNTIME.cohere.model; },
};

export const ENGINE_NAME = 'VENICE-CORE';

export function getEngineCatalog() {
  return {
    name: 'Axygin',
    core: ENGINE_NAME,
    version: '5.0',
    mode: 'Cérebro Fundido (OpenRouter + NVIDIA + Cohere) + 3D Open-World',
    identity: 'Obsidian & Liquid Amber',
    fused: true,
    runtime: RUNTIME,
    roles: [RUNTIME.brain, RUNTIME.executor, RUNTIME.cohere, RUNTIME.audio, RUNTIME.assets],
  };
}
