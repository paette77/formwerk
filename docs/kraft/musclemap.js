// Muskelkarte: Figur von vorn und hinten, trainierte Muskeln einer Einheit eingefärbt.
// Orange = gearbeitet (je mehr Sätze, desto kräftiger), Blau = gedehnt. Daten aus MUSCLES (anims.js).
import { MUSCLES } from './anims.js';
import { MUSCLE_NAMES } from './anim.js';

// Sätze je Muskelgruppe (Endung 1/2 = nahes/fernes Bein bzw. Arm zählt für beide Seiten)
export function muscleLoad(items) {
  const work = {}, stretch = {};
  for (const it of items) {
    const m = MUSCLES[it.exId];
    const n = it.sets?.length || 0;
    if (!m || !n) continue;
    const keys = [...new Set((m.work || []).map((k) => k.replace(/[12]$/, '')))];
    for (const k of keys) { const t = m.stretch ? stretch : work; t[k] = (t[k] || 0) + n; }
  }
  return { work, stretch };
}

// Flächen auf der linken Körperhälfte, relativ zur Mitte des jeweiligen Motivs.
const shared = {
  delt: 'M-85 212Q-157 220 -157 307L-106 288Z',
  fore: 'M-175 409Q-207 442 -200 563L-168 566Q-134 475 -134 420Z',
  calf: 'M-105 816Q-143 878 -114 985L-108 1044H-80L-50 857L-63 824Z',
  gmed: 'M-94 515L-111 579L-80 561L-65 520Z',
};
const FRONT = {
  ...shared,
  bic: 'M-158 310Q-188 365 -168 405L-128 418L-103 293Z',
  chest: 'M-2 229L-77 217L-102 284L-98 325Q-44 348 -2 323Z',
  abs: 'M-2 329Q-46 351 -99 332L-82 410L-94 509L-2 533Z',
  hipflex: 'M-59 522L-79 570L-26 603L-9 541Z',
  quad: 'M-80 569Q-135 623 -102 758L-42 773L-13 682L-44 592Z',
  add: 'M-38 592L-13 673L-3 614Z',
};
const BACK = {
  ...shared,
  tri: FRONT.bic,
  back: 'M-2 183L-74 207L-107 280L-80 393L-2 429Z',
  lowback: 'M-2 434L-78 401L-92 507L-2 516Z',
  glute: 'M-2 524L-60 520L-77 566L-103 585Q-80 616 -2 602Z',
  ham: 'M-103 593Q-127 630 -108 765L-42 772L-16 617Z',
};
function figure(parts, load, max, label) {
  const x = parts === FRONT ? 235 : 682;
  const half = Object.entries(parts).map(([key, d]) => {
    const n = load.work[key];
    if (n) return `<path class="mm-w" opacity="${0.45 + 0.55 * n / max}" d="${d}"/>`;
    return load.stretch[key] ? `<path class="mm-s" d="${d}"/>` : '';
  }).join('');
  return `<figure class="mm-fig"><svg viewBox="${x-220} 0 440 1180" aria-hidden="true">
    <image href="kraft/atlas.png" width="1280" height="1280"/>
    <g transform="translate(${x} 0)" style="mix-blend-mode:hard-light"><g>${half}</g><g transform="scale(-1 1)">${half}</g></g>
  </svg><figcaption>${label}</figcaption></figure>`;
}

// compact = nur Figuren (z. B. im Plan), sonst mit Liste der Muskelgruppen und Sätze
export function muscleMapHtml(items, { compact = false } = {}) {
  const load = muscleLoad(items);
  const workKeys = Object.keys(load.work).sort((a, b) => load.work[b] - load.work[a]);
  const stKeys = Object.keys(load.stretch).filter((k) => !load.work[k]);
  if (!workKeys.length && !stKeys.length) return '';
  const max = Math.max(1, ...Object.values(load.work));
  const figs = `<div class="mm-figs">${figure(FRONT, load, max, 'vorn')}${figure(BACK, load, max, 'hinten')}</div>`;
  if (compact) return `<div class="mm compact" role="img" aria-label="Trainierte Muskeln: ${workKeys.map((k) => MUSCLE_NAMES[k]).join(', ')}">${figs}</div>`;
  return `<div class="mm">${figs}
    <ul class="mm-list small">
      ${workKeys.map((k) => `<li><span class="dot mus" style="opacity:${(0.45 + 0.55 * Math.min(1, load.work[k] / max)).toFixed(2)}"></span><span>${MUSCLE_NAMES[k]}</span><span class="muted">${load.work[k]} ${load.work[k] === 1 ? 'Satz' : 'Sätze'}</span></li>`).join('')}
      ${stKeys.length ? `<li><span class="dot mus-st"></span><span class="mm-wide">Gedehnt: ${stKeys.map((k) => MUSCLE_NAMES[k]).join(', ')}</span></li>` : ''}
    </ul></div>`;
}
