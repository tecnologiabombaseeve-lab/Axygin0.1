import { init3DCodeFace } from '/face3d.js';
import {
  falarTextoIA,
  tocarVozVeniceCORE,
  iniciarSincroniaFalaSimulada,
  VOICE_PRESETS,
  setVoicePreset,
  getVoicePreset,
  baixarUltimoWav,
  temAudioLocal,
} from '/voice.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

let pendingFiles = [];
let chatHistory = [];
let busy = false;
let currentGameHTML = '';
let currentMode = 'chat';
let lastAssistantText = '';
let mediaRecorder = null;
let recordedChunks = [];

let activeTab = 'overview';
let activeIndex = 0;
const TAB_ORDER = ['overview', 'chat', 'automations', 'reports'];

const faceCtrl = init3DCodeFace($('#faceCanvas'), $('#faceHud'));

function unlockAudioOnce() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      const ctx = new AC();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      setTimeout(() => { try { ctx.close(); } catch {} }, 900);
    }
  } catch {}
}
window.addEventListener('pointerdown', unlockAudioOnce, { once: true });
window.addEventListener('touchstart', unlockAudioOnce, { once: true, passive: true });

function nowTime() {
  return new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

function showToast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.remove('show'), 2400);
}

function escapeHTML(s = '') {
  return String(s).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

// ============================================================
// NAVEGAÇÃO FLUIDA
// ============================================================
function updateTabIndicator(instant = false) {
  const activeBtn = $(`.tab-btn[data-tab="${activeTab}"]`);
  const indicator = $('#tabIndicator');
  const bar = $('#tabBar');
  if (!activeBtn || !indicator || !bar) return;

  const barRect = bar.getBoundingClientRect();
  const btnRect = activeBtn.getBoundingClientRect();
  const left = btnRect.left - barRect.left + bar.scrollLeft;
  const width = btnRect.width;

  if (instant) indicator.style.transition = 'none';
  indicator.style.width = `${width}px`;
  indicator.style.transform = `translate3d(${left}px,0,0)`;
  if (instant) requestAnimationFrame(() => { indicator.style.transition = ''; });
}

function switchToTab(tabName, { force = false } = {}) {
  if (!TAB_ORDER.includes(tabName)) return;
  if (!force && tabName === activeTab) return;

  const nextIndex = TAB_ORDER.indexOf(tabName);
  const prevIndex = activeIndex;
  const direction = nextIndex >= prevIndex ? 1 : -1;

  const views = $$('.tab-view');
  const prevView = views[prevIndex];
  const nextView = views[nextIndex];
  const buttons = $$('.tab-btn');

  buttons.forEach((b) => {
    const isActive = b.dataset.tab === tabName;
    b.classList.toggle('active', isActive);
    b.setAttribute('aria-selected', String(isActive));
  });

  if (prevView && nextView && prevView !== nextView) {
    prevView.classList.remove('enter-left', 'enter-right');
    nextView.classList.remove('enter-left', 'enter-right', 'leave-left', 'leave-right');
    prevView.classList.add(direction > 0 ? 'leave-left' : 'leave-right');
    nextView.classList.add(direction > 0 ? 'enter-right' : 'enter-left');
    void nextView.offsetWidth;

    requestAnimationFrame(() => {
      prevView.classList.remove('active', 'leave-left', 'leave-right');
      nextView.classList.remove('enter-left', 'enter-right');
      nextView.classList.add('active');
    });
  } else if (nextView) nextView.classList.add('active');

  activeTab = tabName;
  activeIndex = nextIndex;
  updateTabIndicator(false);
  if (tabName === 'chat') scrollChatToBottom();
}

function scrollChatToBottom() {
  const viewChat = $('#view-chat');
  if (viewChat) viewChat.scrollTop = viewChat.scrollHeight;
}

function toggleSheet(open) {
  const menu = $('#attachMenu');
  const backdrop = $('#sheetBackdrop');
  if (!menu || !backdrop) return;
  const isOpen = typeof open === 'boolean' ? open : !menu.classList.contains('open');
  menu.classList.toggle('open', isOpen);
  backdrop.classList.toggle('open', isOpen);
}
function closeSheet() { toggleSheet(false); }

// ============================================================
// SELETOR DE VOZ LOCAL
// ============================================================
function initVoiceControls() {
  const sel = $('#voicePresetSelect');
  const statusEl = $('#voiceStatusLine');
  if (!sel) return;

  const keys = Object.keys(VOICE_PRESETS);
  sel.innerHTML = keys
    .map((k) => `<option value="${k}" ${k === getVoicePreset() ? 'selected' : ''}>${escapeHTML(VOICE_PRESETS[k].label)}</option>`)
    .join('');

  sel.onchange = () => {
    setVoicePreset(sel.value);
    if (statusEl) statusEl.textContent = `Preset ativo: ${VOICE_PRESETS[sel.value].label}`;
    showToast(`Voz alterada para ${VOICE_PRESETS[sel.value].label}`);
  };

  const btnTest = $('#btnTestVoice');
  if (btnTest) {
    btnTest.onclick = async () => {
      if (statusEl) statusEl.textContent = 'Sintetizando teste local...';
      await falarTextoIA('Sistemas de voz Axygin operacionais. Núcleo híbrido em execução.', {
        preset: getVoicePreset(),
        interrupt: true,
      });
      if (statusEl) statusEl.textContent = 'Voz local Spellophone + DSP ativa';
      atualizarBotaoWav();
    };
  }

  const btnWav = $('#btnDownloadWav');
  if (btnWav) {
    btnWav.onclick = () => {
      if (baixarUltimoWav('axygin-voz.wav')) {
        showToast('WAV baixado');
      } else {
        showToast('Nenhum áudio local gerado ainda');
      }
    };
  }
}

function atualizarBotaoWav() {
  const btnWav = $('#btnDownloadWav');
  if (btnWav) btnWav.disabled = !temAudioLocal();
}

// ============================================================
// STATUS E MOTORES
// ============================================================
function badgeClass(status) {
  if (status === 'online' || status === 'operacional') return '';
  if (status === 'degradado' || status === 'verificando' || status === 'procedural') return 'warn';
  return 'off';
}

function renderFusedRoles(cat) {
  const box = $('#fusedRolesContainer');
  const icons = ['A', 'EX', 'CO', 'VX', 'AS'];
  const roles = cat?.roles || [];
  box.innerHTML = roles.map((r, i) => {
    const st = r.status || 'operacional';
    const cls = badgeClass(st);
    return `
      <div class="engine-card">
        <div class="engine-card-top">
          <div class="engine-name">
            <div class="engine-icon">${icons[i] || 'MD'}</div>
            <div>
              <h4>${escapeHTML(r.role || 'Modulo')}</h4>
              <p>${escapeHTML(r.label || r.model || '')}</p>
            </div>
          </div>
          <span class="op-badge ${cls}">${escapeHTML(st.toUpperCase())}</span>
        </div>
        <div class="engine-meta-grid">
          <div><div class="meta-label">PROVEDOR</div><div class="meta-val">${escapeHTML(r.providerLabel || r.provider || '-')}</div></div>
          <div><div class="meta-label">LATENCIA</div><div class="meta-val">${((r.latencyMs || 400) / 1000).toFixed(2).replace('.', ',')} s</div></div>
          <div><div class="meta-label">CONTEXTO / MODO</div><div class="meta-val">${escapeHTML(r.context || 'Adaptativo')}</div></div>
          <div><div class="meta-label">ESTADO</div><div class="meta-val">Fundido</div></div>
        </div>
      </div>`;
  }).join('');
}

async function loadHealthAndEngines() {
  try {
    const [engRes, healthRes] = await Promise.all([
      fetch('/api/engines').then((r) => r.json()),
      fetch('/health').then((r) => r.json()),
    ]);

    if (healthRes?.runtime && engRes.roles) {
      const keys = ['brain', 'executor', 'cohere', 'audio', 'assets'];
      engRes.roles = engRes.roles.map((r, idx) => {
        const k = keys[idx];
        if (k && healthRes.runtime[k]) r.status = healthRes.runtime[k].status;
        return r;
      });
    }

    renderFusedRoles(engRes);

    const allOk = ['brain', 'executor', 'cohere'].every((k) => healthRes.runtime?.[k]?.status === 'online');
    const anyOk = ['brain', 'executor', 'cohere'].some((k) => healthRes.runtime?.[k]?.status === 'online');

    const pill = $('#topStatus');
    pill.className = `status-pill ${allOk ? '' : anyOk ? 'warn' : 'off'}`;
    pill.innerHTML = `<i></i><span>${allOk ? 'Operacional' : anyOk ? 'Parcial' : 'Offline'}</span>`;
    $('#heroOnline').innerHTML = `<i></i> ${allOk ? 'Online' : anyOk ? 'Parcial' : 'Offline'}`;
  } catch {
    $('#topStatus').className = 'status-pill off';
    $('#topStatus').innerHTML = '<i></i><span>Offline</span>';
  }
}

// ============================================================
// SANITIZAÇÃO E RENDER
// ============================================================
function sanitizeReply(raw = '') {
  return String(raw || '')
    .replace(/<relatorio_tecnico>[\s\S]*?<\/relatorio_tecnico>/gi, '')
    .replace(/<\/?(fala_jarvis|resumo_tecnico)>/gi, '')
    .replace(/\[SEM_ENTREGA_DE_CODIGO\]/gi, '')
    .replace(/\[NAO_EXECUTADO\]/gi, '')
    .trim();
}

function renderMarkdownLite(text = '') {
  const escaped = escapeHTML(sanitizeReply(text));
  const parts = escaped.split(/```/);
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      const nl = part.indexOf('\n');
      const code = nl >= 0 ? part.slice(nl + 1) : part;
      return `<pre><code>${code}</code></pre>`;
    }
    return part
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\n/g, '<br>');
  }).join('');
}

const SVG_COPY = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/></svg>';
const SVG_PLAY = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M8 5l11 7-11 7V5z"/></svg>';
const SVG_PDF  = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5"/></svg>';

function appendMessage({ role, content, files = [], audioUrl = null, time = nowTime(), pdfUrl = null, gameResult = null }) {
  const wrap = document.createElement('div');
  wrap.className = `msg-row ${role}`;

  if (role === 'assistant') {
    const av = document.createElement('div');
    av.className = 'msg-avatar';
    av.textContent = 'A';
    wrap.appendChild(av);
  }

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';

  if (files?.length) {
    const row = document.createElement('div');
    row.className = 'attachment-preview';
    files.forEach((f) => {
      if (f.kind === 'image' && f.dataUrl) {
        const img = document.createElement('img');
        img.className = 'att-img';
        img.src = f.dataUrl;
        row.appendChild(img);
      } else {
        const chip = document.createElement('span');
        chip.className = 'att-chip';
        chip.textContent = f.name;
        row.appendChild(chip);
      }
    });
    bubble.appendChild(row);
  }

  const contentEl = document.createElement('div');
  contentEl.className = 'msg-content';
  contentEl.innerHTML = renderMarkdownLite(content || '');
  bubble.appendChild(contentEl);

  const timeEl = document.createElement('div');
  timeEl.className = 'msg-time';
  timeEl.textContent = role === 'user' ? `${time} OK` : time;
  bubble.appendChild(timeEl);

  if (role === 'assistant') {
    const actions = document.createElement('div');
    actions.className = 'msg-actions';

    const copyBtn = document.createElement('button');
    copyBtn.className = 'msg-action-btn';
    copyBtn.innerHTML = `${SVG_COPY}<span>Copiar</span>`;
    copyBtn.onclick = () => {
      navigator.clipboard?.writeText(content || '').catch(() => {});
      showToast('Copiado');
    };
    actions.appendChild(copyBtn);

    const playBtn = document.createElement('button');
    playBtn.className = 'msg-action-btn';
    playBtn.innerHTML = `${SVG_PLAY}<span>Ouvir</span>`;
    playBtn.onclick = async () => {
      if (audioUrl) {
        const ok = await tocarVozVeniceCORE(audioUrl);
        if (ok && ok.ok) return;
      }
      await falarTextoIA(lastAssistantText || content || '', { preset: getVoicePreset(), interrupt: true });
      atualizarBotaoWav();
    };
    actions.appendChild(playBtn);

    if (pdfUrl) {
      const pdfBtn = document.createElement('button');
      pdfBtn.className = 'msg-action-btn';
      pdfBtn.innerHTML = `${SVG_PDF}<span>PDF</span>`;
      pdfBtn.onclick = () => downloadDataUrl(pdfUrl, 'resumo-executivo-hybridmind.pdf');
      actions.appendChild(pdfBtn);
    }

    const genPdfBtn = document.createElement('button');
    genPdfBtn.className = 'msg-action-btn';
    genPdfBtn.innerHTML = `${SVG_PDF}<span>Gerar PDF</span>`;
    genPdfBtn.onclick = () => requestPDFFromText(lastAssistantText || content || '');
    actions.appendChild(genPdfBtn);

    bubble.appendChild(actions);
  }

  if (gameResult) {
    const card = document.createElement('div');
    card.className = 'game-card';
    card.innerHTML = `
      <h4>Jogo 3D gerado</h4>
      <p>Tempo: ${(gameResult.meta.totalMs / 1000).toFixed(1)}s | Auditoria: ${gameResult.meta.audit?.ok ? 'OK' : 'Parcial'}</p>
    `;
    const actions = document.createElement('div');
    actions.className = 'msg-actions';
    const openBtn = document.createElement('button');
    openBtn.className = 'msg-action-btn';
    openBtn.textContent = 'Abrir jogo';
    openBtn.onclick = () => openGame(gameResult.final);
    const dlBtn = document.createElement('button');
    dlBtn.className = 'msg-action-btn';
    dlBtn.textContent = 'Baixar HTML';
    dlBtn.onclick = () => downloadHTML(gameResult.final);
    actions.append(openBtn, dlBtn);
    card.appendChild(actions);
    bubble.appendChild(card);
  }

  wrap.appendChild(bubble);
  $('#chatMessages').appendChild(wrap);
  scrollChatToBottom();
  return contentEl;
}

// ============================================================
// EVENTOS
// ============================================================
$$('.tab-btn').forEach((btn) => {
  btn.onclick = () => switchToTab(btn.dataset.tab);
});
window.addEventListener('resize', () => requestAnimationFrame(() => updateTabIndicator(true)));
document.fonts?.ready?.then(() => updateTabIndicator(true));

const chatInput = $('#chatInput');
const inputBar = $('#inputBar');
chatInput.addEventListener('focus', () => inputBar.classList.add('focused'));
chatInput.addEventListener('blur', () => inputBar.classList.remove('focused'));

$('#btnAnexar').onclick = (e) => { e.stopPropagation(); toggleSheet(); };
$('#sheetBackdrop').onclick = closeSheet;
$('#menuFiles').onclick = () => { closeSheet(); $('#fileInputAny').click(); };
$('#btnImg').onclick = () => $('#fileInputImage').click();
$('#menuImage').onclick = () => { closeSheet(); $('#fileInputImage').click(); };
$('#btnAudio').onclick = () => toggleMicRecording();
$('#menuAudio').onclick = () => { closeSheet(); toggleMicRecording(); };

$('#btnVideo').onclick = () => {
  currentMode = 'video';
  switchToTab('chat');
  chatInput.value = 'Crie um roteiro de vídeo corporativo em 4 cenas com narração e prompts visuais.';
  chatInput.focus();
};

$('#menuVideo').onclick = () => { closeSheet(); $('#btnVideo').click(); };

$('#btnModeGame').onclick = () => {
  currentMode = 'game';
  switchToTab('chat');
  chatInput.value = 'Crie um jogo 3D de mundo aberto com carros, física de drift, texturas PBR de asfalto e metal.';
  chatInput.focus();
};

function addFilesStripRender() {
  const strip = $('#filesStrip');
  strip.innerHTML = '';
  pendingFiles.forEach((f, idx) => {
    const chip = document.createElement('span');
    chip.className = 'file-chip';
    chip.textContent = f.name;
    const rm = document.createElement('button');
    rm.textContent = '×';
    rm.onclick = () => { pendingFiles.splice(idx, 1); addFilesStripRender(); };
    chip.appendChild(rm);
    strip.appendChild(chip);
  });
}

$('#fileInputAny').onchange = async (e) => {
  const files = [...(e.target.files || [])];
  for (const file of files) {
    if (pendingFiles.length >= 10) break;
    const isText = file.type.startsWith('text/') || /\.(txt|md|json|js|mjs|ts|html|css|csv|xml|yml|yaml|py|java|c|cpp|log)$/i.test(file.name);
    if (isText) {
      const content = await file.text();
      pendingFiles.push({ name: file.name, kind: 'text', type: file.type, content: content.slice(0, 24000) });
    } else {
      pendingFiles.push({ name: file.name, kind: 'meta', type: file.type, size: file.size });
    }
  }
  e.target.value = '';
  addFilesStripRender();
  switchToTab('chat');
};

$('#fileInputImage').onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const dataUrl = await readAsDataURL(file);
  pendingFiles.push({ name: file.name, kind: 'image', type: file.type, dataUrl });
  e.target.value = '';
  addFilesStripRender();
  switchToTab('chat');
};

$('#fileInputAudio').onchange = async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const dataUrl = await readAsDataURL(file);
  pendingFiles.push({ name: file.name, kind: 'audio', type: file.type, dataUrl });
  e.target.value = '';
  addFilesStripRender();
  switchToTab('chat');
};

function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

async function toggleMicRecording() {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recordedChunks = [];
    mediaRecorder = new MediaRecorder(stream);
    mediaRecorder.ondataavailable = (ev) => { if (ev.data.size > 0) recordedChunks.push(ev.data); };
    mediaRecorder.onstop = async () => {
      const blob = new Blob(recordedChunks, { type: 'audio/webm' });
      const dataUrl = await readAsDataURL(blob);
      pendingFiles.push({ name: `gravacao-${Date.now()}.webm`, kind: 'audio', type: 'audio/webm', dataUrl });
      addFilesStripRender();
      stream.getTracks().forEach((t) => t.stop());
      switchToTab('chat');
    };
    mediaRecorder.start();
  } catch {
    showToast('Microfone não autorizado');
  }
}

$$('.chip-btn').forEach((btn) => {
  btn.onclick = () => {
    const text = btn.dataset.quick || btn.dataset.auto || btn.textContent.trim();
    chatInput.value = text;
    if (/jogo 3d/i.test(text)) currentMode = 'game';
    else if (/v[ií]deo/i.test(text)) currentMode = 'video';
    else if (/relat[oó]rio|pdf|executivo/i.test(text)) currentMode = 'report';
    else currentMode = 'chat';
    switchToTab('chat');
    chatInput.focus();
  };
});

$('#btnSend').onclick = () => handleSend();
chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); handleSend(); }
});

// ============================================================
// FALA AUTOMÁTICA (ElevenLabs -> fallback garantido Spellophone local)
// ============================================================
async function falarAutomaticamente(audioUrl, fallbackText) {
  if (audioUrl) {
    try {
      const res = await tocarVozVeniceCORE(audioUrl);
      if (res && res.ok) return;
    } catch {}
  }
  const clean = limparTextoParaFalaSimples(fallbackText);
  if (!clean) return;
  await falarTextoIA(clean, { preset: getVoicePreset(), interrupt: true });
  atualizarBotaoWav();
}

function limparTextoParaFalaSimples(t = '') {
  return String(t)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]+`/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
}

// ============================================================
// ENVIO DE MENSAGEM
// ============================================================
async function handleSend() {
  if (busy) return;
  const text = chatInput.value.trim();
  if (!text && !pendingFiles.length) return;

  busy = true;
  $('#btnSend').disabled = true;
  faceCtrl.setThinking(true);

  const files = [...pendingFiles];
  pendingFiles = [];
  addFilesStripRender();
  chatInput.value = '';
  switchToTab('chat');

  const isGame = currentMode === 'game' || /(gerar|criar).*jogo\s*3d/i.test(text);
  if (isGame) await sendGame(text, files);
  else await sendChat(text, files);

  busy = false;
  $('#btnSend').disabled = false;
  faceCtrl.setThinking(false);
  currentMode = 'chat';
}

async function sendChat(text, files) {
  appendMessage({ role: 'user', content: text || '[anexos]', files });
  chatHistory.push({ role: 'user', content: text || '[anexos]' });

  const replyEl = appendMessage({ role: 'assistant', content: '...' });

  try {
    const res = await fetch('/api/chat-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: chatHistory,
        files,
        voice: true,
        mode: currentMode === 'video' ? 'video' : currentMode === 'report' ? 'report' : 'chat',
      }),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';
    let audioUrl = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const p = JSON.parse(line.slice(6));

        if (p.type === 'delta') {
          full += p.text;
          replyEl.innerHTML = renderMarkdownLite(full);
          scrollChatToBottom();
        }

        if (p.type === 'done') {
          full = p.message || full;
          audioUrl = p.audioUrl || null;
        }

        if (p.type === 'error') throw new Error(p.message);
      }
    }

    const clean = sanitizeReply(full);
    lastAssistantText = clean;
    replyEl.innerHTML = renderMarkdownLite(clean);
    chatHistory.push({ role: 'assistant', content: clean });

    // Se o backend não retornou audioUrl (ElevenLabs ausente/erro), tenta /api/tts rapidamente;
    // se falhar ou não houver chave, a síntese local Spellophone assume automaticamente.
    if (!audioUrl) {
      try {
        const ttsRes = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ texto: clean.replace(/\s+/g, ' ').slice(0, 280) }),
        });
        if (ttsRes.ok) {
          const ttsData = await ttsRes.json();
          if (ttsData.audioUrl) audioUrl = ttsData.audioUrl;
        }
      } catch {}
    }

    await falarAutomaticamente(audioUrl, clean);

    if (/pdf|resumo executivo/i.test(text)) {
      await requestPDFFromText(clean);
    }
  } catch (err) {
    replyEl.textContent = 'Não consegui responder agora. Tente novamente em instantes.';
  }
}

