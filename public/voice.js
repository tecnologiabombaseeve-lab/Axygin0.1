let ctx = null;
window.__AXYGIN_VOICE_STATE__ = {
  speaking: false,
  level: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  spectrum: new Uint8Array(32),
};

function getCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC({ latencyHint: 'interactive' });
  }
  return ctx;
}

function criarIR(c, dur = 1.8) {
  const rate = c.sampleRate;
  const len = Math.floor(rate * dur);
  const buf = c.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.5);
    }
  }
  return buf;
}

export function iniciarSincroniaFalaSimulada(duracaoMs = 4200) {
  const st = window.__AXYGIN_VOICE_STATE__;
  const t0 = performance.now();
  st.speaking = true;
  function step(now) {
    const el = now - t0;
    if (el >= duracaoMs) {
      st.speaking = false;
      st.level *= 0.9;
      return;
    }
    const norm = 1 - el / duracaoMs;
    const syl = (Math.sin(el * 0.02) * 0.5 + 0.5) * (Math.sin(el * 0.045) * 0.35 + 0.65);
    const env = Math.max(0, norm * syl);
    st.speaking = true;
    st.level = env * 0.85;
    st.bass = env * 0.8;
    st.mid = env * 0.65;
    st.treble = env * 0.5;
    requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

let activeCleanup = null;

export async function tocarVozVeniceCORE(audioUrl) {
  if (activeCleanup) { try { activeCleanup(); } catch {} activeCleanup = null; }

  const c = getCtx();
  if (c.state === 'suspended') { try { await c.resume(); } catch {} }

  let audioBuf;
  try {
    const res = await fetch(audioUrl);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const ab = await res.arrayBuffer();
    audioBuf = await c.decodeAudioData(ab);
  } catch (err) {
    console.error('[voice]', err);
    iniciarSincroniaFalaSimulada(2400);
    return;
  }

  const src = c.createBufferSource();
  src.buffer = audioBuf;
  src.playbackRate.value = 0.9;

  const shelf = c.createBiquadFilter();
  shelf.type = 'lowshelf';
  shelf.frequency.value = 130;
  shelf.gain.value = 9;

  const seco = c.createGain();
  seco.gain.value = 0.75;

  const delay = c.createDelay(0.1);
  delay.delayTime.value = 0.014;
  const eco = c.createGain();
  eco.gain.value = 0.18;

  const conv = c.createConvolver();
  conv.buffer = criarIR(c, 1.8);
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2400;
  const umido = c.createGain();
  umido.gain.value = 0.25;

  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 10;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;

  const soma = c.createGain();
  soma.gain.value = 1;

  const analyser = c.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.72;

  src.connect(shelf).connect(seco).connect(soma);
  shelf.connect(delay).connect(eco).connect(soma);
  shelf.connect(conv).connect(lp).connect(umido).connect(soma);
  soma.connect(comp).connect(analyser);
  analyser.connect(c.destination);

  const freq = new Uint8Array(analyser.frequencyBinCount);
  let raf = 0;
  let alive = true;

  function tick() {
    if (!alive) return;
    analyser.getByteFrequencyData(freq);
    const n = freq.length;
    let sum = 0, b = 0, m = 0, t = 0;
    const bEnd = Math.floor(n * 0.14), mEnd = Math.floor(n * 0.52);
    for (let i = 0; i < n; i++) {
      const v = freq[i] / 255;
      sum += v * v;
      if (i < bEnd) b += v;
      else if (i < mEnd) m += v;
      else t += v;
    }
    const rms = Math.sqrt(sum / n);
    const st = window.__AXYGIN_VOICE_STATE__;
    st.speaking = true;
    st.level = Math.min(1, rms * 1.5 + (m / (mEnd - bEnd)) * 0.45);
    st.bass = Math.min(1, b / Math.max(1, bEnd));
    st.mid = Math.min(1, m / Math.max(1, mEnd - bEnd));
    st.treble = Math.min(1, t / Math.max(1, n - mEnd));
    const spec = new Uint8Array(32);
    for (let i = 0; i < 32; i++) spec[i] = freq[Math.floor((i / 32) * n)] || 0;
    st.spectrum = spec;
    raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);

  const nodes = [src, shelf, seco, delay, eco, conv, lp, umido, comp, soma, analyser];
  const cleanup = () => {
    if (!alive) return;
    alive = false;
    cancelAnimationFrame(raf);
    try { src.stop(); } catch {}
    for (const nd of nodes) { try { nd.disconnect(); } catch {} }
    const st = window.__AXYGIN_VOICE_STATE__;
    st.speaking = false; st.level = 0;
    activeCleanup = null;
  };

  activeCleanup = cleanup;
  src.onended = () => setTimeout(cleanup, 1200);
  src.start();
}
