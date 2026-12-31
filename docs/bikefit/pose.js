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
