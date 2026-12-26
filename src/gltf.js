import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// Muat GLB; bila ditolak (mis. artifact publik tidak menyajikan .glb), pakai salinan base64 "<nama>_glb.json".
export async function loadGLTF(url, onProgress) {
  const loader = new GLTFLoader();
  try {
    return await loader.loadAsync(url, e => onProgress && e.total && onProgress(e.loaded / e.total));
  } catch (err) {
    const r = await fetch(url.replace(/\.glb$/, '_glb.json'));
    if (!r.ok) throw err;
    const total = +r.headers.get('content-length') || 0, reader = r.body.getReader(), parts = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value); got += value.length;
      if (onProgress && total) onProgress(Math.min(1, got / total));
    }
    const text = new TextDecoder().decode(await new Blob(parts).arrayBuffer());
    const s = atob(JSON.parse(text).glb), bin = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bin[i] = s.charCodeAt(i);
    return await loader.parseAsync(bin.buffer, '');
  }
}
