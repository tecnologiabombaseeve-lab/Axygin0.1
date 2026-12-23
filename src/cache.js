const gddCache = new Map();
const audioCache = new Map();

function hash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0;
  return String(h);
}

export function normalizarPedido(p = '') {
  return String(p).toLowerCase().replace(/[^\w\s]/g, '').replace(/\s+/g, ' ').trim();
}
export function getCachedGDD(p) { return gddCache.get(hash(normalizarPedido(p))) || null; }
export function setCachedGDD(p, v) { gddCache.set(hash(normalizarPedido(p)), v); }
export function getCachedAudio(p) { return audioCache.get(hash(p)) || null; }
export function setCachedAudio(p, v) { audioCache.set(hash(p), v); }
