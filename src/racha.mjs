/* ====================================================================
   FitGram — racha de días seguidos jugando (8-dic-2026).
   Las fechas son textos 'AAAA-MM-DD' en hora local. No se usa Date con esos
   textos, porque los interpreta en UTC y en Chile se corre un día.
   ==================================================================== */

/** Número de día absoluto (días desde una época fija) para una fecha civil. */
function diaNumero(txt) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(txt || '');
  if (!m) return null;
  let a = +m[1], mes = +m[2];
  const d = +m[3];
  if (mes < 1 || mes > 12 || d < 1 || d > 31) return null;
  // Algoritmo de días civiles (H. Hinnant): exacto con años bisiestos.
  a -= mes <= 2 ? 1 : 0;
  const era = Math.floor(a / 400);
  const ae = a - era * 400;
  const dda = Math.floor((153 * (mes + (mes > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const dde = ae * 365 + Math.floor(ae / 4) - Math.floor(ae / 100) + dda;
  return era * 146097 + dde;
}

/**
 * Días seguidos jugados que terminan hoy o ayer (si fue ayer, la racha sigue viva).
 * @param {string[]} fechas días jugados, con repetidos o desordenados
 * @param {string} hoy
 */
function racha(fechas, hoy) {
  const h = diaNumero(hoy);
  if (h == null) return 0;
  const dias = new Set((fechas || []).map(diaNumero).filter((n) => n != null && n <= h));
  let d = dias.has(h) ? h : h - 1;
  let n = 0;
  while (dias.has(d)) { n++; d--; }
  return n;
}

/** 'AAAA-MM-DD' de una fecha en hora local. */
function fechaLocal(fecha = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())}`;
}

/**
 * Lo que muestra la tarjeta «Juego de hoy».
 * @returns {{racha:number, jugoHoy:boolean, titulo:string, detalle:string}}
 */
function estadoDelDia(fechas, hoy) {
  const n = racha(fechas, hoy);
  const jugoHoy = (fechas || []).includes(hoy);
  if (jugoHoy) {
    return { racha: n, jugoHoy, titulo: n >= 2 ? `🔥 ${n} días seguidos` : 'Jugaste hoy ✓',
      detalle: 'Listo por hoy. Puedes jugar otra vez si quieres.' };
  }
  if (n > 0) {
    return { racha: n, jugoHoy, titulo: `🔥 Racha de ${n} ${n === 1 ? 'día' : 'días'}`,
      detalle: 'Juega hoy para no cortarla.' };
  }
  return { racha: 0, jugoHoy, titulo: 'Juego de hoy', detalle: 'Unos minutos con sentadillas, flexiones o press. Empieza tu racha.' };
}

/**
 * Cuándo toca la evaluación con tablas (periódica, no diaria). Recibe lo que da Hist.dueInfo.
 * @returns {{toca:boolean, texto:string}}
 */
function avisoEvaluacion(info) {
  if (!info || info.sinceDays == null) return { toca: true, texto: 'Todavía no te evalúas. Son 3 pruebas, unos 10 minutos.' };
  if (info.due) return { toca: true, texto: `Te toca evaluarte: tu última evaluación fue hace ${info.sinceDays} días.` };
  const d = info.daysLeft;
  return { toca: false, texto: `Próxima evaluación en ${d} ${d === 1 ? 'día' : 'días'}. Mientras, entrena con el juego.` };
}

export { racha, diaNumero, fechaLocal, estadoDelDia, avisoEvaluacion };
