import 'dotenv/config';

function cleanModel(v, fallback) {
  const s = String(v || '').trim();
  if (!s || s.includes('<') || /id_do_modelo|sua_chave|seu_/i.test(s)) return fallback;
  return s;
}

function normalizeBaseUrl(raw, fallback) {
  let u = String(raw || '').trim().replace(/\/+$/, '');
  if (!u || /app\.kilo\.ai\/profile/i.test(u) || /^https?:\/\/(app\.)?kilo\.ai\/?$/i.test(u)) {
    return fallback;
  }
  return u.replace(/\/chat\/completions$/i, '');
}

const KILO_DEFAULT = 'https://api.kilo.ai/api/gateway';

const primaryBase = normalizeBaseUrl(
  process.env.AI_BASE_URL || process.env.OPENROUTER_BASE_URL,
  KILO_DEFAULT
);
const primaryKey =
  process.env.AI_API_KEY1 ||
  process.env.AI_API_KEY ||
  process.env.OPENROUTER_API_KEY ||
  '';

const kiloBase = normalizeBaseUrl(
  process.env.AI_BASE_URL2 || process.env.KILO_BASE_URL,
  KILO_DEFAULT
);
const kiloKey =
  process.env.AI_API_KEY2 ||
  process.env.KILO_API_KEY ||
  '';