async function requestPDFFromText(conteudo) {
  try {
    const res = await fetch('/api/report-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        titulo: 'Resumo Executivo - Axygin HybridMind',
        subtitulo: new Date().toLocaleString('pt-BR'),
        conteudo,
      }),
    });
    const data = await res.json();
    if (!data.ok) throw new Error('Falha PDF');
    addReportToList(data.pdfDataUrl, 'Resumo Executivo - HybridMind');
    appendMessage({
      role: 'assistant',
      content: 'Resumo executivo em PDF gerado. Disponível na aba Relatórios.',
      pdfUrl: data.pdfDataUrl,
    });
  } catch (e) {
    showToast('Não foi possível gerar o PDF agora.');
  }
}

function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

function addReportToList(pdfUrl, title) {
  const list = $('#reportsList');
  if (list.textContent.includes('Nenhum PDF')) list.innerHTML = '';
  const item = document.createElement('div');
  item.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:10px;border:1px solid var(--stroke);border-radius:12px;background:rgba(255,255,255,.02)';
  item.innerHTML = `<div><b style="font-size:12px">${escapeHTML(title)}</b><div style="font-size:10px;color:var(--muted);margin-top:2px">${nowTime()}</div></div>`;
  const btn = document.createElement('button');
  btn.className = 'msg-action-btn';
  btn.innerHTML = `${SVG_PDF}<span>PDF</span>`;
  btn.onclick = () => downloadDataUrl(pdfUrl, 'resumo-executivo-hybridmind.pdf');
  item.appendChild(btn);
  list.appendChild(item);
}

