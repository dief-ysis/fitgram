// FitGram v0 — baremos y clasificación para edades de 18 a 30 años (ampliado desde 18–21 con fitgram-v1 de José).
// Push-ups: CSEP/ACSM · Squats: ACE (Mackenzie 2005) · Plank: Strand et al. (2014).
// Cada tabla vale solo con su propio protocolo (ver NORMS[test].protocol).
//
// Las tablas están en nucleo/src/baremos.json y la clasificación en nucleo/src/baremos.rs
// (núcleo en Rust). ⚖️ Cambiar una tabla o el rango de edad lo decide el equipo de
// ciencias del deporte, no el código.

import { llamar } from './nucleo.mjs';

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

const DATOS = llamar('baremos.datos');

/**
 * Datos de baremos congelados, notas de protocolo, advertencias y fuentes.
 * `mins` = puntaje mínimo de cada categoría desde la segunda en adelante (la categoría 0 parte en 0).
 * @type {Readonly<Record<'pushup'|'squat'|'plank'|'pullup'|'dip', object>>}
 */
const NORMS = deepFreeze(DATOS.NORMS);

/** Edades que cubren los baremos: 18 a 30 (José, fitgram-v1, 26-nov-2026). */
const AGE_RANGE = Object.freeze(DATOS.AGE_RANGE);

const b = (f) => (...args) => llamar(`baremos.${f}`, ...args.map((a) => a ?? null));

/** True si los baremos cubren esa edad. Única fuente de verdad del rango. */
const coversAge = b('coversAge');
/** Banda CSEP/ACSM: 18–19 → '15–19', 20–29 → '20–29', 30 → '30–39'; null fuera de rango. */
const ageBandPushups = b('ageBandPushups');
/** Banda ACE de sentadillas: 18–25 → '18–25', 26–30 → '26–35'. */
const ageBandSquats = b('ageBandSquats');
/** Flexiones (máximo consecutivo, CSEP; hombres en punta de pies, mujeres de rodillas). @param {{age, sex, reps}} p */
const classifyPushups = b('classifyPushups');
/** Sentadillas sin carga (ACE). Todo resultado lleva 'questionable_source'. @param {{age, sex, reps}} p */
const classifySquats = b('classifySquats');
/** Percentil de un tiempo de plancha por interpolación entre deciles: {percentile, extrapolated}. */
const plankPercentile = b('plankPercentile');
/** Plancha en antebrazos (Strand et al. 2014). @param {{age, sex, seconds}} p */
const classifyPlank = b('classifyPlank');
/** Dominadas: China 2014 / USMC / Thomas 2020. @param {{age, sex, reps}} p */
const classifyPullups = b('classifyPullups');
/** Fondos en paralelas: Thomas 2020 (hombres); mujeres sin baremo. @param {{age, sex, reps}} p */
const classifyDips = b('classifyDips');
/** Índice FitGram exploratorio: promedio de las posiciones disponibles (0–100). */
const fitnessProfile = (partes = {}) => llamar('baremos.fitnessProfile', partes ?? {});

export { NORMS, AGE_RANGE, coversAge, ageBandPushups, ageBandSquats, classifyPushups, classifyPullups, classifyDips, classifySquats, plankPercentile, classifyPlank, fitnessProfile };
