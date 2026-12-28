/* ====================================================================
   FitGram — clasificación de un resultado contra los baremos (baremos.mjs).
   Puro: recibe el perfil, no lo lee del estado.
   ==================================================================== */

import { NORMS, classifyPushups, classifySquats, classifyPlank, classifyPullups, classifyDips } from './baremos.mjs';

/** La categoría de `value` en la prueba `test` para `profile` ({ age, sex }); null si la prueba no tiene baremo. */
function clasificar(test, value, profile) {
  const { age, sex } = profile;
  if (test === 'pushup') return classifyPushups({ age, sex, reps: value });
  if (test === 'squat') return classifySquats({ age, sex, reps: value });
  if (test === 'pullup') return classifyPullups({ age, sex, reps: value });
  if (test === 'dip') return classifyDips({ age, sex, reps: value });
  if (test === 'plank') return classifyPlank({ age, sex, seconds: value });
  return null;   // plancha lateral y puente: sin baremo por edad y sexo
}

/** Notas de protocolo y advertencias de los baremos de una prueba. */
function normsFor(test) {
  const n = NORMS?.[test] || NORMS?.tests?.[test] || {};
  const notes = n.protocol || n.protocolNotes || n.notes || n.protocol_notes || [];
  const caveat = n.caveat || n.caveats || '';
  return { notes: Array.isArray(notes) ? notes : [String(notes)], caveat: Array.isArray(caveat) ? caveat.join(' ') : caveat };
}

export { clasificar, normsFor };
