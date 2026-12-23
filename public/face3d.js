export function init3DCodeFace(canvas, hudEl) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;

  function resize() {
    const r = canvas.getBoundingClientRect();
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    W = canvas.width = Math.max(320, Math.floor(r.width * DPR));
    H = canvas.height = Math.max(200, Math.floor(r.height * DPR));
  }
  resize();
  window.addEventListener('resize', resize);

  const GLYPHS = ['0', '1', '01', '10', '{', '}', '=>', '::', '//', 'fn', 'λ', '#', '128', 'AI'];
  const vertices = [];

  function addVert(x, y, z, region, opts = {}) {
    vertices.push({
      x, y, z, baseX: x, baseY: y, baseZ: z, region,
      glyph: opts.glyph || GLYPHS[Math.floor(Math.random() * GLYPHS.length)],
      size: opts.size || (0.75 + Math.random() * 0.55),
      bright: opts.bright ?? (0.35 + Math.random() * 0.55),
      phase: Math.random() * Math.PI * 2,
      isEye: region === 'eyeL' || region === 'eyeR',
      isMouth: region === 'mouthTop' || region === 'mouthBot',
      isJaw: region === 'jaw',
      isBrow: region === 'browL' || region === 'browR',
    });
  }

  const rows = 42, cols = 38;
  for (let i = 0; i < rows; i++) {
    const v = (i / (rows - 1)) * Math.PI;
    for (let j = 0; j < cols; j++) {
      const u = (j / (cols - 1)) * Math.PI * 2 - Math.PI;
      let sx = Math.sin(v) * Math.sin(u);
      let sy = Math.cos(v);
      let sz = Math.sin(v) * Math.cos(u);
      const front = Math.cos(u);
      const jawTaper = sy < -0.1 ? (1 + sy * 0.35) : 1;
      let x = sx * 0.78 * jawTaper;
      let y = sy * 1.02;
      let z = sz * 0.86;
      if (front < 0) z *= 0.72;

      if (front > 0.15) {
        const dEyeL = Math.hypot((x + 0.25) * 3.4, (y - 0.14) * 5.2);
        const dEyeR = Math.hypot((x - 0.25) * 3.4, (y - 0.14) * 5.2);
        z -= (Math.exp(-dEyeL * dEyeL) + Math.exp(-dEyeR * dEyeR)) * 0.16 * front;

        const browL = Math.exp(-Math.pow((x + 0.24) * 4.5, 2) - Math.pow((y - 0.27) * 18, 2));
        const browR = Math.exp(-Math.pow((x - 0.24) * 4.5, 2) - Math.pow((y - 0.27) * 18, 2));
        z += (browL + browR) * 0.09 * front;

        const nose = Math.exp(-Math.pow(x * 7.5, 2)) * Math.exp(-Math.pow((y - 0.04) * 4.8, 2));
        const tip = Math.exp(-Math.pow(x * 8.5, 2)) * Math.exp(-Math.pow((y + 0.11) * 12, 2));
        z += (nose * 0.16 + tip * 0.26) * front;

        const cheekL = Math.exp(-Math.pow((x + 0.35) * 4.2, 2) - Math.pow((y + 0.06) * 6.5, 2));
        const cheekR = Math.exp(-Math.pow((x - 0.35) * 4.2, 2) - Math.pow((y + 0.06) * 6.5, 2));
        z += (cheekL + cheekR) * 0.085 * front;

        const mouthCav = Math.exp(-Math.pow(x * 5.2, 2) - Math.pow((y + 0.37) * 15, 2));
        z -= mouthCav * 0.07 * front;
      }

      let region = 'cranium';
      if (y < -0.58) region = 'neck';
      else if (front > 0.35) {
        if (Math.hypot(x + 0.25, y - 0.14) < 0.105) region = 'eyeL';
        else if (Math.hypot(x - 0.25, y - 0.14) < 0.105) region = 'eyeR';
        else if (Math.abs(x + 0.24) < 0.14 && Math.abs(y - 0.27) < 0.045) region = 'browL';
        else if (Math.abs(x - 0.24) < 0.14 && Math.abs(y - 0.27) < 0.045) region = 'browR';
        else if (Math.abs(x) < 0.2 && y > -0.41 && y < -0.34) region = 'mouthTop';
        else if (Math.abs(x) < 0.2 && y <= -0.41 && y > -0.49) region = 'mouthBot';
        else if (y <= -0.49 && y > -0.64) region = 'jaw';
        else region = 'face';
      }

      if (front < -0.55 && Math.random() < 0.55) continue;
      addVert(x, y, z, region, {
        glyph: region.startsWith('eye') ? (Math.random() > 0.5 ? '1' : '0') : undefined,
        bright: region.startsWith('eye') ? 0.95 : region.startsWith('mouth') ? 0.72 : undefined,
      });
    }
  }

  let yaw = 0, pitch = 0, targetYaw = 0, targetPitch = 0;
  let mouthOpen = 0, browLift = 0, blinkTimer = 0, blinkState = 0, thinking = 0;
  let dragging = false, lastX = 0, lastY = 0;

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true; lastX = e.clientX; lastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    targetYaw += (e.clientX - lastX) / 120;
    targetPitch = Math.max(-0.45, Math.min(0.45, targetPitch + (e.clientY - lastY) / 120));
    lastX = e.clientX; lastY = e.clientY;
  });
  window.addEventListener('pointerup', () => { dragging = false; });

  let t0 = performance.now();
  function render(now) {
    const dt = Math.min(0.05, (now - t0) / 1000);
    t0 = now;
    const time = now * 0.001;
    const voice = window.__AXYGIN_VOICE_STATE__ || { speaking: false, level: 0, mid: 0, spectrum: new Uint8Array(32) };
    const speaking = Boolean(voice.speaking && voice.level > 0.02);
    const level = Math.max(0, Math.min(1, voice.level || 0));

    const targetMouth = speaking ? Math.min(1, level * 1.15 + (voice.mid || 0) * 0.25 + Math.abs(Math.sin(time * 22)) * 0.1) : 0;
    mouthOpen += (targetMouth - mouthOpen) * Math.min(1, dt * 16);

    const targetBrow = speaking ? (0.25 + level * 0.55) : thinking * 0.3;
    browLift += (targetBrow - browLift) * Math.min(1, dt * 8);

    blinkTimer -= dt;
    if (blinkTimer <= 0) { blinkState = 1; blinkTimer = 2.6 + Math.random() * 2.8; }
    blinkState = Math.max(0, blinkState - dt * 5.5);

    if (!dragging) {
      targetYaw = Math.sin(time * 0.55) * 0.14 + (speaking ? Math.sin(time * 2.1) * 0.04 : 0);
      targetPitch = Math.sin(time * 0.42) * 0.06 + (speaking ? Math.sin(time * 3.4) * 0.035 : 0);
    }
    yaw += (targetYaw - yaw) * Math.min(1, dt * 5);
    pitch += (targetPitch - pitch) * Math.min(1, dt * 5);

    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
    const cx = W * 0.57;
    const cy = H * 0.50 + (speaking ? mouthOpen * 0.045 * H : 0);
    const scale = Math.min(W, H) * 0.36;
    const camDist = 3.4, fov = 2.9;
    const projected = [];

    for (const v of vertices) {
      let x = v.baseX, y = v.baseY, z = v.baseZ + Math.sin(time * 1.5 + v.phase * 0.4) * 0.015;
      if (v.region === 'mouthBot') { y -= mouthOpen * 0.17; z += mouthOpen * 0.03; }
      else if (v.region === 'mouthTop') { y += mouthOpen * 0.035; }
      else if (v.isJaw) { y -= mouthOpen * 0.085; }
      else if (v.isBrow) { y += browLift * 0.055; }
      else if (v.isEye) { y = 0.14 + (y - 0.14) * (1 - blinkState * 0.75); }

      let x1 = x * cosY - z * sinY;
      let z1 = x * sinY + z * cosY;
      let y1 = y * cosP - z1 * sinP;
      let z2 = y * sinP + z1 * cosP;
      const depth = camDist + z2;
      if (depth <= 0.2) continue;
      const persp = fov / depth;
      projected.push({
        sx: cx + x1 * scale * persp,
        sy: cy + y1 * scale * persp,
        z: z2, persp, glyph: v.glyph, size: v.size, bright: v.bright, phase: v.phase,
        isEye: v.isEye, isMouth: v.isMouth,
      });
    }

    projected.sort((a, b) => a.z - b.z);
    ctx.clearRect(0, 0, W, H);

    ctx.font = `${Math.max(8, 8.5 * DPR)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    ['0x3F21 10110010 01101001', 'const thought = neural.project("face")', 'export default async function() {}']
      .forEach((line, i) => ctx.fillText(line, 12 * DPR, (24 + i * 12) * DPR));

    for (const p of projected) {
      const depthNorm = Math.max(0, Math.min(1, (p.z + 1.1) / 2.2));
      const sizePx = Math.max(6.5 * DPR, (7.2 + p.persp * 4.2 + p.size * 2.6) * DPR);
      let alpha = (0.2 + depthNorm * 0.75) * p.bright;
      let color = `rgba(235,238,245,${alpha})`;
      if (p.isEye) {
        alpha = Math.min(1, (0.65 + depthNorm * 0.35) * (1 - blinkState * 0.85));
        color = `rgba(255,255,255,${alpha})`;
      } else if (p.isMouth) {
        alpha = Math.min(1, (0.45 + mouthOpen * 0.55) * (0.65 + depthNorm * 0.35));
        color = `rgba(251,191,36,${alpha * 0.95})`;
      } else if (speaking) {
        alpha = Math.min(1, alpha + level * 0.28 * (0.5 + 0.5 * Math.sin(time * 12 + p.phase)));
      }
      ctx.font = `${Math.round(sizePx)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = color;
      let g = p.glyph;
      if ((speaking || thinking > 0.4) && Math.random() < 0.18 + level * 0.25) g = Math.random() > 0.5 ? '1' : '0';
      ctx.fillText(g, p.sx, p.sy);
    }

    const bars = 36, baseX = W * 0.62, baseY = H * 0.87, barW = (W * 0.28) / bars;
    for (let i = 0; i < bars; i++) {
      const spec = voice.spectrum?.[i] ? voice.spectrum[i] / 255 : 0;
      const idle = 0.08 + 0.06 * Math.abs(Math.sin(time * 2.2 + i * 0.35));
      const h = (speaking ? Math.max(0.08, spec) : idle) * 28 * DPR;
      ctx.fillStyle = speaking ? `rgba(251,191,36,${0.55 + spec * 0.45})` : 'rgba(255,255,255,0.2)';
      ctx.fillRect(baseX + i * barW, baseY - h, Math.max(1.5 * DPR, barW - 1.5 * DPR), h);
    }

    if (hudEl) {
      hudEl.textContent = speaking
        ? `3D CODE-FACE // VOICE SYNC ${Math.round(level * 100)}%`
        : thinking ? '3D CODE-FACE // THINKING' : '3D CODE-FACE // IDLE';
    }

    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);

  return { setThinking(v) { thinking = v ? 1 : 0; } };
}