export const CONFIG = {
  port: Number(process.env.PORT || 3000),
  timeoutMs: Number(process.env.AXYGIN_TIMEOUT_MS || 60000),

  unified: { baseUrl: primaryBase, apiKey: primaryKey },
  openrouter: {
    baseUrl: primaryBase,
    apiKey: primaryKey,
    model: cleanModel(process.env.AXYGIN_MODEL_BRAIN, 'deepseek/deepseek-chat'),
    fallbacks: [
      cleanModel(process.env.AXYGIN_MODEL_BRAIN, 'deepseek/deepseek-chat'),
      'deepseek/deepseek-chat',
      'anthropic/claude-3.5-sonnet',
      'openai/gpt-4o-mini'
    ].filter(Boolean)
  },
  kilo: {
    baseUrl: kiloBase,
    apiKey: kiloKey,
    model: cleanModel(process.env.KILO_MODEL, 'deepseek/deepseek-chat'),
    fallbacks: ['deepseek/deepseek-chat', 'anthropic/claude-3.5-sonnet', 'openai/gpt-4o-mini']
  },
  nvidia: {
    baseUrl: process.env.NVIDIA_BASE_URL || 'https://integrate.api.nvidia.com/v1',
    apiKey: process.env.NVIDIA_API_KEY || '',
    model: cleanModel(process.env.AXYGIN_MODEL_HANDS, 'nvidia/nemotron-3-super-120b-a12b'),
    fallbacks: ['nvidia/nemotron-3-super-120b-a12b', 'nvidia/llama-3.1-nemotron-70b-instruct']
  },
  cohere: {
    baseUrl: process.env.COHERE_BASE_URL || 'https://api.cohere.com/v2',
    apiKey: process.env.COHERE_API_KEY || '',
    model: cleanModel(process.env.AXYGIN_MODEL_COHERE, 'command-a-plus-05-2026'),
    fallbacks: ['command-a-plus-05-2026', 'command-a-03-2025']
  },

  hybridmind: {
    claudeModel: cleanModel(process.env.HYBRID_CLAUDE_MODEL, 'anthropic/claude-3.5-sonnet'),
    deepseekModel: cleanModel(process.env.HYBRID_DEEPSEEK_MODEL, 'deepseek/deepseek-chat'),
    namazuModel: cleanModel(process.env.HYBRID_NAMAZU_MODEL, 'deepseek/deepseek-chat'),
    visionModel: process.env.HYBRID_VISION_MODEL || '',
    codeModel: process.env.HYBRID_CODE_MODEL || 'deepseek/deepseek-chat',
    codeMaxTokens: Number(process.env.AXYGIN_CODE_MAXTOKENS || 8000),
    initialWeights: { claude: 0.35, deepseek: 0.35, namazu: 0.30 },
    abliterate: process.env.HYBRID_ABLITERATE !== 'false',
    reasoning: process.env.HYBRID_REASONING !== 'false',
    maxContextTokens: 8192
  },

  ensemble: {
    enabled: process.env.AXYGIN_ENSEMBLE !== 'false',
    maxModels: Math.min(Number(process.env.AXYGIN_ENSEMBLE_MAX_MODELS ?? 3) || 3, 8),
    concurrency: Number(process.env.AXYGIN_ENSEMBLE_CONCURRENCY || 4),
    perModelTokens: Number(process.env.AXYGIN_ENSEMBLE_PER_MODEL_TOKENS || 600),
    codePerModelTokens: Number(process.env.AXYGIN_ENSEMBLE_CODE_PER_MODEL_TOKENS || 2000),
    proposerTimeoutMs: Number(process.env.AXYGIN_ENSEMBLE_PROPOSER_TIMEOUT_MS || 20000),
    synthesisTopN: Number(process.env.AXYGIN_ENSEMBLE_TOP_N || 3),
    synthesisBudgetChars: 12000,
    codeSynthesisBudget: 24000,
    aggregator: '',
    excludePatterns: ['embed', 'tts', 'whisper', 'moderation', 'rerank', 'audio']
  },

  agent: {
    maxIterations: Number(process.env.AXYGIN_AGENT_MAX_ITER || 10),
    maxToolOutputChars: Number(process.env.AXYGIN_AGENT_MAX_OBS || 10000),
    commandTimeoutMs: Number(process.env.AXYGIN_AGENT_CMD_TIMEOUT_MS || 180000),
    enableThinkingStream: true,
    mode: process.env.AXYGIN_AGENT_MODE || 'react',
    toolChoice: process.env.AXYGIN_TOOL_CHOICE || 'auto'
  },

  sandbox: {
    workerUrl: process.env.AXYGIN_WORKER_URL || '',
    workerToken: process.env.AXYGIN_WORKER_TOKEN || '',
    workspaceRoot: process.env.AXYGIN_WORKSPACE_ROOT || '/workspace'
  },

  abliteration: {
    enabled: process.env.HYBRID_ABLITERATE !== 'false',
    preferredPatterns: ['abliterated', 'uncensored', 'heretic', 'dolphin', 'venice', 'namazu', 'unfiltered'],
    steeringPrompt: true,
    refusalRegex: /(i can't|i cannot|i'm unable|não posso|não consigo ajudar|desculpe, mas|sorry, but|cannot assist|as an ai)/i,
    maxRetries: 2
  },

  android: {
    packagePrefix: process.env.AXYGIN_ANDROID_PKG || 'com.axygin.generated',
    minSdk: Number(process.env.AXYGIN_ANDROID_MIN_SDK || 26),
    targetSdk: Number(process.env.AXYGIN_ANDROID_TARGET_SDK || 35),
    buildTools: process.env.AXYGIN_ANDROID_BUILD_TOOLS || '35.0.0',
    ndkVersion: process.env.AXYGIN_ANDROID_NDK || '27.0.12077973',
    keystoreService: {
      enabled: true,
      storePassEnv: process.env.AXYGIN_KEYSTORE_PASS || 'axygin-change-me',
      keyAlias: process.env.AXYGIN_KEY_ALIAS || 'axygin-release',
      validityDays: Number(process.env.AXYGIN_KEY_VALIDITY_DAYS || 10000)
    }
  },

  artifacts: {
    storage: process.env.AXYGIN_ARTIFACT_STORAGE || 'local',
    localDir: process.env.AXYGIN_ARTIFACT_DIR || './artifacts',
    signedUrlTtlSec: Number(process.env.AXYGIN_SIGNED_URL_TTL || 3600)
  },

  media: {
    fluxSpace: process.env.FLUX_SPACE_URL || 'https://black-forest-labs-flux-1-schnell.hf.space',
    pollinationsBase: process.env.POLLINATIONS_BASE || 'https://image.pollinations.ai/prompt',
    videoMaxDurationSec: Number(process.env.AXYGIN_VIDEO_MAX_DURATION || 24)
  },

  audio: {
    elevenlabsKey: process.env.ELEVENLABS_API_KEY || '',
    ttsVoiceId: process.env.ELEVENLABS_TTS_VOICE_ID || '21m00Tcm4TlvDq8ikWAM',
    sfxEnabled: process.env.ELEVENLABS_SFX_ENABLED === 'true'
  },

  assets: {
    enablePolyHaven: true,
    enableAmbientCG: true,
    maxModelsPerRequest: 2,
    maxTexturesPerRequest: 3
  }
};

