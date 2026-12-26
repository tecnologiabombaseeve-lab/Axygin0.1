// ============================================================================
// Axygin / HybridMind Voice Engine
// 1) ElevenLabs + cadeia DSP VENICE (se houver audioUrl)
// 2) Spellophone (espeak WASM) + cadeia DSP GRANDPA STUDIO (síntese local garantida)
// 3) AnalyserNode sincronizando window.__AXYGIN_VOICE_STATE__ para o rosto 3D
// 4) Exportação WAV
// ============================================================================

let ctxGlobal = null;
let activePlayback = null;
let speechSeq = 0;
let espeakInstance = null;
let espeakLoadingPromise = null;
let ultimoBufferLocal = null;
let presetAtivo = 'grandpa';

window.__AXYGIN_VOICE_STATE__ = {
  speaking: false,
  level: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  spectrum: new Uint8Array(32),
};

export const VOICE_PRESETS = {
  grandpa: {
    label: 'Grandpa (hacker velho)',
    idioma: 'pt-br',
    variante: 'croak',
    cfg: { pitch: 0.78, speed: 115, dist: 25, trem: 0, rev: 30, delay: 0, sub: 0, lp: 6500, vol: 130 },
  },
  hacker: {
    label: 'Hacker (anonymous)',
    idioma: 'pt-br',
    variante: '',
    cfg: { pitch: 0.74, speed: 125, dist: 35, trem: 0, rev: 20, delay: 0, sub: 0, lp: 7000, vol: 130 },
  },
  natural: {
    label: 'Natural (limpa)',
    idioma: 'pt-br',
    variante: '',
    cfg: { pitch: 0.86, speed: 140, dist: 12, trem: 0, rev: 14, delay: 0, sub: 0, lp: 7800, vol: 125 },
  },
  monstro: {
    label: 'Monstro (grave limpo)',
    idioma: 'pt-br',
    variante: 'croak',
    cfg: { pitch: 0.62, speed: 100, dist: 45, trem: 10, rev: 40, delay: 10, sub: 35, lp: 4500, vol: 140 },
  },
  fantasma: {
    label: 'Fantasma (sussurro sala)',
    idioma: 'pt-br',
    variante: 'whisper',
    cfg: { pitch: 0.82, speed: 105, dist: 10, trem: 0, rev: 55, delay: 25, sub: 0, lp: 6000, vol: 150 },
  },
  demonio: {
    label: 'Demônio (grave + sub)',
    idioma: 'pt-br',
    variante: 'croak',
    cfg: { pitch: 0.66, speed: 110, dist: 40, trem: 10, rev: 45, delay: 15, sub: 40, lp: 5000, vol: 140 },
  },
  granny: {
    label: 'Granny (velha má)',
    idioma: 'pt-br',
    variante: 'old',
    cfg: { pitch: 0.88, speed: 115, dist: 20, trem: 25, rev: 35, delay: 0, sub: 0, lp: 6500, vol: 130 },
  },
};

export function setVoicePreset(name) {
  if (VOICE_PRESETS[name]) {
    presetAtivo = name;
    return presetAtivo;
  }
  return presetAtivo;
}

export function getVoicePreset() {
  return presetAtivo;
}

function getAudioCtx() {
  if (!ctxGlobal) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctxGlobal = new AC({ latencyHint: 'interactive' });
  }
  return ctxGlobal;
}

// ============================================================================
// 1. Utilidades DSP (iguais ao GRANDPA STUDIO)
// ============================================================================
function curvaDistorcao(forca) {
  const curva = new Float32Array(2048);
  const k = Math.max(0, Math.min(100, Number(forca) || 0)) / 100;
  for (let i = 0; i < 2048; i++) {
    const x = i / 1024 - 1;
    const suave = Math.tanh(x * (1 + k * 2));
    curva[i] = x * (1 - k * 0.5) + suave * k * 0.5;
  }
  return curva;
}

