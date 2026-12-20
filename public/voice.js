let _axyginCtx = null;
let _axyginReverbCache = { ctx: null, duracao: 0, decaimento: 0, buffer: null };
let _axyginCurvaCache = new Map();
let _axyginVoice = null;

// Estado global lido pelo rosto 3D em tempo real
window.__AXYGIN_VOICE_STATE__ = {
  speaking: false,
  level: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  spectrum: new Uint8Array(32),
};

function getAxyginAudioCtx() {
  if (!_axyginCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    _axyginCtx = new AC({ latencyHint: 'interactive' });
  }
  return _axyginCtx;
}

function criarCurvaSuave(intensidade = 18) {
  const key = Number(intensidade);
  if (_axyginCurvaCache.has(key)) return _axyginCurvaCache.get(key);
  const amostras = 4096;
  const curva = new Float32Array(amostras);
  const drive = 1 + Math.max(0, key) / 10;
  for (let i = 0; i < amostras; i++) {
    const x = (i * 2) / (amostras - 1) - 1;
    curva[i] = Math.tanh(x * drive);
  }
  _axyginCurvaCache.set(key, curva);
  return curva;
}

function criarImpulsoReverb(ctx, duracao = 1.8, decaimento = 2.5) {
  const c = _axyginReverbCache;
  if (c.ctx === ctx && c.duracao === duracao && c.decaimento === decaimento && c.buffer) {
    return c.buffer;
  }
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * duracao));
  const impulse = ctx.createBuffer(2, length, rate);
  for (let canal = 0; canal < 2; canal++) {
    const dados = impulse.getChannelData(canal);
    for (let i = 0; i < length; i++) {
      const t = i / length;
      dados[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decaimento);
    }
  }
  _axyginReverbCache = { ctx, duracao, decaimento, buffer: impulse };
  return impulse;
}

function decodeAudioCompat(ctx, arrayBuffer) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const ok = (buf) => { if (!settled) { settled = true; resolve(buf); } };
    const fail = (err) => { if (!settled) { settled = true; reject(err); } };
    try {
      const maybePromise = ctx.decodeAudioData(arrayBuffer, ok, fail);
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(ok, fail);
      }
    } catch (err) {
      fail(err);
    }
  });
}

async function carregarAudioBuffer(ctx, audioInput) {
  if (audioInput instanceof AudioBuffer) return audioInput;
  if (audioInput instanceof ArrayBuffer) {
    return await decodeAudioCompat(ctx, audioInput.slice(0));
  }
  if (audioInput instanceof Blob) {
    const ab = await audioInput.arrayBuffer();
    return await decodeAudioCompat(ctx, ab);
  }
  if (typeof audioInput === 'string') {
    const res = await fetch(audioInput);
    if (!res.ok) throw new Error(`AUDIO: falha ao buscar (${res.status})`);
    const ab = await res.arrayBuffer();
    return await decodeAudioCompat(ctx, ab);
  }
  throw new Error('AUDIO: entrada inválida');
}

