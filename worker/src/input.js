// Hilfen zum Prüfen von Eingaben.
export class BadRequest extends Error {}
export const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
export const text = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
export const numIn = (v, lo, hi) => {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
export const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
// Leer ist erlaubt (null). Ein Wert außerhalb der Grenzen wird abgelehnt statt still verworfen.
export function optional(v, lo, hi, label) {
  if (v === null || v === undefined || v === '') return null;
  const n = numIn(v, lo, hi);
  if (n === null) throw new BadRequest(`${label}: Dieser Wert ist nicht möglich.`);
  return n;
}