function impulsoEco(contexto, segundos = 0.35) {
  const tamanho = Math.max(1, Math.floor(contexto.sampleRate * segundos));
  const buffer = contexto.createBuffer(2, tamanho, contexto.sampleRate);
  for (let canal = 0; canal < 2; canal++) {
    const dados = buffer.getChannelData(canal);
    for (let i = 0; i < tamanho; i++) {
      const ruido = Math.random() * 2 - 1;
      const queda = Math.pow(1 - i / tamanho, 3);
      dados[i] = ruido * queda;
    }
  }
  return buffer;
}

// Cadeia legada VENICE (usada quando vem audioUrl do ElevenLabs)
function criarIRLegado(c, dur = 1.8) {
  const rate = c.sampleRate;
  const len = Math.max(1, Math.floor(rate * dur));
  const buf = c.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.5);
    }
  }
  return buf;
}

// ============================================================================
// 2. Sincronia facial via AnalyserNode
// ============================================================================
function conectarAnalyser(sourceNode, ctx) {
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.72;

  sourceNode.connect(analyser);
  analyser.connect(ctx.destination);

  const freq = new Uint8Array(analyser.frequencyBinCount);
  let raf = 0;
  let alive = true;

  function tick() {
    if (!alive) return;
    analyser.getByteFrequencyData(freq);
    const n = freq.length;
    let sum = 0, b = 0, m = 0, t = 0;
    const bEnd = Math.floor(n * 0.14);
    const mEnd = Math.floor(n * 0.52);

    for (let i = 0; i < n; i++) {
      const v = freq[i] / 255;
      sum += v * v;
      if (i < bEnd) b += v;
      else if (i < mEnd) m += v;
      else t += v;
    }

    const rms = Math.sqrt(sum / n);
    const midAvg = m / Math.max(1, mEnd - bEnd);
    const bassAvg = b / Math.max(1, bEnd);
    const trebleAvg = t / Math.max(1, n - mEnd);
    const syllable = rms * 1.45 + midAvg * 0.55 + bassAvg * 0.35;

    const st = window.__AXYGIN_VOICE_STATE__;
    st.speaking = true;
    st.level = Math.min(1, syllable);
    st.bass = Math.min(1, bassAvg);
    st.mid = Math.min(1, midAvg);
    st.treble = Math.min(1, trebleAvg);

    const spec = new Uint8Array(32);
    for (let i = 0; i < 32; i++) spec[i] = freq[Math.floor((i / 32) * n)] || 0;
    st.spectrum = spec;

    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);

  return {
    analyser,
    stop() {
      alive = false;
      cancelAnimationFrame(raf);
      try { analyser.disconnect(); } catch {}
      const st = window.__AXYGIN_VOICE_STATE__;
      st.speaking = false;
      st.level = 0;
      st.bass = 0;
      st.mid = 0;
      st.treble = 0;
    },
  };
}

// ============================================================================
// 3. Simulação de fala (fallback visual se nada tocar)
// ============================================================================
let simRaf = 0;
export function iniciarSincroniaFalaSimulada(duracaoMs = 3500) {
  const st = window.__AXYGIN_VOICE_STATE__;
  const t0 = performance.now();
  cancelAnimationFrame(simRaf);
  st.speaking = true;

  function step(now) {
    const el = now - t0;
    if (el >= duracaoMs) {
      st.speaking = false;
      st.level = 0;
      st.bass = 0;
      st.mid = 0;
      st.treble = 0;
      return;
    }
    const norm = 1 - el / duracaoMs;
    const env = Math.max(0, norm * (Math.sin(el * 0.02) * 0.5 + 0.5));
    st.speaking = true;
    st.level = env * 0.85;
    st.bass = env * 0.8;
    st.mid = env * 0.65;
    st.treble = env * 0.5;
    simRaf = requestAnimationFrame(step);
  }
  simRaf = requestAnimationFrame(step);
}