// Simula fala procedural quando não há TTS externo, para o rosto continuar reagindo
export function iniciarSincroniaFalaSimulada(duracaoMs = 4200) {
  const st = window.__AXYGIN_VOICE_STATE__;
  const t0 = performance.now();
  st.speaking = true;

  function step(now) {
    const elapsed = now - t0;
    if (elapsed >= duracaoMs) {
      st.speaking = false;
      st.level *= 0.9;
      return;
    }
    const norm = 1 - elapsed / duracaoMs;
    const syllable = (Math.sin(elapsed * 0.021) * 0.5 + 0.5) * (Math.sin(elapsed * 0.047) * 0.35 + 0.65);
    const env = Math.max(0, norm * syllable);
    st.speaking = true;
    st.level = env * 0.85;
    st.bass = env * 0.8;
    st.mid = env * 0.65;
    st.treble = env * 0.5;
    requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

export async function tocarVozAxygin(audioInput, opts = {}) {
  const {
    interrupt = true,
    volume = 0.92,
    intensidade = 18,
    onEnded = null,
    onLevel = null,
  } = opts;

  if (interrupt && _axyginVoice?.cleanup) {
    try { _axyginVoice.cleanup(); } catch {}
    _axyginVoice = null;
  }

  const ctx = getAxyginAudioCtx();
  if (ctx.state === 'suspended') {
    try { await ctx.resume(); } catch {}
  }

  let audioBuffer;
  try {
    audioBuffer = await carregarAudioBuffer(ctx, audioInput);
  } catch (err) {
    console.error('Axygin voice load error:', err);
    // Fallback: se falhar o carregamento real, ainda anima a boca sincronizada
    iniciarSincroniaFalaSimulada(Math.min(4500, Math.max(1800, String(audioInput || '').length * 12)));
    if (typeof onEnded === 'function') onEnded(false, err);
    throw err;
  }

  const source = ctx.createBufferSource();
  source.buffer = audioBuffer;

  const bassBoost = ctx.createBiquadFilter();
  bassBoost.type = 'lowshelf';
  bassBoost.frequency.value = 140;
  bassBoost.gain.value = 8;

  const antiRuido = ctx.createBiquadFilter();
  antiRuido.type = 'lowpass';
  antiRuido.frequency.value = 3600;

  const distorcao = ctx.createWaveShaper();
  distorcao.curve = criarCurvaSuave(intensidade);
  distorcao.oversample = '4x';

  const delay = ctx.createDelay(0.5);
  delay.delayTime.value = 0.22;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.22;
  const volumeEco = ctx.createGain();
  volumeEco.gain.value = 0.25;

  const reverb = ctx.createConvolver();
  reverb.normalize = true;
  reverb.buffer = criarImpulsoReverb(ctx, 1.8, 2.5);
  const volumeReverb = ctx.createGain();
  volumeReverb.gain.value = 0.30;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 6;
  limiter.ratio.value = 6;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;

  const master = ctx.createGain();
  master.gain.value = Math.max(0, Math.min(1, volume));

  // Analyser para sincronia labial / expressões
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.72;

  source.connect(bassBoost);
  bassBoost.connect(antiRuido);
  antiRuido.connect(distorcao);
  distorcao.connect(limiter);

  distorcao.connect(delay);
  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(volumeEco);
  volumeEco.connect(limiter);

  distorcao.connect(reverb);
  reverb.connect(volumeReverb);
  volumeReverb.connect(limiter);

  limiter.connect(master);
  master.connect(analyser);
  analyser.connect(ctx.destination);

  const freqData = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let active = true;

  function sampleAudio() {
    if (!active) return;
    analyser.getByteFrequencyData(freqData);

    let sum = 0;
    let bassSum = 0;
    let midSum = 0;
    let trebleSum = 0;

    const n = freqData.length;
    const bassEnd = Math.floor(n * 0.14);
    const midEnd = Math.floor(n * 0.52);

    for (let i = 0; i < n; i++) {
      const v = freqData[i] / 255;
      sum += v * v;
      if (i < bassEnd) bassSum += v;
      else if (i < midEnd) midSum += v;
      else trebleSum += v;
    }

    const rms = Math.sqrt(sum / n);
    const bass = Math.min(1, bassSum / Math.max(1, bassEnd));
    const mid = Math.min(1, midSum / Math.max(1, midEnd - bassEnd));
    const treble = Math.min(1, trebleSum / Math.max(1, n - midEnd));

    // Modulação silábica combinando graves/médios/agudos
    const syllablePulse = Math.min(
      1,
      rms * 1.45 + mid * 0.55 + bass * 0.45 + Math.abs(Math.sin(performance.now() * 0.018)) * 0.14
    );

    const st = window.__AXYGIN_VOICE_STATE__;
    st.speaking = true;
    st.level = syllablePulse;
    st.bass = bass;
    st.mid = mid;
    st.treble = treble;

    const spectrum = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      const idx = Math.floor((i / 32) * n);
      spectrum[i] = freqData[idx] || 0;
    }
    st.spectrum = spectrum;

    if (typeof onLevel === 'function') {
      onLevel(st);
    }

    rafId = requestAnimationFrame(sampleAudio);
  }

  rafId = requestAnimationFrame(sampleAudio);

  const nodes = [
    source, bassBoost, antiRuido, distorcao, delay, feedback,
    volumeEco, reverb, volumeReverb, limiter, master, analyser,
  ];

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    active = false;
    cancelAnimationFrame(rafId);
    try { source.stop(); } catch {}
    for (const nd of nodes) {
      try { nd.disconnect(); } catch {}
    }
    const st = window.__AXYGIN_VOICE_STATE__;
    st.speaking = false;
    st.level = 0;
    st.bass = 0;
    st.mid = 0;
    st.treble = 0;
    if (_axyginVoice && _axyginVoice.source === source) _axyginVoice = null;
  };

  let cleanupTimer = null;
  source.onended = () => {
    cleanupTimer = setTimeout(() => {
      cleanup();
      if (typeof onEnded === 'function') onEnded(true);
    }, 1800);
  };

  _axyginVoice = {
    source,
    cleanup: () => {
      if (cleanupTimer) { clearTimeout(cleanupTimer); cleanupTimer = null; }
      cleanup();
    },
  };

  source.start();
  return { source, stop: _axyginVoice.cleanup };
}
