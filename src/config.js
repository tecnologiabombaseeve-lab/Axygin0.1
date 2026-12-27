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
    ],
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
    summaryEveryMessages: 10,
  },

  // ============================================================
  // ENSEMBLE (Mixture-of-Agents): todos os modelos pensam juntos
  // ============================================================
  ensemble: {
    enabled: process.env.AXYGIN_ENSEMBLE !== 'false',
    // 0 = usar TODOS os modelos da API. > 0 = limitar a N.
    maxModels: Number(process.env.AXYGIN_ENSEMBLE_MAX_MODELS ?? 0),
    // tokens máximos por propositor (cada modelo responde até isso em paralelo)
    perModelTokens: Number(process.env.AXYGIN_ENSEMBLE_PER_MODEL_TOKENS || 900),
    // timeout de cada propositor em ms (para não travar em modelo lento)
    proposerTimeoutMs: Number(process.env.AXYGIN_ENSEMBLE_PROPOSER_TIMEOUT_MS || 25000),
    // orçamento total (em caracteres) para o aggregator ler as respostas
    synthesisBudgetChars: Number(process.env.AXYGIN_ENSEMBLE_SYNTHESIS_BUDGET || 7000),
    // modelo agregador fixo; vazio = escolher automaticamente pelo modo
    aggregator: process.env.AXYGIN_AGGREGATOR_MODEL || '',
    // padrões de modelos utilitários que NÃO devem entrar no ensemble
    excludePatterns: [
      'embed', 'embedding', 'tts', 'text-to-speech', 'whisper', 'stt',
      'dall-e', 'dalle', 'stable-diffusion', 'midjourney', 'imagen',
      'moderation', 'guard', 'rerank', 'audio', 'speech', 'realtime',
      'bge-', 'e5-', 'gte-', 'jina-', 'nomic-embed', 'voyage',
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
    lastEnsemble: null,
  },
  brain: {
    role: 'HybridMind v2.0 (Ensemble MoA)',
    provider: 'openrouter',
    providerLabel: 'OpenRouter/Gateway',
    model: CONFIG.hybridmind.deepseekModel,
    label: 'Ensemble Adaptativo',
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
    role: 'Voz & Áudio (Fantasma)',
    provider: 'elevenlabs',
    providerLabel: 'ElevenLabs + Web Audio DSP',
    model: 'fantasma-dsp-2.0',
    label: 'Fantasma + Reverb 2s + Eco 340ms',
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
    mode: 'Ensemble MoA + 3D Open-World',
    identity: 'Obsidian & Liquid Amber',
    fused: true,
    runtime: RUNTIME,
    roles: [RUNTIME.brain, RUNTIME.executor, RUNTIME.cohere, RUNTIME.audio, RUNTIME.assets],
  };
}
