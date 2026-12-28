/* ====================================================================
   FitGram — datos de demostración (tres evaluaciones de ejemplo).
   ==================================================================== */

import * as Hist from '../dominio/historial.mjs';
import { ORDER } from '../dominio/pruebas.mjs';
import { S } from './contexto.mjs';

const DEMO_SERIES = { pushup: [18, 24, 29], squat: [26, 33, 41], plank: [38, 52, 61.5] };

function demoHistory(now = Date.now()) {
  const h = Hist.emptyHistory(ORDER);
  for (const t of ORDER) {
    const vals = DEMO_SERIES[t] || [];
    h[t] = vals.map((v, i) => ({
      value: v,
      invalid: t === 'plank' ? 0 : 3 - i,
      endReason: 'manual',
      mode: 'demo',
      demo: true,
      date: new Date(now - (vals.length - 1 - i) * Hist.CYCLE_DAYS * 86400000).toISOString(),
      profile: { age: S.profile.age || 20, sex: S.profile.sex || 'M' },
    }));
  }
  return Hist.trim(h, ORDER);
}

/** True si lo guardado viene del sembrador y no de pruebas reales. */
function hasDemoData() {
  return ORDER.some((t) => (S.history?.[t] || []).some((r) => r.demo));
}

const DEMO_WARN = 'Datos de demostración: tres evaluaciones de ejemplo, no mediciones tuyas. Bórralas con «Borrar mis datos de este teléfono» antes de usar la app en serio.';

export { DEMO_SERIES, demoHistory, hasDemoData, DEMO_WARN };
