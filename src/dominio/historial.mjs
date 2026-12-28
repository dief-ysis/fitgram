/* ====================================================================
   FitGram v0 — historial de evaluaciones.

   El resto de la app guardaba un solo resultado por prueba y lo
   sobreescribia al repetirla, asi que no habia con que comparar. Aqui vive
   la serie: cada prueba es una lista de resultados ordenada por fecha.

   La logica vive en el nucleo en Rust (nucleo/src/historial.rs). Aqui
   queda la misma API de siempre; solo toCSV calcula en JS las descripciones,
   porque recibe una funcion.

   Vocabulario:
     resultado  una corrida guardada: { value, date, invalid, profile, ... }
     serie      todos los resultados de una prueba, del mas viejo al mas nuevo
     historial  { pushup: serie, squat: serie, plank: serie }
     vuelta     la n-esima vez que se hace cada prueba; la vuelta 1 es la
                primera evaluacion completa, la 2 la de las 4 semanas siguientes
   ==================================================================== */

import { llamar } from './nucleo.mjs';

const { MAX_PER_TEST, CYCLE_DAYS } = llamar('historial.constantes');
const h = (f) => (...args) => llamar(`historial.${f}`, ...args.map((a) => a ?? null));

const emptyHistory = h('emptyHistory');
/** Normaliza: descarta inválidos, ordena por fecha, corta en el tope y deja el log solo en la última entrada. */
const trim = h('trim');
const latestOf = h('latestOf');
/** El ultimo resultado de cada prueba, con la forma que el resto de la app ya espera. */
const latestMap = h('latestMap');
/** Lee lo guardado en el telefono, venga de la version con serie o de la que guardaba un solo resultado. */
const migrateStore = h('migrateStore');
/** Agrega un resultado sin tocar el historial que recibe. */
const pushResult = h('pushResult');
const bestOf = h('bestOf');
/** Lo que cambio entre la ultima medicion y la anterior; null la primera vez. */
const deltaOf = h('deltaOf');
/** Por qué dos mediciones no se pueden comparar ('protocolo' | 'reglas'), o null. */
const noComparable = h('noComparable');
/** Las evaluaciones agrupadas: la vuelta n toma la n-esima medicion de cada prueba. */
const roundsOf = h('roundsOf');
/** Cuanto falta (o hace cuanto se paso) para la siguiente evaluacion. */
const dueInfo = (history, order, now = new Date()) => llamar('historial.dueInfo', history ?? null, order, now.getTime());
/** Una linea en castellano con el cambio. Sin adjetivos: el numero y los dias. */
const deltaText = h('deltaText');
/** Puntos para el grafico de una prueba: x repartido parejo, y segun el valor. */
const sparkPoints = h('sparkPoints');
/** Quita una medición (por prueba y fecha exacta). Devuelve un historial nuevo. */
const removeResult = h('removeResult');

/**
 * El historial personal en CSV (separador ;, coma decimal: Excel en Chile).
 * `describe(test, r)` entrega { categoria, tabla, banda, unidad } (lo pone la app,
 * que es la que sabe clasificar).
 */
function toCSV(history, order, describe = () => ({})) {
  const desc = {};
  for (const t of order) desc[t] = (history?.[t] || []).map((r) => describe(t, r) || {});
  return llamar('historial.toCSV', history ?? null, order, desc);
}

export { removeResult, toCSV, noComparable, MAX_PER_TEST, CYCLE_DAYS, emptyHistory, trim, latestOf, latestMap,
  migrateStore, pushResult, bestOf, deltaOf, roundsOf, dueInfo, deltaText, sparkPoints };
