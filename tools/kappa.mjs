#!/usr/bin/env node
// Nivel B de la validación (protocolo de validación, sección 5): repetición por repetición.
// Lee la planilla que exporta la app (Validación → «Planilla por repetición»), ya completada por los
// evaluadores, y calcula:
//   - kappa de Cohen entre los dos evaluadores, y entre la app y cada uno;
//   - kappa de la app contra el consenso (los intentos en que los dos evaluadores coinciden);
//   - sensibilidad y especificidad de las descartadas: ¿la app descarta las mal hechas?, ¿descarta bien
//     hechas por error?;
//   - intentos que la app no registró (filas agregadas por un evaluador con «app» vacía).
// Uso: node tools/kappa.mjs planilla.csv
// Separador ; (o , si viene de otra planilla). Valores: «válida» / «no válida» (también sí/no, 1/0, v/nv).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** «válida» → true, «no válida» → false, vacío o desconocido → null. */
function marca(v) {
  const s = String(v ?? '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (!s) return null;
  if (['valida', 'v', 'si', '1', 'ok', 'true'].includes(s)) return true;
  if (['no valida', 'no', 'nv', '0', 'invalida', 'false', 'x'].includes(s)) return false;
  return null;
}

/** Separa una línea CSV respetando las comillas. */
function celdas(linea, sep) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i];
    if (q) {
      if (c === '"' && linea[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}

/** Filas de la planilla: {participante, prueba, intento, e1, e2, app} con las marcas como true/false/null. */
function leerPlanilla(texto) {
  const lineas = texto.replace(/^\ufeff/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lineas.length) return [];
  const sep = lineas[0].includes(';') ? ';' : ',';
  const cab = celdas(lineas[0], sep).map((h) => h.trim().toLowerCase());
  const col = (n) => cab.indexOf(n);
  for (const n of ['participante', 'prueba', 'evaluador1', 'evaluador2', 'app']) {
    if (col(n) < 0) throw new Error(`La planilla no tiene la columna «${n}».`);
  }
  return lineas.slice(1).map((l) => {
    const c = celdas(l, sep);
    return { participante: c[col('participante')]?.trim(), prueba: c[col('prueba')]?.trim(),
      intento: c[col('intento')]?.trim() ?? '', e1: marca(c[col('evaluador1')]), e2: marca(c[col('evaluador2')]),
      app: marca(c[col('app')]) };
  });
}

/**
 * Kappa de Cohen de dos listas de marcas (pares completos). Con su error estándar aproximado
 * (Cohen, 1960) e intervalo del 95 %. null si no hay pares.
 */
function kappa(a, b) {
  const pares = a.map((x, i) => [x, b[i]]).filter(([x, y]) => x != null && y != null);
  const n = pares.length;
  if (!n) return null;
  const acuerdo = pares.filter(([x, y]) => x === y).length / n;
  const pa = pares.filter(([x]) => x).length / n, pb = pares.filter(([, y]) => y).length / n;
  const azar = pa * pb + (1 - pa) * (1 - pb);
  if (azar >= 1) return { n, acuerdo, kappa: acuerdo === 1 ? 1 : null, ic: null, nota: 'todas las marcas iguales: el kappa no se puede calcular' };
  const k = (acuerdo - azar) / (1 - azar);
  const se = Math.sqrt(acuerdo * (1 - acuerdo) / (n * (1 - azar) ** 2));
  return { n, acuerdo, kappa: k, ic: [k - 1.96 * se, k + 1.96 * se], nota: null };
}

/**
 * ¿La app descarta las que hay que descartar? Positivo = «no válida» según el consenso de los evaluadores.
 * Sensibilidad: de las mal hechas, cuántas descartó. Especificidad: de las bien hechas, cuántas aceptó.
 */
function descartes(filas) {
  const con = filas.filter((f) => f.e1 != null && f.e1 === f.e2 && f.app != null);
  const malas = con.filter((f) => f.e1 === false), buenas = con.filter((f) => f.e1 === true);
  const frac = (xs, ok) => (xs.length ? xs.filter(ok).length / xs.length : null);
  return { malas: malas.length, buenas: buenas.length,
    sensibilidad: frac(malas, (f) => f.app === false), especificidad: frac(buenas, (f) => f.app === true) };
}

/** Todo el análisis de un grupo de filas. */
function analizar(filas) {
  const consenso = filas.map((f) => (f.e1 != null && f.e1 === f.e2 ? f.e1 : null));
  return {
    intentos: filas.length,
    noRegistradas: filas.filter((f) => f.app == null && (f.e1 != null || f.e2 != null)).length,
    evaluadores: kappa(filas.map((f) => f.e1), filas.map((f) => f.e2)),
    appE1: kappa(filas.map((f) => f.app), filas.map((f) => f.e1)),
    appE2: kappa(filas.map((f) => f.app), filas.map((f) => f.e2)),
    appConsenso: kappa(filas.map((f) => f.app), consenso),
    descartes: descartes(filas),
  };
}

/** Análisis total y por prueba. */
function informe(filas) {
  const pruebas = [...new Set(filas.map((f) => f.prueba))].sort();
  return { total: analizar(filas), porPrueba: Object.fromEntries(pruebas.map((p) => [p, analizar(filas.filter((f) => f.prueba === p))])) };
}

const num = (v, d = 2) => (v == null ? '—' : v.toFixed(d).replace('.', ','));
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)} %`);
function lineaKappa(nombre, k) {
  if (!k) return `  ${nombre}: sin pares completos`;
  const ic = k.ic ? ` (IC 95 % ${num(k.ic[0])} a ${num(k.ic[1])})` : '';
  return `  ${nombre}: kappa ${num(k.kappa)}${ic}, acuerdo ${pct(k.acuerdo)}, n = ${k.n}${k.nota ? ` — ${k.nota}` : ''}`;
}
function texto(nombre, a) {
  const d = a.descartes;
  return [`${nombre} · ${a.intentos} intentos${a.noRegistradas ? ` · ${a.noRegistradas} que la app no registró` : ''}`,
    lineaKappa('Evaluador 1 vs evaluador 2', a.evaluadores),
    lineaKappa('App vs evaluador 1', a.appE1),
    lineaKappa('App vs evaluador 2', a.appE2),
    lineaKappa('App vs consenso', a.appConsenso),
    `  Descartes (contra el consenso): sensibilidad ${pct(d.sensibilidad)} de ${d.malas} mal hechas, especificidad ${pct(d.especificidad)} de ${d.buenas} bien hechas`,
  ].join('\n');
}

export { marca, leerPlanilla, kappa, descartes, analizar, informe };

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ruta = process.argv[2];
  if (!ruta) { console.error('Uso: node tools/kappa.mjs planilla.csv'); process.exit(1); }
  const inf = informe(leerPlanilla(readFileSync(ruta, 'utf8')));
  console.log(texto('Todas las pruebas', inf.total));
  for (const [p, a] of Object.entries(inf.porPrueba)) console.log('\n' + texto(p, a));
  console.log('\nCriterio propuesto (⚖️ lo fija José): kappa ≥ 0,80, «casi perfecto» según Landis y Koch (1977).');
}
