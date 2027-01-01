// BikeFit Lab (seit 1.43): Kamera öffnen und aufnehmen. Bild und Aufnahme bleiben im Arbeitsspeicher, Ton wird nie aufgenommen.
export const able = () => !!navigator.mediaDevices?.getUserMedia;
// facing: 'environment' (hinten) oder 'user' (vorn). Gibt { video, facing, stop, record } zurück.
export async function open(facing = 'environment') {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } } });
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, autoplay: true, srcObject: stream }), stop = () => { stream.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  video.setAttribute('playsinline', ''); video.setAttribute('muted', ''); video.setAttribute('aria-label', 'Bild deiner Kamera');
  try {
    await new Promise((ok, no) => { const timer = setTimeout(() => no(new Error('timeout')), 15000); video.onloadedmetadata = () => { clearTimeout(timer); ok(); }; }); video.play().catch(() => {});
  } catch (e) { stop(); throw e; }
  return { video, facing, stop, track: stream.getVideoTracks()[0], record: () => record(stream) };
}
function record(stream) {
  if (typeof MediaRecorder !== 'function') throw new Error('Dieser Browser kann nicht aufnehmen. Nimm das Video mit der Kamera-App auf und wähle es aus.');
  const type = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)), parts = [], r = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 8e6 });
  const done = new Promise((ok, no) => { r.ondataavailable = e => { if (e.data.size) parts.push(e.data); }; r.onstop = () => (parts.length ? ok(new Blob(parts, { type: r.mimeType || type })) : no(new Error('Die Aufnahme ist leer. Versuch es noch einmal.'))); r.onerror = () => no(new Error('Die Aufnahme ist abgebrochen. Versuch es noch einmal.')); });
  done.catch(() => {}); r.start(1000); return { done, stop: () => { if (r.state !== 'inactive') r.stop(); } };
}
export function reason(e) {
  if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') return 'Die App darf die Kamera nicht benutzen. Erlaube sie in den Einstellungen des Browsers oder Handys. Oder nimm das Video mit der Kamera-App auf und wähle es aus.';
  if (e?.name === 'NotFoundError' || e?.name === 'OverconstrainedError') return 'Hier ist keine Kamera zu finden.';
  if (e?.name === 'NotReadableError') return 'Die Kamera wird gerade von einer anderen App benutzt.';
  return 'Die Kamera lässt sich gerade nicht öffnen.';
}
