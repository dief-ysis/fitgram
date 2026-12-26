/* ====================================================================
   FitGram — racha de días seguidos jugando (8-dic-2026).
   Las fechas son textos 'AAAA-MM-DD' en hora local. No se usa Date con esos
   textos, porque los interpreta en UTC y en Chile se corre un día.
   ==================================================================== */

import { llamar } from './nucleo.mjs';

// La lógica vive en el núcleo en Rust (nucleo/src/racha.rs). Aquí queda solo
// lo que depende del navegador: la fecha local.

/** Número de día absoluto (días desde una época fija) para una fecha civil. */
const diaNumero = (txt) => llamar('racha.diaNumero', txt ?? null);

/** Días seguidos jugados que terminan hoy o ayer (si fue ayer, la racha sigue viva). */
const racha = (fechas, hoy) => llamar('racha.racha', fechas ?? null, hoy ?? null);

/** 'AAAA-MM-DD' de una fecha en hora local. */
function fechaLocal(fecha = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())}`;
}

/** Lo que muestra la tarjeta «Juego de hoy»: {racha, jugoHoy, titulo, detalle}. */
const estadoDelDia = (fechas, hoy) => llamar('racha.estadoDelDia', fechas ?? null, hoy ?? null);

/** Cuándo toca la evaluación con tablas. Recibe lo que da Hist.dueInfo: {toca, texto}. */
const avisoEvaluacion = (info) => llamar('racha.avisoEvaluacion', info ?? null);

export { racha, diaNumero, fechaLocal, estadoDelDia, avisoEvaluacion };