// ============================================================================
// 4. Tocar buffer único com Analyser
// ============================================================================
function tocarBufferSimples(buffer) {
  const ctx = getAudioCtx();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});

  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const { stop: stopAnalyser } = conectarAnalyser(source, ctx);
  source.onended = () => stopAnalyser();
  source.start();

  return { source, stopAnalyser };
}

function pararTudo() {
  speechSeq++;
  if (activePlayback) {
    try { activePlayback.stop(); } catch {}
    activePlayback = null;
  }
  try { speechSynthesis?.cancel?.(); } catch {}
  const st = window.__AXYGIN_VOICE_STATE__;
  st.speaking = false;
  st.level = 0;
  st.bass = 0;
  st.mid = 0;
  st.treble = 0;
}

// ============================================================================
// 5. Carregar Spellophone (espeak WASM)
// ============================================================================
function carregarScriptSpellophone() {
  return new Promise((resolve, reject) => {
    if (typeof window.Spellophone !== 'undefined') return resolve(window.Spellophone);

    const src = 'https://cdn.jsdelivr.net/npm/@spelling-creator/spellophone@0.2.1/dist/legacy/spellophone.iife.js';
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => {
      if (typeof window.Spellophone !== 'undefined') resolve(window.Spellophone);
      else reject(new Error('Spellophone não carregou'));
    };
    s.onerror = () => reject(new Error('Falha CDN Spellophone'));
    document.head.appendChild(s);
  });
}

async function obterEspeak() {
  if (espeakInstance) return espeakInstance;
  if (espeakLoadingPromise) return espeakLoadingPromise;

  espeakLoadingPromise = (async () => {
    const SP = await carregarScriptSpellophone();
    const espeak = await SP.createEspeak({
      cdn: 'jsdelivr',
      languages: ['pt', 'en'],
    });
    await espeak.loadVoice('pt-br').catch(() => espeak.loadVoice('pt'));
    espeakInstance = espeak;
    return espeak;
  })();

  return espeakLoadingPromise;
}

