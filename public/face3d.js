// Busto humanoide 3D em partículas/glifos de código.
// Perfil anatômico real (testa, arco superciliar, órbita, nariz, filtro, lábios, queixo, mandíbula, pescoço).
// Vista 3/4 voltada para a direita, com dissolução em código à esquerda e waveform de áudio à direita.

export function init3DCodeFace(canvas, hudEl) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1;

  function resize() {
    const r = canvas.getBoundingClientRect();
    DPR = Math.min(window.devicePixelRatio || 1, 1.5);
    W = canvas.width = Math.max(320, Math.floor(r.width * DPR));
    H = canvas.height = Math.max(220, Math.floor(r.height * DPR));
  }
  resize();
  window.addEventListener('resize', resize);

  // Interpolação suave por chaves ordenadas em Y (descendente ou ascendente)
  function sampleCurve(keys, y) {
    if (y >= keys[0][0]) return keys[0][1];
    const last = keys[keys.length - 1];
    if (y <= last[0]) return last[1];
    for (let i = 0; i < keys.length - 1; i++) {
      const [y0, v0] = keys[i];
      const [y1, v1] = keys[i + 1];
      if (y <= y0 && y >= y1) {
        const t = (y - y1) / (y0 - y1);
        const s = t * t * (3 - 2 * t); // smoothstep
        return v1 + (v0 - v1) * s;
      }
    }
    return last[1];
  }

  // Perfil sagital frontal (Z para frente) — anatomia real em perfil
  const Z_FRONT_KEYS = [
    [ 1.05, -0.12], // topo do crânio
    [ 0.96,  0.10],
    [ 0.84,  0.30], // testa alta
    [ 0.68,  0.44], // testa
    [ 0.50,  0.49], // testa inferior
    [ 0.36,  0.54], // glabela / arco superciliar
    [ 0.26,  0.42], // násio (depressão entre sobrancelha e nariz)
    [ 0.14,  0.49], // dorso nasal
    [ 0.00,  0.60], // meio do nariz
    [-0.12,  0.70], // ponta do nariz (projeção máxima)
    [-0.19,  0.47], // base do nariz / filtro
    [-0.25,  0.53], // lábio superior
    [-0.31,  0.45], // linha da boca (recesso)
    [-0.36,  0.50], // lábio inferior
    [-0.44,  0.39], // sulco mentolabial
    [-0.54,  0.49], // queixo (protuberância mentual)
    [-0.62,  0.31], // submento
    [-0.70,  0.16], // pescoço frontal
    [-0.95,  0.12],
  ];

  // Perfil posterior do crânio/pescoço
  const Z_BACK_KEYS = [
    [ 1.05, -0.34],
    [ 0.88, -0.52],
    [ 0.60, -0.58],
    [ 0.28, -0.55],
    [-0.02, -0.48],
    [-0.32, -0.42],
    [-0.58, -0.34],
    [-0.95, -0.30],
  ];

  // Largura lateral (X) por altura
  const WIDTH_KEYS = [
    [ 1.05, 0.05],
    [ 0.96, 0.22],
    [ 0.80, 0.35],
    [ 0.58, 0.41],
    [ 0.32, 0.43],
    [ 0.08, 0.44], // zigomático / maçãs
    [-0.16, 0.40],
    [-0.38, 0.35], // ângulo da mandíbula
    [-0.54, 0.21], // queixo estreito
    [-0.66, 0.14],
    [-0.78, 0.19], // pescoço
    [-0.95, 0.27],
  ];

  function surfacePoint(y, phi) {
    const w = sampleCurve(WIDTH_KEYS, y);
    const zF = sampleCurve(Z_FRONT_KEYS, y);
    const zB = sampleCurve(Z_BACK_KEYS, y);
    const zMid = (zF + zB) * 0.5;
    const zRad = Math.max(0.02, (zF - zB) * 0.5);

    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);

    let x = w * sinP;
    let z = zMid + zRad * cosP;
    const front = Math.max(0, cosP);

    // Modula Z para escultura facial real na frente
    if (front > 0.05) {
      const ax = Math.abs(x);

      // Perfil central (nariz, lábios, queixo) estreito em X
      const noseZone = Math.exp(-Math.pow((y - 0.02) / 0.22, 2));
      const centerMask = Math.exp(-Math.pow(x / (0.075 + noseZone * 0.025), 2));
      z = z * (1 - centerMask * 0.35) + (zF + zRad * 0.35) * centerMask * 0.35;

      // Arcada superciliar (sobrancelhas)
      const brow = Math.exp(-Math.pow((y - 0.33) / 0.045, 2)) *
                   Math.exp(-Math.pow((ax - 0.16) / 0.14, 2));
      z += brow * 0.055 * front;

      // Órbitas oculares (depressão funda)
      const eyeSocket = Math.exp(-Math.pow((y - 0.16) / 0.062, 2)) *
                        Math.exp(-Math.pow((ax - 0.185) / 0.082, 2));
      z -= eyeSocket * 0.115 * front;

      // Maçãs do rosto / zigomático
      const cheek = Math.exp(-Math.pow((y - 0.00) / 0.075, 2)) *
                    Math.exp(-Math.pow((ax - 0.29) / 0.095, 2));
      z += cheek * 0.05 * front;

      // Asas do nariz (narinas)
      const ala = Math.exp(-Math.pow((y + 0.15) / 0.045, 2)) *
                  Math.exp(-Math.pow((ax - 0.095) / 0.038, 2));
      z += ala * 0.06 * front;

      // Mandíbula (linha da mandíbula)
      const jawY = -0.54 + (0.28 * Math.min(1, ax / 0.35));
      const jawRidge = Math.exp(-Math.pow((y - jawY) / 0.045, 2)) *
                       Math.exp(-Math.pow((ax - 0.24) / 0.12, 2));
      z += jawRidge * 0.035 * front;
      x += Math.sign(sinP) * jawRidge * 0.025 * front;

      // Têmpora leve depressão atrás da órbita
      const temple = Math.exp(-Math.pow((y - 0.32) / 0.10, 2)) *
                     Math.exp(-Math.pow((ax - 0.35) / 0.08, 2));
      z -= temple * 0.035 * front;
    }

    return { x, y, z };
  }

  function computeNormal(y, phi) {
    const epsY = 0.012;
    const epsP = 0.025;
    const p0 = surfacePoint(y, phi);
    const py = surfacePoint(y + epsY, phi);
    const pp = surfacePoint(y, phi + epsP);

    const dxY = py.x - p0.x, dyY = py.y - p0.y, dzY = py.z - p0.z;
    const dxP = pp.x - p0.x, dyP = pp.y - p0.y, dzP = pp.z - p0.z;

    // Produto vetorial cruzado (dP/dphi x dP/dy) orientado para fora
    let nx = dyP * dzY - dzP * dyY;
    let ny = dzP * dxY - dxP * dzY;
    let nz = dxP * dyY - dyP * dxY;

    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    // Garante orientação para fora a partir do centro do crânio (0, 0.12, -0.04)
    const ox = p0.x, oy = p0.y - 0.12, oz = p0.z + 0.04;
    if (nx * ox + ny * oy + nz * oz < 0) {
      nx = -nx; ny = -ny; nz = -nz;
    }
    return { nx, ny, nz };
  }

  const CODE_GLYPHS = ['0', '1', '01', '10', '{', '}', '=>', '::', 'fn', 'λ', '0x', '11'];
  const particles = [];
  const dissolveParticles = [];

  // 1. Amostragem do busto 3D com densidade anatômica
  const rows = 72;
  const cols = 64;

  for (let i = 0; i < rows; i++) {
    const y = 1.04 - (i / (rows - 1)) * 1.98; // 1.04 (topo) até -0.94 (base do pescoço)
    for (let j = 0; j < cols; j++) {
      const phi = (j / (cols - 1)) * Math.PI * 2 - Math.PI; // -PI..PI, 0 = frente
      const cosP = Math.cos(phi);

      // Culling da nuca traseira para não parecer ovo/elipsoide
      if (cosP < -0.42 && Math.random() < 0.88) continue;

      // Na frente, foco no rosto (evita densidade inútil nas laterais da nuca)
      const frontPriority = cosP > -0.1 ? 1 : 0.35;
      if (Math.random() > frontPriority) continue;

      const p = surfacePoint(y, phi);
      const n = computeNormal(y, phi);

      // Região anatômica
      const ax = Math.abs(p.x);
      let region = 'cranium';
      if (p.y < -0.66) region = 'neck';
      else if (cosP > 0.25) {
        if (Math.hypot((ax - 0.185) / 0.085, (p.y - 0.16) / 0.06) < 1) region = 'socket';
        else if (p.y > -0.19 && p.y < -0.10 && ax < 0.085) region = 'noseBase';
        else if (ax < 0.165 && p.y > -0.29 && p.y <= -0.24) region = 'mouthTop';
        else if (ax < 0.165 && p.y > -0.40 && p.y <= -0.29) region = 'mouthBot';
        else if (ax < 0.22 && p.y > -0.60 && p.y <= -0.40) region = 'chin';
        else if (p.y >= 0.28 && p.y <= 0.38 && ax < 0.28) region = 'brow';
        else if (p.y > -0.29 && p.y <= -0.19 && ax < 0.09) region = 'nose';
        else if (ax > 0.22 && p.y > -0.50 && p.y < -0.18) region = 'jaw';
        else region = 'face';
      }

      // Dissolução em código no lado esquerdo/traseiro da cabeça
      const dissolveFactor = Math.max(0, Math.min(1, (-p.x - 0.14) / 0.34 + (-p.z - 0.1) * 0.5));
      if (dissolveFactor > 0.25 && Math.random() < dissolveFactor * 0.82) {
        if (dissolveParticles.length < 420) {
          dissolveParticles.push({
            x: p.x - Math.random() * 0.55 * dissolveFactor,
            y: p.y + (Math.random() - 0.5) * 0.15,
            z: p.z - Math.random() * 0.25,
            vx: -(0.02 + Math.random() * 0.04),
            vy: (Math.random() - 0.5) * 0.015,
            glyph: CODE_GLYPHS[Math.floor(Math.random() * CODE_GLYPHS.length)],
            size: 0.6 + Math.random() * 0.5,
            alpha: 0.15 + Math.random() * 0.45,
            phase: Math.random() * Math.PI * 2,
          });
        }
        continue;
      }

      particles.push({
        ...p,
        nx: n.nx, ny: n.ny, nz: n.nz,
        region,
        glyph: CODE_GLYPHS[Math.floor(Math.random() * CODE_GLYPHS.length)],
        size: region === 'socket' ? 0.7 : region === 'mouthTop' || region === 'mouthBot' ? 0.82 : 0.65 + Math.random() * 0.45,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  // 2. Globo ocular denso em binário (dentro da órbita) — dá o olhar humano
  function addEye(centerX, centerY, centerZ) {
    const r = 0.068;
    const nPts = 130;
    for (let k = 0; k < nPts; k++) {
      const theta = Math.acos(1 - 2 * (k + 0.5) / nPts);
      const phi = Math.PI * (1 + Math.sqrt(5)) * k;
      const sx = Math.sin(theta) * Math.cos(phi);
      const sy = Math.cos(theta);
      const sz = Math.sin(theta) * Math.sin(phi);

      if (sz < 0.05) continue; // só hemisfério frontal do olho
      particles.push({
        x: centerX + sx * r,
        y: centerY + sy * r,
        z: centerZ + sz * r,
        nx: sx, ny: sy, nz: sz,
        region: 'eyeball',
        glyph: Math.random() > 0.45 ? '1' : '0',
        size: 0.72,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }
  // Centro dos olhos na frente da órbita
  addEye(-0.185, 0.155, 0.36);
  addEye( 0.185, 0.155, 0.36);

  // 3. Partículas extras de brilho no contorno do perfil (nariz, lábios, queixo)
  for (let k = 0; k < 160; k++) {
    const y = 0.56 - Math.random() * 1.14; // da testa ao queixo
    const phi = (Math.random() - 0.5) * 0.36; // perto da linha média
    const p = surfacePoint(y, phi);
    const n = computeNormal(y, phi);
    particles.push({
      ...p,
      nx: n.nx, ny: n.ny, nz: n.nz,
      region: y > -0.29 ? 'profile' : 'profileJaw',
      glyph: Math.random() > 0.5 ? '0' : '1',
      size: 0.68 + Math.random() * 0.35,
      phase: Math.random() * Math.PI * 2,
    });
  }

  // Estado de animação
  let yaw = -0.62;         // vista 3/4 voltada para a direita (igual referência)
  let pitch = 0.06;
  let targetYaw = -0.62;
  let targetPitch = 0.06;
  let mouthOpen = 0;
  let browLift = 0;
  let blinkTimer = 1.8;
  let blinkState = 0;
  let thinking = 0;
  let eyeSaccadeX = 0, eyeSaccadeY = 0, saccadeTimer = 0;

  // Interação por arraste 3D
  let dragging = false, lastX = 0, lastY = 0;
  canvas.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    targetYaw = Math.max(-1.35, Math.min(0.85, targetYaw + (e.clientX - lastX) / 130));
    targetPitch = Math.max(-0.45, Math.min(0.45, targetPitch + (e.clientY - lastY) / 130));
    lastX = e.clientX;
    lastY = e.clientY;
  });
  window.addEventListener('pointerup', () => { dragging = false; });

  const BASE_YAW = -0.62;
  let tPrev = performance.now();

  function render(now) {
    const dt = Math.min(0.05, (now - tPrev) / 1000);
    tPrev = now;
    const time = now * 0.001;

    const voice = window.__AXYGIN_VOICE_STATE__ || {
      speaking: false, level: 0, bass: 0, mid: 0, treble: 0, spectrum: new Uint8Array(32),
    };
    const speaking = Boolean(voice.speaking && voice.level > 0.015);
    const level = Math.max(0, Math.min(1, voice.level || 0));

    // Boca sincronizada com o áudio (abre por sílaba)
    const targetMouth = speaking
      ? Math.min(1, level * 1.25 + (voice.mid || 0) * 0.28 + Math.abs(Math.sin(time * 24)) * 0.08)
      : 0;
    mouthOpen += (targetMouth - mouthOpen) * Math.min(1, dt * 18);

    // Sobrancelhas reagem à fala e ao estado de pensamento
    const targetBrow = speaking
      ? 0.25 + level * 0.55 + Math.sin(time * 9) * 0.05
      : thinking * 0.35 - Math.sin(time * 2) * 0.03;
    browLift += (targetBrow - browLift) * Math.min(1, dt * 9);

    // Piscar
    blinkTimer -= dt;
    if (blinkTimer <= 0) {
      blinkState = 1;
      blinkTimer = 2.4 + Math.random() * 2.8;
    }
    blinkState = Math.max(0, blinkState - dt * 6.0);

    // Micro-sacadas oculares
    saccadeTimer -= dt;
    if (saccadeTimer <= 0) {
      eyeSaccadeX = (Math.random() - 0.5) * 0.03;
      eyeSaccadeY = (Math.random() - 0.5) * 0.02;
      saccadeTimer = 0.9 + Math.random() * 1.8;
    }

    // Balanço de cabeça: idle + fala + retorno suave à vista 3/4 direita
    if (!dragging) {
      const idleYaw = BASE_YAW + Math.sin(time * 0.55) * 0.07 + (speaking ? Math.sin(time * 2.1) * 0.03 : 0);
      const idlePitch = 0.05 + Math.sin(time * 0.42) * 0.035 + (speaking ? Math.sin(time * 3.2) * 0.025 : 0);
      targetYaw += (idleYaw - targetYaw) * Math.min(1, dt * 2.2);
      targetPitch += (idlePitch - targetPitch) * Math.min(1, dt * 2.2);
    }

    yaw += (targetYaw - yaw) * Math.min(1, dt * 6);
    pitch += (targetPitch - pitch) * Math.min(1, dt * 6);

    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch), sinP = Math.sin(pitch);

    // Centro do busto na tela (deslocado levemente à direita como na referência)
    const cx = W * (W > H * 1.3 ? 0.62 : 0.58);
    const cy = H * 0.50 + (speaking ? mouthOpen * 0.025 * H : 0);
    const scale = Math.min(W * 0.86, H * 1.72) * 0.48;
    const camDist = 3.6;
    const fov = 2.75;

    // Luz principal vinda de cima-direita-frente + luz de recorte
    const Lx = 0.48, Ly = 0.52, Lz = 0.70;
    const Vx = 0, Vy = 0, Vz = 1;

    ctx.clearRect(0, 0, W, H);

    // Grade sutil de código no fundo esquerdo
    ctx.font = `${Math.max(8, 8 * DPR)}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    const bgCode = [
      '0x3F21 10110010 01101001',
      'const thought = neural.project("face")',
      '10101010 11000011 00110101',
      'export default async function() {}',
    ];
    bgCode.forEach((line, i) => ctx.fillText(line, 12 * DPR, (26 + i * 13) * DPR));

    // Projeta todas as partículas do busto com normal transformada
    const drawList = [];

    for (const pt of particles) {
      let x = pt.x;
      let y = pt.y;
      let z = pt.z;
      let nx = pt.nx;
      let ny = pt.ny;
      let nz = pt.nz;

      // Respiração sutil no peito/cabeça
      y += Math.sin(time * 1.4 + pt.phase * 0.3) * 0.006;
      z += Math.sin(time * 1.4) * 0.008;

      // Animação anatômica de expressão
      if (pt.region === 'mouthBot') {
        y -= mouthOpen * 0.115;
        z += mouthOpen * 0.022;
        nx = nx * 0.9;
      } else if (pt.region === 'mouthTop') {
        y += mouthOpen * 0.018;
      } else if (pt.region === 'chin') {
        y -= mouthOpen * 0.065;
      } else if (pt.region === 'brow' || pt.region === 'profile') {
        if (pt.y > 0.25) y += browLift * 0.032;
      } else if (pt.region === 'eyeball') {
        // Sacada + piscar (achata em Y)
        const squash = 1 - blinkState * 0.85;
        const ey = 0.155;
        y = ey + (y - ey) * squash + eyeSaccadeY * squash;
        x += eyeSaccadeX;
      }

      // Rotação Y (yaw)
      const x1 = x * cosY - z * sinY;
      const z1 = x * sinY + z * cosY;
      const nx1 = nx * cosY - nz * sinY;
      const nz1 = nx * sinY + nz * cosY;

      // Rotação X (pitch)
      const y1 = y * cosP - z1 * sinP;
      const z2 = y * sinP + z1 * cosP;
      const ny1 = ny * cosP - nz1 * sinP;
      const nz2 = ny * sinP + nz1 * cosP;

      const depth = camDist + z2;
      if (depth <= 0.25) continue;

      // Backface culling: sólido, não concha/ovo
      if (nz2 < -0.12 && pt.region !== 'neck') continue;

      const persp = fov / depth;
      const sx = cx + x1 * scale * persp;
      const sy = cy - y1 * scale * persp;

      // Iluminação Lambert + rim light para esculpir volume
      const diff = Math.max(0, nx1 * Lx + ny1 * Ly + nz2 * Lz);
      const rim = Math.pow(1 - Math.max(0, nz2), 2.2) * 0.55;
      const shade = 0.14 + diff * 0.86 + rim;

      let alpha = (pt.region === 'eyeball' ? 0.95 : 0.25 + shade * 0.72) * (1 - blinkState * (pt.region === 'eyeball' ? 0.9 : 0));
      if (pt.region === 'neck') alpha *= 0.72;

      let color;
      if (pt.region === 'eyeball') {
        color = `rgba(255,255,255,${Math.min(1, alpha)})`;
      } else if (pt.region === 'mouthTop' || pt.region === 'mouthBot') {
        const m = Math.min(1, 0.35 + mouthOpen * 0.65);
        color = `rgba(251,191,36,${(alpha * (0.65 + m * 0.35)).toFixed(3)})`;
      } else if (speaking) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 14 + pt.phase);
        const boost = Math.min(0.35, level * 0.32 * pulse);
        color = `rgba(${Math.round(235 + boost * 20)},${Math.round(238 + boost * 8)},${Math.round(245 - boost * 25)},${Math.min(1, alpha + boost)})`;
      } else {
        color = `rgba(232,236,244,${alpha.toFixed(3)})`;
      }

      const sizePx = Math.max(6.2 * DPR, (6.4 + persp * 3.9 + pt.size * 2.2) * DPR);

      drawList.push({
        sx, sy, z: z2, depth, persp, alpha, color, sizePx,
        glyph: pt.glyph, region: pt.region, phase: pt.phase,
      });
    }

    // Dissolução em código à esquerda (fluxo contínuo)
    for (const dp of dissolveParticles) {
      dp.x += dp.vx * dt;
      dp.y += dp.vy * dt;
      if (dp.x < -1.35) {
        dp.x = -0.12 - Math.random() * 0.28;
        dp.y = 0.85 - Math.random() * 1.65;
      }

      const x1 = dp.x * cosY - dp.z * sinY;
      const z1 = dp.x * sinY + dp.z * cosY;
      const y1 = dp.y * cosP - z1 * sinP;
      const z2 = dp.y * sinP + z1 * cosP;
      const depth = camDist + z2;
      if (depth <= 0.3) continue;

      const persp = fov / depth;
      const sx = cx + x1 * scale * persp;
      const sy = cy - y1 * scale * persp;
      if (sx < -20 || sx > W + 20) continue;

      const fade = Math.max(0, Math.min(1, (dp.x + 1.35) / 0.85));
      const pulse = 0.6 + 0.4 * Math.sin(time * 5 + dp.phase);
      const a = dp.alpha * fade * pulse * (speaking ? 1.2 : 0.85);
      drawList.push({
        sx, sy, z: z2, depth, persp, alpha: Math.min(1, a),
        color: `rgba(200,210,225,${Math.min(1, a).toFixed(3)})`,
        sizePx: Math.max(6 * DPR, (6 + persp * 3.5 + dp.size * 2) * DPR),
        glyph: dp.glyph, region: 'dissolve', phase: dp.phase,
      });
    }

    // Ordenação back-to-front real (profundidade 3D)
    drawList.sort((a, b) => b.depth - a.depth);

    for (const item of drawList) {
      ctx.font = `${Math.round(item.sizePx)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = item.color;

      let g = item.glyph;
      if ((speaking || thinking > 0.4) && Math.random() < 0.14 + level * 0.22) {
        g = Math.random() > 0.5 ? '1' : '0';
      }
      // Pontos mais distantes/sombreados usam ponto para textura de poeira fina
      if (item.depth > 4.05 && item.region !== 'eyeball') {
        ctx.fillRect(item.sx, item.sy, 1.4 * DPR, 1.4 * DPR);
      } else {
        ctx.fillText(g, item.sx, item.sy);
      }
    }

    // Waveform de áudio à direita (sincronizada com AnalyserNode)
    const bars = 34;
    const baseX = W * 0.73;
    const baseY = H * 0.66;
    const barW = (W * 0.22) / bars;
    const midLine = baseY;

    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(baseX, midLine, W * 0.22, 1 * DPR);

    for (let i = 0; i < bars; i++) {
      const spec = voice.spectrum?.[i] ? voice.spectrum[i] / 255 : 0;
      const idle = 0.06 + 0.05 * Math.abs(Math.sin(time * 2.4 + i * 0.4));
      const amp = (speaking ? Math.max(0.06, spec) : idle) * 34 * DPR;
      const alpha = speaking ? 0.55 + spec * 0.45 : 0.22;
      ctx.fillStyle = speaking
        ? `rgba(251,191,36,${alpha.toFixed(3)})`
        : `rgba(220,225,235,${alpha.toFixed(3)})`;
      ctx.fillRect(baseX + i * barW, midLine - amp * 0.5, Math.max(1.4 * DPR, barW - 1.4 * DPR), amp);
    }

    if (hudEl) {
      if (speaking) hudEl.textContent = `AX-CORE // VOICE SYNC ${Math.round(level * 100)}%`;
      else if (thinking) hudEl.textContent = 'AX-CORE // THINKING';
      else hudEl.textContent = 'AX-CORE // IDLE';
    }

    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);

  return {
    setThinking(v) { thinking = v ? 1 : 0; },
    resetView() { targetYaw = BASE_YAW; targetPitch = 0.06; },
  };
}
