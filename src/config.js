import 'dotenv/config';

export const CONFIG = {
  port: Number(process.env.PORT || 3000),

  openrouter: {
    baseUrl: process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY || '',
    model: process.env.AXYGIN_MODEL_BRAIN || 'deepseek/deepseek-v4-flash',
  },

  nvidia: {
    baseUrl: process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1',
    apiKey: process.env.NVIDIA_API_KEY || '',
    model: process.env.AXYGIN_MODEL_HANDS || 'nvidia/nemotron-3-ultra-550b-a55b',
  },

  timeoutMs: Number(process.env.AXYGIN_TIMEOUT_MS || 120000),

  audio: {
    elevenlabsKey: process.env.ELEVENLABS_API_KEY || '',
    ttsVoiceId: process.env.ELEVENLABS_TTS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM',
    sfxEnabled: process.env.ELEVENLABS_SFX_ENABLED === 'true',
  },

  assets: {
    polyPizzaKey: process.env.POLY_PIZZA_API_KEY || '',
    sketchfabToken: process.env.SKETCHFAB_API_TOKEN || '',
    enablePolyHaven: true,
    enableAmbientCG: true,
    maxModelsPerRequest: 3,
    maxTexturesPerRequest: 4,
  },
};

// Núcleo fundido — os papéis rodam juntos, sem troca manual em runtime
export const RUNTIME = {
  brain: {
    role: 'Axygin · Cérebro',
    provider: 'openrouter',
    providerLabel: 'OpenRouter',
    model: CONFIG.openrouter.model,
    label: 'DeepSeek V4 Flash',
    latencyMs: 420,
    context: '128K tokens',
    status: 'operacional',
  },
  executor: {
    role: 'Executor · Mãos',
    provider: 'nvidia',
    providerLabel: 'NVIDIA',
    model: CONFIG.nvidia.model,
    label: 'Nemotron 3 Ultra',
    latencyMs: 670,
    context: '32K tokens',
    status: 'operacional',
  },
  audio: {
    role: 'Voz & Áudio',
    provider: 'elevenlabs',
    providerLabel: 'ElevenLabs + Web Audio',
    label: 'Voz Processada + Sync Facial',
    latencyMs: 180,
    context: 'Sync em tempo real',
    status: 'operacional',
  },
  assets: {
    role: 'Assets PBR CC0',
    provider: 'cc0',
    providerLabel: 'Poly Haven + ambientCG',
    label: 'Modelos & Texturas + Procedural',
    latencyMs: 90,
    context: 'Fallback 100% procedural',
    status: 'operacional',
  },
};

export const ENGINES = {
  get brain() {
    return RUNTIME.brain.model;
  },
  get hands() {
    return RUNTIME.executor.model;
  },
};

export const ENGINE_NAME = 'Axygin';

export const FUSED_ROLES = [
  RUNTIME.brain,
  RUNTIME.executor,
  RUNTIME.audio,
  RUNTIME.assets,
];

export function getEngineCatalog() {
  return {
    name: ENGINE_NAME,
    version: '0.1.0',
    mode: 'Fundido · 3D Open-World + Assistente Corporativo',
    identity: 'Obsidian & Liquid Amber',
    fused: true,
    configured: {
      openrouter: Boolean(CONFIG.openrouter.apiKey),
      nvidia: Boolean(CONFIG.nvidia.apiKey),
      elevenlabs: Boolean(CONFIG.audio.elevenlabsKey),
    },
    runtime: RUNTIME,
    roles: FUSED_ROLES,
    audio: {
      configured: Boolean(CONFIG.audio.elevenlabsKey),
      sfxEnabled: Boolean(CONFIG.audio.elevenlabsKey && CONFIG.audio.sfxEnabled),
      voiceChain: [
        'Lowshelf +8 dB @ 140 Hz (peso)',
        'Lowpass 3600 Hz (anti-chiado)',
        'WaveShaper tanh drive 18 (soft clipping 4x oversample)',
        'Delay paralelo 220 ms (feedback 0.22 / volume 0.25)',
        'Convolver reverb procedural 1.8 s (volume 0.30)',
        'DynamicsCompressor final (-6 dB)',
      ],
    },
    assets: [
      { id: 'polyhaven', label: 'Poly Haven', license: 'CC0', enabled: true },
      { id: 'ambientcg', label: 'ambientCG', license: 'CC0', enabled: true },
      { id: 'polypizza', label: 'Poly Pizza', license: 'CC0/CC-BY', enabled: Boolean(CONFIG.assets.polyPizzaKey) },
    ],
    rules: [
      'Motores fundidos operando juntos sem troca manual',
      '3D Open-World obrigatório (pedido 2D reformulado para 3D)',
      'PBR anti-porcelana (roughnessMap + normalMap)',
      'Three.js CDN ESM + InstancedMesh',
      '1 DirectionalLight + 1 HemisphereLight + FogExp2',
      'Sem rate-limit por IP',
      'Sandbox isolado sem allow-same-origin',
    ],
  };
}
