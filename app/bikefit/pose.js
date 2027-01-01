// BikeFit Lab: Gelenkerkennung mit MediaPipe Pose Landmarker (Google, Apache-2.0, Fassung 0.10.35, Dateien in vendor/).
// Läuft nur auf dem Gerät. Bewusst nicht Fassung 1.x: Die enthält eine Meldefunktion an Google.
const DIR = new URL('./vendor/', import.meta.url).href;
const SIZE = { 'pose_full.task': 9398198, 'vision_wasm_internal.wasm': 11153617 }; // Bytes, für die Anzeige beim Laden
let finder = null, clock = 0;

async function read(name, step) {
  const r = await fetch(DIR + name); if (!r.ok) throw new Error('load');
  if (!r.body?.getReader) { const b = new Uint8Array(await r.arrayBuffer()); step(b.length); return b; }
  const reader = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; step(value.length); }
  const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
// onStep(Anteil 0 bis 1). Beim ersten Mal rund 21 MB, danach liegen die Dateien auf dem Gerät.
export async function load(onStep = () => {}) {
  if (finder) return finder.setOptions({ runningMode: 'VIDEO' }); // vergisst das vorige Video
  if (typeof WebAssembly !== 'object') throw new Error('Dieser Browser ist zu alt für die Gelenkerkennung. Auf dem iPhone brauchst du mindestens iOS 16.4.');
  const total = Object.values(SIZE).reduce((a, b) => a + b, 0); let have = 0; const step = n => { have += n; onStep(Math.min(1, have / total)); };
  let lib, model;
  try { [lib, model] = await Promise.all([import('./vendor/vision.js'), read('pose_full.task', step), read('vision_wasm_internal.wasm', step)]); } catch { throw new Error('Die Gelenkerkennung lässt sich gerade nicht laden. Beim ersten Mal brauchst du Internet.'); }
  try {
    finder = await lib.PoseLandmarker.createFromOptions({ wasmLoaderPath: `${DIR}vision_wasm_internal.js`, wasmBinaryPath: `${DIR}vision_wasm_internal.wasm` }, { baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, runningMode: 'VIDEO', numPoses: 1 });
  } catch { throw new Error('Die Gelenkerkennung startet auf diesem Gerät nicht. Lade die App einmal neu. Auf dem iPhone brauchst du mindestens iOS 16.4.'); }
}
// Zeitstempel absichtlich eine Sekunde auseinander: Sonst glättet die KI selbst und hinkt der Bewegung hinterher. Geglättet wird in motion.js.
export const find = canvas => finder.detectForVideo(canvas, clock += 1000).landmarks[0];
export function close() { finder?.close(); finder = null; }

// ---------- Umriss des Körpers, nur für die Fläche von vorn ----------
// Eigene Instanz auf der Grafikeinheit: Auf dem Prozessor bricht MediaPipe 0.10.35 beim Umriss ab. Die Gelenke bleiben beim Prozessor, damit alle Messungen vergleichbar sind.
let cutter = null, ticks = 0;
export async function loadShape(onStep = () => {}) {
  if (cutter) return;
  let lib, model; const total = Object.values(SIZE).reduce((a, b) => a + b, 0); let have = 0; const step = n => { have += n; onStep(Math.min(1, have / total)); };
  try { [lib, model] = await Promise.all([import('./vendor/vision.js'), read('pose_full.task', step), read('vision_wasm_internal.wasm', step)]); } catch { throw new Error('Die Erkennung lässt sich gerade nicht laden.'); }
  try { cutter = await lib.PoseLandmarker.createFromOptions({ wasmLoaderPath: `${DIR}vision_wasm_internal.js`, wasmBinaryPath: `${DIR}vision_wasm_internal.wasm` }, { baseOptions: { modelAssetBuffer: model, delegate: 'GPU' }, runningMode: 'VIDEO', numPoses: 1, outputSegmentationMasks: true }); } catch { cutter = null; throw new Error('Auf diesem Gerät lässt sich der Umriss nicht berechnen. Die anderen Werte gelten weiter.'); }
}
// Anteil des Körpers am Bild und wie viele der Punkte (0 bis 1) im Umriss liegen. paint: Umriss zum Zeigen einfärben.
export function shape(canvas, points, paint) {
  const r = cutter.detectForVideo(canvas, ticks += 1000), m = r.segmentationMasks?.[0]; if (!m) return null;
  const a = m.getAsFloat32Array(), w = m.width, h = m.height; let n = 0, inside = 0; for (let i = 0; i < a.length; i++) if (a[i] > 0.5) n++;
  for (const [x, y] of points) if (a[Math.min(h - 1, Math.max(0, Math.round(y * h))) * w + Math.min(w - 1, Math.max(0, Math.round(x * w)))] > 0.5) inside++;
  paint?.(a, w, h); m.close(); return { share: n / a.length, inside };
}
export function closeShape() { cutter?.close(); cutter = null; }