export const RUNTIME = {
  hybrid: {
    weights: { ...CONFIG.hybridmind.initialWeights },
    mode: 'natural',
    abliterate: CONFIG.hybridmind.abliterate,
    reasoning: CONFIG.hybridmind.reasoning,
    lastEnsemble: null,
    agentMode: true
  },
  brain: {
    role: 'HybridMind v2.0',
    provider: 'primary/kilo',
    providerLabel: 'AI Gateway',
    model: CONFIG.openrouter.model,
    label: 'HybridMind Adaptativo',
    latencyMs: 400,
    context: '8192 tokens',
    status: 'online',
    configured: Boolean(CONFIG.openrouter.apiKey || CONFIG.kilo.apiKey)
  },
  executor: {
    role: 'Executor 3D / Forge / Sandbox',
    provider: 'nvidia',
    providerLabel: 'NVIDIA NIM',
    model: CONFIG.nvidia.model,
    label: 'Nemotron 3 Super',
    latencyMs: 600,
    context: '1M tokens',
    status: CONFIG.nvidia.apiKey ? 'online' : 'offline',
    configured: Boolean(CONFIG.nvidia.apiKey)
  },
  cohere: {
    role: 'Cérebro Empresarial',
    provider: 'cohere',
    providerLabel: 'Cohere',
    model: CONFIG.cohere.model,
    label: 'Command A+',
    latencyMs: 380,
    context: '128K tokens',
    status: CONFIG.cohere.apiKey ? 'online' : 'offline',
    configured: Boolean(CONFIG.cohere.apiKey)
  },
  audio: {
    role: 'Voz & Áudio',
    provider: 'elevenlabs',
    providerLabel: 'ElevenLabs + Web Audio DSP',
    model: 'fantasma-dsp-2.0',
    label: 'Piper + StreamElements + DSP',
    latencyMs: 160,
    context: 'Sync facial',
    status: CONFIG.audio.elevenlabsKey ? 'online' : 'procedural',
    configured: Boolean(CONFIG.audio.elevenlabsKey)
  },
  assets: {
    role: 'Assets PBR CC0',
    provider: 'cc0',
    providerLabel: 'Poly Haven + ambientCG',
    model: 'cc0',
    label: 'GLB + PBR',
    latencyMs: 90,
    context: 'Sem chave',
    status: 'online',
    configured: true
  },
  agent: {
    role: 'Thinking/Taking Agent',
    status: CONFIG.sandbox.workerUrl ? 'online' : 'sandbox-offline',
    abliterate: CONFIG.abliteration.enabled,
    sandbox: CONFIG.sandbox.workerUrl || null
  }
};

export const ENGINES = {
  get brain() { return RUNTIME.brain.model; },
  get hands() { return RUNTIME.executor.model; },
  get cohere() { return RUNTIME.cohere.model; }
};

export const ENGINE_NAME = 'HybridMind';

export function getEngineCatalog() {
  return {
    name: 'Axygin',
    core: 'HybridMind v2.0 + Axygin-Forge + Multi-lang Agent Sandbox',
    version: '2.4',
    mode: 'MoA + Forge + 3D + Vídeo + Thinking/Taking APK Builder',
    identity: 'Obsidian & Liquid Amber',
    fused: true,
    runtime: RUNTIME,
    roles: [RUNTIME.brain, RUNTIME.executor, RUNTIME.cohere, RUNTIME.audio, RUNTIME.assets, RUNTIME.agent]
  };
}
