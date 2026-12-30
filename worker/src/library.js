// Eigene Einheiten und Trainingsbibliothek (seit 1.18). Reine Funktionen.
import { SPORTS } from './model.js';
import { isObj, numIn, text } from './input.js';
import { cleanExercises, cleanSteps, stepTotals } from './session.js';

export const MAX_UNITS = 300;

// Inhalt aus dem Baukasten. Dauer und Distanz folgen dem Ablauf, wenn er vollständig ist, sonst gilt die eigene Angabe.
// Ohne bekannte Sportart: null. Eine Übung kennt der Server nur mit Kennung, Namen kommen aus der Datenbank.
export function cleanUnit(b, find, zones = null) {
  if (!isObj(b) || !SPORTS.includes(b.sport)) return null;
  const strength = b.sport === 'strength', steps = strength || b.sport === 'other' ? [] : cleanSteps(b.steps, b.sport, zones);
  const exercises = strength ? cleanExercises(b.exercises, b.sport, find) : [], sum = stepTotals(steps);
  return {
    sport: b.sport, name: text(b.name, 80), note: text(b.note, 500),
    dur: Math.round(numIn(sum.dur ?? b.dur, 0, 86400) ?? 0), dist: Math.round(numIn(sum.dist ?? b.dist, 0, 1_000_000) ?? 0),
    ...(steps.length ? { steps } : {}), ...(exercises.length ? { exercises } : {}),
  };
}

// Eine geplante Einheit für die Bibliothek: nur der Inhalt. Tag, Anpassungen und der Grund einer Übung (er kann Beschwerden nennen) bleiben draußen.
export function fromPlan(p) {
  return {
    sport: p.sport, name: p.name || '', note: p.note || '', dur: p.dur || 0, dist: p.dist || 0,
    ...(p.steps?.length ? { steps: p.steps } : {}), ...(p.exercises?.length ? { exercises: p.exercises.map(({ why, ...e }) => e) } : {}),
  };
}

const content = ({ sport, name, note, dur, dist, steps = [], exercises = [] }) => JSON.stringify([sport, name, note, dur, dist, steps, exercises]);
export const sameUnit = (a, b) => content(a) === content(b);
