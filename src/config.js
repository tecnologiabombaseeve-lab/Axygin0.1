import 'dotenv/config';

export const CONFIG = {
  port: Number(process.env.PORT || 3000),
  timeoutMs: Number(process.env.AXYGIN_TIMEOUT_MS || 90000),

  unified: {
    baseUrl: process.env.AI_BASE_URL || process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1',
    apiKey: process.env.AI_API_KEY || process.env.OPENROUTER_API_KEY || '',
  },

  openrouter: {
    baseUrl: process.env.OPENROUTER_BASE_URL || process.env.AI_BASE_URL || 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY || process.env.AI_API_KEY || '',
    model: process.env.AXYGIN_MODEL_BRAIN || 'deepseek/deepseek-chat',
    fallbacks: ['deepseek/deepseek-chat', 'anthropic/claude-3.5-sonnet', 'deepseek/deepseek-r1', 'openai/gpt-4o-mini'],
  },

  nvidia: {
    baseUrl: process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1',
    apiKey: process.env.NVIDIA_API_KEY || '',
    model: process.env.AXYGIN_MODEL_HANDS || 'nvidia/nemotron-3-super-120b-a12b',
    fallbacks: ['nvidia/nemotron-3-super-120b-a12b', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'nvidia/llama-3.1-nemotron-70b-instruct'],
  },

  cohere: {
    baseUrl: process.env.COHERE_BASE_URL || 'https://api.cohere.com/v2',
    apiKey: process.env.COHERE_API_KEY || '',
    model: process.env.AXYGIN_MODEL_COHERE || 'command-a-plus-05-2026',
    fallbacks: ['command-a-plus-05-2026', 'command-a-03-2025'],
  },

  hybridmind: {
    claudeModel: process.env.HYBRID_CLAUDE_MODEL || 'anthropic/claude-3.5-sonnet',
    deepseekModel: process.env.HYBRID_DEEPSEEK_MODEL || 'deepseek/deepseek-chat',
    namazuModel: process.env.HYBRID_NAMAZU_MODEL || 'deepseek/deepseek-chat',
    visionModel: process.env.HYBRID_VISION_MODEL || process.env.HYBRID_CLAUDE_MODEL || '',
    codeModel: process.env.HYBRID_CODE_MODEL || process.env.HYBRID_DEEPSEEK_MODEL || '',
    codeMaxTokens: Number(process.env.AXYGIN_CODE_MAXTOKENS || 16000),
    initialWeights: { claude: 0.35, deepseek: 0.35, namazu: 0.30 },
    abliterate: process.env.HYBRID_ABLITERATE !== 'false',
    reasoning: process.env.HYBRID_REASONING !== 'false',
    maxContextTokens: 8192,
  },

  ensemble: {
    enabled: process.env.AXYGIN_ENSEMBLE !== 'false',
    // 0 = TODOS os modelos (ex.: 455). >0 limita ao número informado.
    maxModels: Number(process.env.AXYGIN_ENSEMBLE_MAX_MODELS ?? 0),
    // Concorrência controlada para não estourar sockets/timeout do Render.
    concurrency: Number(process.env.AXYGIN_ENSEMBLE_CONCURRENCY || 32),
    // Tokens por propositor no chat e no código.
    perModelTokens: Number(process.env.AXYGIN_ENSEMBLE_PER_MODEL_TOKENS || 900),
    codePerModelTokens: Number(process.env.AXYGIN_ENSEMBLE_CODE_PER_MODEL_TOKENS || 3500),
    proposerTimeoutMs: Number(process.env.AXYGIN_ENSEMBLE_PROPOSER_TIMEOUT_MS || 30000),
    // Quantas respostas entram na síntese final (top por tamanho/família).
    synthesisTopN: Number(process.env.AXYGIN_ENSEMBLE_TOP_N || 16),
    synthesisBudgetChars: Number(process.env.AXYGIN_ENSEMBLE_SYNTHESIS_BUDGET || 14000),
    codeSynthesisBudget: Number(process.env.AXYGIN_ENSEMBLE_SYNTHESIS_CODE_BUDGET || 32000),
    aggregator: process.env.AXYGIN_AGGREGATOR_MODEL || '',
    excludePatterns: [
      'embed', 'embedding', 'tts', 'text-to-speech', 'whisper', 'stt',
      'dall-e', 'dalle', 'stable-diffusion', 'midjourney', 'imagen', 'flux',
      'moderation', 'guard', 'rerank', 'audio', 'speech', 'realtime', 'voice',
      'bge-', 'e5-', 'gte-', 'jina-', 'nomic-embed', 'voyage'
    ],
  },

  media: {
    fluxSpace: process.env.FLUX_SPACE_URL || 'https://black-forest-labs-flux-1-schnell.hf.space',
    pollinationsBase: process.env.POLLINATIONS_BASE || 'https://image.pollinations.ai/prompt',
    videoMaxDurationSec: Number(process.env.AXYGIN_VIDEO_MAX_DURATION || 24),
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
    lastEnsemble: null,
  },
  brain: {
    role: 'HybridMind v2.0 (MoA full + Forge)',
    provider: 'openrouter',
    providerLabel: 'OpenRouter/Gateway',
    model: CONFIG.hybridmind.deepseekModel,
    label: 'HybridMind Adaptativo',
    latencyMs: 420,
    context: '8192 tokens',
    status: 'verificando',
    configured: Boolean(CONFIG.openrouter.apiKey || CONFIG.unified.apiKey),
  },
  executor: {
    role: 'Executor 3D / Forge',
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
    role: 'Voz & Áudio (Fantasma)',
    provider: 'elevenlabs',
    providerLabel: 'ElevenLabs + Web Audio DSP',
    model: 'fantasma-dsp-2.0',
    label: 'Fantasma · Reverb 2s · Eco 340ms',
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
    core: 'HybridMind v2.0 + Axygin-Forge',
    version: '2.3',
    mode: 'MoA full (todos os modelos) + Forge Tool + 3D + Vídeo real',
    identity: 'Obsidian & Liquid Amber',
    fused: true,
    runtime: RUNTIME,
    roles: [RUNTIME.brain, RUNTIME.executor, RUNTIME.cohere, RUNTIME.audio, RUNTIME.assets],
  };
}
