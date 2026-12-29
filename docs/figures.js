// Ausschnitte im 1280er Koordinatensystem des gemeinsamen Motivbogens.
const run = [56, 38, 515, 555], ride = [647, 70, 613, 510];
export const FIGURE = {
  run: [run], ride: [ride], swim: [[8, 805, 627, 209]],
  strength: [[696, 620, 530, 655]], multi: [ride, run],
};

let sheet;
export function loadFigures() {
  if (!sheet) {
    const img = new Image();
    img.src = new URL('./athletes.png', import.meta.url).href;
    sheet = img.decode().then(() => img).catch(() => { sheet = null; return null; });
  }
  return sheet;
}

export function watermark(c, img, sport, top, bottom, route) {
  const motifs = FIGURE[sport], H = bottom - top, W = c.canvas.width;
  if (!img || !motifs || H < 100) return;
  const k = img.width / 1280;
  c.save();
  c.globalCompositeOperation = 'screen';
  c.globalAlpha = route ? 0.32 : 0.56;
  motifs.forEach(([x, y, w, h], i) => {
    const pair = motifs.length === 2;
    const s = Math.min(W * (pair ? (i ? .45 : .57) : .93) / w, H * (pair ? .68 : 1) / h);
    const left = pair ? (i ? W * .96 - w*s : W * .04) : (W - w*s)/2;
    const dy = (H - h*s) * (pair ? i : .5);
    c.drawImage(img, x*k, y*k, w*k, h*k, left, top + dy, w*s, h*s);
  });
  c.restore();
}
