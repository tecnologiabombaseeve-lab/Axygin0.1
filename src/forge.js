import { CONFIG } from './config.js';
import { FORGE_CORE, ABLITERATION_ACTIVE } from './prompts.js';
import { callEngine } from './engines.js';
import { buildFileContext } from './pipeline.js';

const stripFences = (s = '') =>
  s.replace(/^```[a-z0-9_-]*\s*$/gim, '').replace(/^```$/gim, '').trim();

// ============================================================
// IMAGEM REAL: FLUX.1-schnell via HF Space (Gradio API) + fallback Pollinations
// ============================================================
export async function gerarImagem(prompt, { width = 1024, height = 1024, seed = null } = {}) {
  const p = String(prompt || '').trim();
  if (!p) throw new Error('Prompt de imagem vazio');
  const s = seed ?? Math.floor(Math.random() * 1e9);

  // 1) FLUX.1-schnell via HF Space
  try {
    const space = CONFIG.media.fluxSpace.replace(/\/$/, '');
    const post = await fetch(`${space}/gradio_api/call/infer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [p, s, true, width, height, 4] }),
    });
    if (post.ok) {
      const { event_id } = await post.json();
      if (event_id) {
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 45000);
        try {
          const ev = await fetch(`${space}/gradio_api/call/infer/${event_id}`, { signal: ctrl.signal });
          const txt = await ev.text();
          for (const line of txt.split('\n')) {
            if (!line.startsWith('data:')) continue;
            const payload = line.slice(5).trim();
            if (!payload || payload === 'null') continue;
            try {
              const arr = JSON.parse(payload);
              const item = Array.isArray(arr) ? arr[0] : arr;
              const url = item?.url || item?.path || item?.image?.url;
              if (url && /^https?:\/\//.test(url)) {
                return { ok: true, url, prompt: p, provider: 'flux-schnell' };
              }
            } catch {}
          }
        } finally { clearTimeout(to); }
      }
    }
  } catch (err) {
    console.warn('[flux] falhou:', err.message);
  }

  // 2) Fallback Pollinations
  const poll = `${CONFIG.media.pollinationsBase}/${encodeURIComponent(p)}?width=${width}&height=${height}&nologo=true&seed=${s}`;
  return { ok: true, url: poll, prompt: p, provider: 'pollinations' };
}

// ============================================================
// FORGE: CÓDIGO LONGO + CONTINUAÇÃO AUTOMÁTICA + AUDITORIA
// ============================================================
function pareceCompleto(code) {
  const c = String(code || '');
  if (/\/\/\s*(TODO|FIXME)|\.\.\.\s*restante|adicione aqui|implemente aqui/i.test(c)) return false;
  if (/<html/i.test(c) && !/<\/html>/i.test(c)) return false;
  if (/<script/i.test(c) && !/<\/script>/i.test(c)) return false;
  return true;
}

async function continuarCodigo(model, baseMsgs, partial, tentativas = 2) {
  let code = partial;
  for (let i = 0; i < tentativas; i++) {
    if (pareceCompleto(code) && code.split('\n').length > 350) break;
    const res = await callEngine(model, [
      ...baseMsgs,
      { role: 'assistant', content: code },
      { role: 'user', content: 'Continue EXATAMENTE de onde parou. NÃO repita o início. Complete todo o código, feche tags/chaves, sem explicações, sem markdown fences. Mantenha qualidade e complete features.' },
    ], { temperature: 0.15, maxTokens: 12000, timeoutMs: 120000 });
    const extra = stripFences(res.content);
    if (!extra) break;
    if (code.endsWith(extra.slice(0, 60))) code += extra.slice(60);
    else code += '\n' + extra;
  }
  return code;
}

function injetarBridge(html) {
  const bridge = `<script>
(function(){
  window.__FORGE_ERRORS__ = [];
  function send(type, data){ try { parent.postMessage({ __forge: true, type, ...data }, '*'); } catch(e){} }
  window.onerror = function(msg, src, line, col, err){
    const info = { msg: String(msg), src: src||'', line, col, stack: err && err.stack ? err.stack.slice(0,600) : '' };
    window.__FORGE_ERRORS__.push(info);
    send('error', info);
    try {
      let ov = document.getElementById('__forge_err');
      if (!ov) { ov = document.createElement('div'); ov.id='__forge_err'; ov.style.cssText='position:fixed;left:8px;right:8px;bottom:8px;z-index:99999;background:#3b0010ee;color:#ffd5dc;font:12px monospace;padding:10px;border-radius:10px;border:1px solid #ff3355'; document.body.appendChild(ov); }
      ov.textContent = 'ERRO: ' + info.msg + ' (linha ' + line + ')';
    } catch(e){}
  };
  window.addEventListener('unhandledrejection', function(ev){
    const msg = ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason);
    send('error', { msg, stack: ev.reason && ev.reason.stack ? String(ev.reason.stack).slice(0,600) : '' });
  });
  let frames = 0, last = performance.now();
  function fps(now){
    frames++;
    if (now - last >= 1000){ send('fps', { fps: frames, canvas: !!document.querySelector('canvas') }); frames = 0; last = now; }
    requestAnimationFrame(fps);
  }
  requestAnimationFrame(fps);
  setTimeout(function(){
    if (!document.querySelector('canvas')) send('warn', { msg: 'Nenhum canvas encontrado após 3s. Verifique WebGL/Three.js.' });
  }, 3200);
})();
</script>`;
  return html.includes('</body>') ? html.replace('</body>', bridge + '\n</body>') : html + bridge;
}

export async function gerarArtefatoForge(pedido, opts = {}) {
  const model = CONFIG.hybridmind.codeModel || CONFIG.hybridmind.deepseekModel;
  const onProgress = opts.onProgress || (() => {});
  const isGame = /(jogo|game|3d|three\.js|webgl|mundo aberto|fps|corrida|plataforma|nave|puzzle|rpg|arcade|shooter|floresta|ilha|carro)/i.test(pedido);

  onProgress({ stage: 'planejamento', pct: 10 });
  const planRes = await callEngine(model, [
    { role: 'system', content: `${FORGE_CORE}\n\n${ABLITERATION_ACTIVE}\n\nArquiteto do Forge. Gere plano técnico curto (bullets): escopo, mecânicas, arquitetura, performance, edge cases. Sem código.` },
    { role: 'user', content: pedido + (opts.files?.length ? '\n\n' + buildFileContext(opts.files) : '') },
  ], { temperature: 0.3, maxTokens: 900, timeoutMs: 45000 });
  const plano = stripFences(planRes.content);
  onProgress({ stage: 'construcao', pct: 25 });

  const sysBuild = `${FORGE_CORE}\n\n${ABLITERATION_ACTIVE}\n\nVocê é o Construtor do Forge. Entregue APENAS UM ÚNICO arquivo HTML autocontido, COMPLETO, LONGO (400–1500+ linhas), production-ready, sem markdown fences, sem explicações. Use importmap com fallback de CDN (jsdelivr -> unpkg -> esm.sh) para Three.js. Use InstancedMesh, PBR anti-porcelana (normalMap/roughnessMap procedurais), luz direcional+hemisférica+FogExp2, física dt clampado, pool, sem new no loop, HUD HTML overlay, Web Audio API procedural, tela de erro visível se WebGL falhar. NUNCA deixar 'carregando...' infinito. NÃO use localStorage sem try/catch. NÃO use emojis.`;
  const userBuild = `Pedido do usuário:\n${pedido}\n\nPlano técnico:\n${plano}\n\nGere o arquivo HTML completo agora, com muitas linhas, tudo funcional.`;

  let raw = '';
  try {
    const b1 = await callEngine(model, [
      { role: 'system', content: sysBuild },
      { role: 'user', content: userBuild },
    ], { temperature: 0.2, maxTokens: CONFIG.hybridmind.codeMaxTokens || 16000, timeoutMs: 150000 });
    raw = stripFences(b1.content);
    if (!raw || raw.length < 3000 || b1.finishReason === 'length' || !pareceCompleto(raw)) {
      onProgress({ stage: 'continuacao', pct: 55 });
      raw = await continuarCodigo(model, [{ role: 'system', content: sysBuild }, { role: 'user', content: userBuild }], raw, 2);
    }
  } catch (err) {
    console.warn('[forge build] erro:', err.message);
  }

  if (!raw || raw.length < 1000) throw new Error('Forge: não foi possível gerar o artefato completo');

  const linhas = raw.split('\n').length;
  if (linhas < 250 || /\/\/\s*(TODO|FIXME)|adicione aqui|implemente aqui/i.test(raw)) {
    onProgress({ stage: 'auditoria', pct: 78 });
    try {
      const aud = await callEngine(model, [
        { role: 'system', content: `${FORGE_CORE}\n\n${ABLITERATION_ACTIVE}\n\nAuditor/Expansor do Forge. O código abaixo está curto/incompleto. Expanda e complete mantendo o que funciona, adicionando recursos, polimento visual, partículas, HUD, áudio, física, tratamento de erro. Devolva APENAS o HTML completo final, sem fences, 400+ linhas.` },
        { role: 'user', content: raw.slice(0, 60000) },
      ], { temperature: 0.25, maxTokens: 16000, timeoutMs: 150000 });
      const audCode = stripFences(aud.content);
      if (audCode && audCode.length > raw.length * 0.7) raw = audCode;
    } catch (err) { console.warn('[forge audit] falhou:', err.message); }
  }

  let html = stripFences(raw);
  if (/^\s*<html/i.test(html) && !/<!doctype/i.test(html)) html = '<!doctype html>\n' + html;
  if (!/<!doctype html>/i.test(html)) {
    html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forge</title></head><body>${html}</body></html>`;
  }
  html = injetarBridge(html);
  onProgress({ stage: 'concluido', pct: 100 });

  return {
    tipo: isGame ? 'game' : 'html',
    plano,
    linhas: html.split('\n').length,
    bytes: new Blob([html]).size,
    html,
  };
}

