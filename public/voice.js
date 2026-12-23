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

let simRaf = 0;
export function iniciarSincroniaFalaSimulada(duracaoMs = 4200) {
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
    const syl =
      (Math.sin(el * 0.02) * 0.5 + 0.5) *
      (Math.sin(el * 0.045) * 0.35 + 0.65);
    const env = Math.max(0, norm * syl);
    st.speaking = true;
    st.level = env * 0.85;
    st.bass = env * 0.8;
    st.mid = env * 0.65;
    st.treble = env * 0.5;
    const spec = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      spec[i] = Math.floor(env * 180 * (0.5 + 0.5 * Math.sin(el * 0.03 + i * 0.4)));
    }
    st.spectrum = spec;
    simRaf = requestAnimationFrame(step);
  }
  simRaf = requestAnimationFrame(step);
}

let activeCleanup = null;

export async function tocarVozVeniceCORE(audioInput, opts = {}) {
  const { volume = 0.95 } = opts;
  if (activeCleanup) {
    try { activeCleanup(); } catch {}
    activeCleanup = null;
  }

  const c = getCtx();
  if (c.state === 'suspended') {
    try { await c.resume(); } catch {}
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
          const maybe = c.decodeAudioData(ab, ok, fail);
          if (maybe?.then) maybe.then(ok, fail);
        } catch (e) { fail(e); }
      });
    }
  } catch (err) {
    console.error('[voice] falha ao decodificar:', err);
    iniciarSincroniaFalaSimulada(2400);
    return { ok: false, error: err };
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
  conv.normalize = true;
  conv.buffer = criarIR(c, 1.8);

  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2400;

  const umido = c.createGain();
  umido.gain.value = 0.25;

  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 8;
  comp.ratio.value = 10;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;

  const soma = c.createGain();
  soma.gain.value = Math.max(0.1, Math.min(1, volume));

  const analyser = c.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.72;

  // Grafo exato do BLOCO 9 VENICE-CORE v5.0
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
  comp.connect(analyser);
  analyser.connect(c.destination);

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

    const syllable =
      rms * 1.45 +
      midAvg * 0.55 +
      bassAvg * 0.35 +
      Math.abs(Math.sin(performance.now() * 0.018)) * 0.08;

    const st = window.__AXYGIN_VOICE_STATE__;
    st.speaking = true;
    st.level = Math.min(1, syllable);
    st.bass = Math.min(1, bassAvg);
    st.mid = Math.min(1, midAvg);
    st.treble = Math.min(1, trebleAvg);

    const spec = new Uint8Array(32);
    for (let i = 0; i < 32; i++) {
      spec[i] = freq[Math.floor((i / 32) * n)] || 0;
    }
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
    for (const nd of nodes) {
      try { nd.disconnect(); } catch {}
    }
    const st = window.__AXYGIN_VOICE_STATE__;
    st.speaking = false;
    st.level = 0;
    st.bass = 0;
    st.mid = 0;
    st.treble = 0;
    if (activeCleanup === cleanup) activeCleanup = null;
  };

  activeCleanup = cleanup;
  src.onended = () => setTimeout(cleanup, 1200);
  src.start();

  return { ok: true, stop: cleanup };
}