// ============================================================================
// 6. Síntese local com pipeline do GRANDPA STUDIO
// ============================================================================
function limparTextoParaFala(texto = '') {
  return String(texto)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/[*#_~>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function quebrarEmBlocos(texto, maxLen = 220) {
  const limpo = limparTextoParaFala(texto);
  if (!limpo) return [];
  if (limpo.length <= maxLen) return [limpo];

  const frases = limpo.split(/(?<=[.!?;:])\s+/);
  const blocos = [];
  let atual = '';

  for (const f of frases) {
    if ((atual + ' ' + f).trim().length <= maxLen) {
      atual = (atual + ' ' + f).trim();
    } else {
      if (atual) blocos.push(atual);
      if (f.length <= maxLen) {
        atual = f;
      } else {
        let resto = f;
        while (resto.length > maxLen) {
          let corte = resto.lastIndexOf(' ', maxLen);
          if (corte < 40) corte = maxLen;
          blocos.push(resto.slice(0, corte).trim());
          resto = resto.slice(corte).trim();
        }
        atual = resto;
      }
    }
  }
  if (atual) blocos.push(atual);
  return blocos.filter(Boolean);
}

async function sintetizarBlocoLocal(textoBloco, presetKey) {
  const preset = VOICE_PRESETS[presetKey] || VOICE_PRESETS.grandpa;
  const cfg = preset.cfg;
  const espeak = await obterEspeak();

  const idioma = preset.idioma || 'pt-br';
  try {
    if (preset.variante) await espeak.loadVoice(`${idioma}+${preset.variante}`);
    else await espeak.loadVoice(idioma);
  } catch {
    await espeak.loadVoice(idioma).catch(() => {});
  }

  espeak.setParameter('rate', Number(cfg.speed));
  espeak.setParameter('pitch', 25);
  espeak.setParameter('range', 50);
  espeak.setParameter('volume', 120);

  const resultado = espeak.synthesize(textoBloco);
  const amostras = resultado.samples;
  const taxa = resultado.sampleRate || espeak.sampleRate || 22050;

  const pitch = Number(cfg.pitch);
  const ecoQtd = Number(cfg.rev) / 100;
  const delayQtd = Number(cfg.delay) / 100;
  const subQtd = Number(cfg.sub) / 100;
  const tremor = Number(cfg.trem) / 100;

  const duracao = (amostras.length / taxa / pitch) + 1.1;
  const total = Math.max(1, Math.ceil(44100 * duracao));
  const offline = new OfflineAudioContext(2, total, 44100);

  const bufferBase = offline.createBuffer(1, amostras.length, taxa);
  const canal = bufferBase.getChannelData(0);
  for (let i = 0; i < amostras.length; i++) {
    canal[i] = amostras[i] / 32768;
  }

  const fonte = offline.createBufferSource();
  fonte.buffer = bufferBase;
  fonte.playbackRate.value = pitch;

  const passaAltas = offline.createBiquadFilter();
  passaAltas.type = 'highpass';
  passaAltas.frequency.value = 80;

  const peito = offline.createBiquadFilter();
  peito.type = 'peaking';
  peito.frequency.value = 300;
  peito.Q.value = 0.8;
  peito.gain.value = 4;

  const saturacao = offline.createWaveShaper();
  saturacao.curve = curvaDistorcao(Number(cfg.dist));
  saturacao.oversample = '4x';

  const clareza = offline.createBiquadFilter();
  clareza.type = 'lowpass';
  clareza.frequency.value = Number(cfg.lp);

  const ganhoTremor = offline.createGain();
  ganhoTremor.gain.value = 1 - tremor / 2;

  const oscilador = offline.createOscillator();
  oscilador.frequency.value = 8;
  const ganhoOscilador = offline.createGain();
  ganhoOscilador.gain.value = tremor / 2;
  oscilador.connect(ganhoOscilador);
  ganhoOscilador.connect(ganhoTremor.gain);
  oscilador.start();

  const transformada = offline.createGain();

  fonte.connect(passaAltas);
  passaAltas.connect(peito);
  peito.connect(saturacao);
  saturacao.connect(clareza);
  clareza.connect(ganhoTremor);
  ganhoTremor.connect(transformada);

  if (subQtd > 0) {
    const fonteSub = offline.createBufferSource();
    fonteSub.buffer = bufferBase;
    fonteSub.playbackRate.value = pitch * 0.5;

    const filtroSub = offline.createBiquadFilter();
    filtroSub.type = 'lowpass';
    filtroSub.frequency.value = 260;

    const ganhoSub = offline.createGain();
    ganhoSub.gain.value = subQtd * 0.7;

    fonteSub.connect(filtroSub);
    filtroSub.connect(ganhoSub);
    ganhoSub.connect(transformada);
    fonteSub.start();
  }

  const volume = offline.createGain();
  volume.gain.value = Number(cfg.vol) / 100;

  const compressor = offline.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.ratio.value = 6;

  volume.connect(compressor);
  compressor.connect(offline.destination);

  const direto = offline.createGain();
  direto.gain.value = 0.95;
  transformada.connect(direto);
  direto.connect(volume);

  if (ecoQtd > 0) {
    const convolver = offline.createConvolver();
    convolver.buffer = impulsoEco(offline, 0.35);

    const filtroEco = offline.createBiquadFilter();
    filtroEco.type = 'highpass';
    filtroEco.frequency.value = 300;

    const ganhoEco = offline.createGain();
    ganhoEco.gain.value = ecoQtd * 0.35;

    transformada.connect(convolver);
    convolver.connect(filtroEco);
    filtroEco.connect(ganhoEco);
    ganhoEco.connect(volume);
  }

  if (delayQtd > 0) {
    const delay = offline.createDelay(1);
    delay.delayTime.value = 0.24;

    const feedback = offline.createGain();
    feedback.gain.value = 0.3;

    const filtroDelay = offline.createBiquadFilter();
    filtroDelay.type = 'lowpass';
    filtroDelay.frequency.value = 2500;

    const ganhoDelay = offline.createGain();
    ganhoDelay.gain.value = delayQtd * 0.5;

    transformada.connect(delay);
    delay.connect(filtroDelay);
    filtroDelay.connect(feedback);
    feedback.connect(delay);
    filtroDelay.connect(ganhoDelay);
    ganhoDelay.connect(volume);
  }

  fonte.start();
  return await offline.startRendering();
}

// ============================================================================
// 7. Falar texto pela IA usando Spellophone (automático e garantido)
// ============================================================================
export async function falarTextoIA(texto = '', opts = {}) {
  const { preset = presetAtivo, interrupt = true } = opts;
  const blocos = quebrarEmBlocos(texto, 220);
  if (!blocos.length) return { ok: false, reason: 'texto vazio' };

  if (interrupt) pararTudo();
  const seq = ++speechSeq;

  const ctx = getAudioCtx();
  if (ctx.state === 'suspended') {
    try { await ctx.resume(); } catch {}
  }

  let bufferCompleto = null;

  try {
    for (let i = 0; i < blocos.length; i++) {
      if (seq !== speechSeq) return { ok: false, cancelled: true };

      const bloco = blocos[i];
      const renderizado = await sintetizarBlocoLocal(bloco, preset);
      if (seq !== speechSeq) return { ok: false, cancelled: true };

      if (!bufferCompleto && blocos.length === 1) {
        bufferCompleto = renderizado;
      }

      await new Promise((resolve) => {
        if (seq !== speechSeq) return resolve();
        const source = ctx.createBufferSource();
        source.buffer = renderizado;
        const { stop: stopAnalyser } = conectarAnalyser(source, ctx);

        activePlayback = {
          stop() {
            stopAnalyser();
            try { source.stop(); } catch {}
            resolve();
          },
        };

        source.onended = () => {
          stopAnalyser();
          if (activePlayback && activePlayback.source === source) activePlayback = null;
          resolve();
        };
        activePlayback.source = source;
        source.start();
      });
    }

    if (bufferCompleto) {
      ultimoBufferLocal = bufferCompleto;
    } else if (blocos.length > 0) {
      const primeiro = await sintetizarBlocoLocal(blocos[0], preset).catch(() => null);
      if (primeiro) ultimoBufferLocal = primeiro;
    }

    return { ok: true, buffer: ultimoBufferLocal };
  } catch (err) {
    console.error('[voice local]', err);
    // Fallback raro: Web Speech API do navegador, se o WASM falhar
    try {
      if ('speechSynthesis' in window) {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(texto.slice(0, 600));
        u.lang = 'pt-BR';
        u.pitch = 0.8;
        u.rate = 0.95;
        speechSynthesis.speak(u);
      }
    } catch {}
    return { ok: false, error: err.message };
  }
}

// ============================================================================
// 8. Cadeia legada VENICE para audioUrl (ElevenLabs)
// ============================================================================
export async function tocarVozVeniceCORE(audioInput, opts = {}) {
  const { volume = 0.95 } = opts;
  pararTudo();

  const ctx = getAudioCtx();
  if (ctx.state === 'suspended') {
    try { await ctx.resume(); } catch {}
  }

  let audioBuf;
  try {
    if (audioInput instanceof AudioBuffer) {
      audioBuf = audioInput;
    } else {
      const res = await fetch(audioInput);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const ab = await res.arrayBuffer();
      audioBuf = await new Promise((resolve, reject) => {
        let settled = false;
        const ok = (b) => { if (!settled) { settled = true; resolve(b); } };
        const fail = (e) => { if (!settled) { settled = true; reject(e); } };
        try {
          const maybe = ctx.decodeAudioData(ab, ok, fail);
          if (maybe?.then) maybe.then(ok, fail);
        } catch (e) { fail(e); }
      });
    }
  } catch (err) {
    console.warn('[voice elevenlabs] falha, usando local:', err.message);
    return { ok: false, error: err };
  }

  const src = ctx.createBufferSource();
  src.buffer = audioBuf;
  src.playbackRate.value = 0.9;

  const shelf = ctx.createBiquadFilter();
  shelf.type = 'lowshelf';
  shelf.frequency.value = 130;
  shelf.gain.value = 9;

  const seco = ctx.createGain();
  seco.gain.value = 0.75;

  const delay = ctx.createDelay(0.1);
  delay.delayTime.value = 0.014;
  const eco = ctx.createGain();
  eco.gain.value = 0.18;

  const conv = ctx.createConvolver();
  conv.normalize = true;
  conv.buffer = criarIRLegado(ctx, 1.8);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2400;

  const umido = ctx.createGain();
  umido.gain.value = 0.25;

  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 8;
  comp.ratio.value = 10;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;

  const soma = ctx.createGain();
  soma.gain.value = Math.max(0.1, Math.min(1, volume));

  src.connect(shelf);
  shelf.connect(seco);
  seco.connect(soma);

  shelf.connect(delay);
  delay.connect(eco);
  eco.connect(soma);

  shelf.connect(conv);
  conv.connect(lp);
  lp.connect(umido);
  umido.connect(soma);

  soma.connect(comp);

  const { stop: stopAnalyser } = conectarAnalyser(comp, ctx);

  return new Promise((resolve) => {
    src.onended = () => {
      stopAnalyser();
      activePlayback = null;
      resolve({ ok: true });
    };
    activePlayback = {
      source: src,
      stop() {
        stopAnalyser();
        try { src.stop(); } catch {}
        resolve({ ok: false, cancelled: true });
      },
    };
    src.start();
  });
}

// ============================================================================
// 9. Exportar último áudio em WAV
// ============================================================================
function bufferParaWav(buffer) {
  const canais = Math.min(2, buffer.numberOfChannels);
  const total = buffer.length * canais;
  const arquivo = new ArrayBuffer(44 + total * 2);
  const visao = new DataView(arquivo);

  function escrever(deslocamento, texto) {
    for (let i = 0; i < texto.length; i++) visao.setUint8(deslocamento + i, texto.charCodeAt(i));
  }

  escrever(0, 'RIFF');
  visao.setUint32(4, 36 + total * 2, true);
  escrever(8, 'WAVEfmt ');
  visao.setUint32(16, 16, true);
  visao.setUint16(20, 1, true);
  visao.setUint16(22, canais, true);
  visao.setUint32(24, 44100, true);
  visao.setUint32(28, 88200, true);
  visao.setUint16(32, canais * 2, true);
  visao.setUint16(34, 16, true);
  escrever(36, 'data');
  visao.setUint32(40, total * 2, true);

  const dadosCanais = [];
  for (let canal = 0; canal < canais; canal++) dadosCanais.push(buffer.getChannelData(canal));

  let posicao = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let canal = 0; canal < canais; canal++) {
      let valor = dadosCanais[canal][i];
      if (valor > 1) valor = 1;
      if (valor < -1) valor = -1;
      visao.setInt16(posicao, valor * 32767, true);
      posicao += 2;
    }
  }

  return new Blob([arquivo], { type: 'audio/wav' });
}

export function baixarUltimoWav(nome = 'axygin-voz.wav') {
  if (!ultimoBufferLocal) return false;
  const link = document.createElement('a');
  link.href = URL.createObjectURL(bufferParaWav(ultimoBufferLocal));
  link.download = nome;
  link.click();
  return true;
}

export function temAudioLocal() {
  return Boolean(ultimoBufferLocal);
}