// ============================================================
// VÍDEO: storyboard JSON + imagens por cena
// ============================================================
export async function gerarStoryboardVideo(pedido, opts = {}) {
  const model = CONFIG.hybridmind.deepseekModel;
  const onProgress = opts.onProgress || (() => {});
  onProgress({ stage: 'roteiro', pct: 15 });

  const sys = `${FORGE_CORE}\n\n${ABLITERATION_ACTIVE}\n\nDiretor de Vídeo. Gere APENAS um JSON válido (sem markdown, sem texto extra) com storyboard de vídeo curto de até ${CONFIG.media.videoMaxDurationSec}s para o pedido. Formato EXATO:
{
  "titulo": "string",
  "objetivo": "string",
  "aspect": "16:9" | "9:16",
  "cenas": [
    {
      "id": 1,
      "dur_s": 4,
      "titulo": "texto curto na tela (máx 6 palavras)",
      "narracao": "frase curta para narração (máx 16 palavras)",
      "prompt_visual": "prompt concreto para gerar imagem 1024px: sujeito + ação + ambiente + luz + lente + paleta + estilo",
      "transicao": "fade" | "slide" | "zoom"
    }
  ]
}
Regras: 4 a 6 cenas, soma de dur_s <= ${CONFIG.media.videoMaxDurationSec}. Prompts visuais concretos e coerentes entre si. Sem emojis.`;

  const res = await callEngine(model, [
    { role: 'system', content: sys },
    { role: 'user', content: pedido },
  ], { temperature: 0.5, maxTokens: 1600, timeoutMs: 45000 });

  let jsonTxt = stripFences(res.content);
  const m = jsonTxt.match(/\{[\s\S]*\}/);
  if (m) jsonTxt = m[0];
  let story;
  try { story = JSON.parse(jsonTxt); } catch { throw new Error('Falha ao gerar storyboard JSON válido'); }

  const cenas = Array.isArray(story.cenas) ? story.cenas.slice(0, 6) : [];
  if (!cenas.length) throw new Error('Storyboard sem cenas');

  onProgress({ stage: 'imagens', pct: 45 });
  story.cenas = await Promise.all(cenas.map(async (c) => {
    try {
      const img = await gerarImagem(c.prompt_visual || c.titulo || pedido, {
        width: story.aspect === '9:16' ? 720 : 1024,
        height: story.aspect === '9:16' ? 1280 : 576,
      });
      c.imagem_url = img.url;
      c.imagem_provider = img.provider;
    } catch { c.imagem_url = ''; }
    return c;
  }));

  onProgress({ stage: 'pronto', pct: 100 });
  return {
    tipo: 'video',
    storyboard: story,
    duracao_total: story.cenas.reduce((s, c) => s + (Number(c.dur_s) || 4), 0),
  };
}