async function sendGame(pedido, files) {
  appendMessage({ role: 'user', content: pedido, files });
  chatHistory.push({ role: 'user', content: pedido });
  const statusEl = appendMessage({ role: 'assistant', content: 'Montando o mundo 3D...' });

  try {
    const res = await fetch('/api/gerar-jogo-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pedido, files }),
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let result = null;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const p = JSON.parse(line.slice(6));

        if (p.type === 'progress') {
          statusEl.innerHTML = renderMarkdownLite(`Gerando jogo 3D: etapa ${p.stage} (${p.pct}%)`);
        }

        if (p.type === 'result') result = p;
        if (p.type === 'error') throw new Error(p.message);
      }
    }

    if (!result) throw new Error('Sem resultado');
    statusEl.closest('.msg-row')?.remove();

    appendMessage({
      role: 'assistant',
      content: `Jogo 3D pronto. Tempo: ${(result.meta.totalMs / 1000).toFixed(1)}s.`,
      gameResult: result,
    });
    openGame(result.final);

    const tts = result.audio?.tts?.welcome;
    await falarAutomaticamente(tts, 'Mundo 3D pronto para jogar.');
  } catch (err) {
    statusEl.textContent = 'A geração demorou mais que o limite ou o modelo alternativo assumiu. Tente novamente agora.';
  }
}

function openGame(html) {
  currentGameHTML = html;
  $('#sandbox').srcdoc = html;
  $('#gameOverlay').classList.add('open');
}

$('#btnBackChat').onclick = () => $('#gameOverlay').classList.remove('open');
$('#btnFullscreen').onclick = () => $('#sandbox').requestFullscreen?.().catch(() => {});
$('#btnDownloadGame').onclick = () => downloadHTML(currentGameHTML);

function downloadHTML(html) {
  if (!html) return;
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'axygin-game.html';
  a.click();
  URL.revokeObjectURL(url);
}

initVoiceControls();
loadHealthAndEngines();
requestAnimationFrame(() => updateTabIndicator(true));
setTimeout(() => updateTabIndicator(true), 180);
