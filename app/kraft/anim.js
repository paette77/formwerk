// Feste Übungspaare mit denselben Muskelgruppen wie in der Auswertung.
import { MUSCLES } from './anims.js';
import { byId } from './data.js';

export const MUSCLE_NAMES = {
  quad: 'Oberschenkel vorn', ham: 'Oberschenkel hinten', glute: 'Gesäß', gmed: 'Hüfte seitlich', add: 'Adduktoren',
  calf: 'Wade', abs: 'Bauch & Rumpf', lowback: 'unterer Rücken', chest: 'Brust', back: 'Rücken', delt: 'Schulter',
  bic: 'Bizeps', tri: 'Trizeps', fore: 'Unterarm & Griff', hipflex: 'Hüftbeuger',
};

const positions = {
  calf_sl: ['Ferse tief', 'Ferse hoch'],
  calf_weighted: ['Fersen unten', 'Fersen hoch'],
  soleus: ['Fersen unten', 'Fersen hoch'],
  calf_machine: ['Fersen tief', 'Fersen hoch'],
  plank: ['Start', 'Halten'], hollow: ['Start', 'Halten'],
  side_plank: ['Start', 'Halten'], copenhagen: ['Start', 'Halten'],
  sl_balance: ['Stand', 'Balance'], cat_cow: ['Katze', 'Kuh'],
  ytw: ['Y', 'T', 'W'], suitcase: ['Schritt 1', 'Schritt 2']
};

export function mountAnim(box, exId, opts = {}) {
  box.replaceChildren();
  const group = MUSCLES[exId], ex = byId[exId];
  if (!group || !ex) return;
  const steps = positions[exId] || ['Start', 'Ende'];
  const figure = document.createElement('figure');
  figure.className = 'exercise-pair';
  const img = document.createElement('img');
  img.className = 'ex-photo';
  img.alt = ex.name + ' · ' + steps.join(' → ');
  img.decoding = 'async';
  img.src = new URL('bilder/' + exId + '.webp', import.meta.url).href;
  const label = document.createElement('figcaption');
  for (const text of steps) {
    const span = document.createElement('span');
    span.textContent = text;
    label.append(span);
  }
  figure.append(img, label);
  box.append(figure);
  if (opts.legend === false) return;
  const names = new Set(group.work.map(k => MUSCLE_NAMES[k.replace(/[12]$/, '')]));
  const cap = document.createElement('p'), dot = document.createElement('span');
  cap.className = 'anim-legend small';
  dot.className = group.stretch ? 'dot mus-st' : 'dot mus';
  cap.append(dot, (group.stretch ? 'Dehnt: ' : 'Arbeitet: ') + [...names].join(', '));
  box.append(cap);
}
