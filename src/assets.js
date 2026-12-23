import { CONFIG } from './config.js';
const cache = new Map();

async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function polyHavenModels(query) {
  const list = await fetchJSON('https://api.polyhaven.com/assets?t=models');
  const q = String(query || '').toLowerCase();
  const hits = Object.values(list)
    .filter(a => a.name?.toLowerCase().includes(q) || (a.tags || []).some(t => t.toLowerCase().includes(q)))
    .slice(0, 2);
  const out = [];
  for (const hit of hits) {
    try {
      const files = await fetchJSON(`https://api.polyhaven.com/files/${hit.id}`);
      const glb = files?.gltf?.['1k']?.gltf?.url || files?.gltf?.['2k']?.gltf?.url;
      if (glb) out.push({ id: hit.id, name: hit.name, url: glb, source: 'polyhaven', license: 'CC0' });
    } catch {}
  }
  return out;
}

async function polyHavenTextures(query) {
  const list = await fetchJSON('https://api.polyhaven.com/assets?t=textures');
  const q = String(query || '').toLowerCase();
  const hits = Object.values(list)
    .filter(a => a.name?.toLowerCase().includes(q) || (a.tags || []).some(t => t.toLowerCase().includes(q)))
    .slice(0, 2);
  const out = [];
  for (const hit of hits) {
    try {
      const files = await fetchJSON(`https://api.polyhaven.com/files/${hit.id}`);
      const diff = files?.Diffuse?.['1k']?.jpg?.url;
      const rough = files?.Rough?.['1k']?.jpg?.url;
      const nor = files?.nor_gl?.['1k']?.jpg?.url;
      if (diff || rough || nor) {
        out.push({ id: hit.id, name: hit.name, diffuse: diff || null, roughness: rough || null, normal: nor || null, source: 'polyhaven', license: 'CC0' });
      }
    } catch {}
  }
  return out;
}

export async function resolverAssets(manifestAssets) {
  if (!manifestAssets) return { models: [], textures: [] };
  const key = JSON.stringify(manifestAssets);
  if (cache.has(key)) return cache.get(key);

  const models = [];
  const textures = [];

  for (const m of (manifestAssets.models || []).slice(0, CONFIG.assets.maxModelsPerRequest)) {
    try {
      const q = m.query || m.id || '';
      const found = CONFIG.assets.enablePolyHaven ? await polyHavenModels(q) : [];
      models.push(...found);
    } catch {}
  }

  for (const t of (manifestAssets.textures || []).slice(0, CONFIG.assets.maxTexturesPerRequest)) {
    try {
      const q = t.query || t.id || '';
      const found = CONFIG.assets.enablePolyHaven ? await polyHavenTextures(q) : [];
      textures.push(...found);
    } catch {}
  }

  const out = { models, textures };
  cache.set(key, out);
  return out;
}
