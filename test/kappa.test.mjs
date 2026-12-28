// Planilla por repetición y kappa de Cohen (protocolo de validación, sección 5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kappa, leerPlanilla, informe, marca } from '../tools/kappa.mjs';
import { toRepCSV, runFromResult } from '../src/dominio/validation.mjs';

test('kappa: el ejemplo de libro', () => {
  // 50 pares: 20 sí-sí, 5 sí-no, 10 no-sí, 15 no-no → po 0,70, pe 0,50, kappa 0,40.
  const a = [], b = [];
  const add = (x, y, n) => { for (let i = 0; i < n; i++) { a.push(x); b.push(y); } };
  add(true, true, 20); add(true, false, 5); add(false, true, 10); add(false, false, 15);
  const k = kappa(a, b);
  assert.equal(k.n, 50);
  assert.ok(Math.abs(k.acuerdo - 0.7) < 1e-12);
  assert.ok(Math.abs(k.kappa - 0.4) < 1e-12);
  assert.ok(k.ic[0] < 0.4 && k.ic[1] > 0.4);
});

test('kappa: los vacíos no cuentan y todo igual no se puede calcular', () => {
  assert.equal(kappa([true, null, false], [true, false, null]).n, 1);
  assert.equal(kappa([], []), null);
  const k = kappa([true, true], [true, true]);
  assert.equal(k.kappa, 1);
  assert.ok(k.nota);
});

test('marcas: acepta las formas de escribir válida y no válida', () => {
  for (const v of ['válida', 'Valida', 'sí', '1', 'v']) assert.equal(marca(v), true, v);
  for (const v of ['no válida', 'NO', '0', 'nv']) assert.equal(marca(v), false, v);
  assert.equal(marca(''), null);
});

test('de la corrida de la app a la planilla y de vuelta', () => {
  const result = { value: 2, invalid: 1, log: [{ valid: true }, { valid: false, reason: 'Baja más' }, { valid: true }], date: '2026-12-27T10:00:00Z' };
  const rec = { participant: 'P01', test: 'pushup', run: runFromResult(result), raters: [2, 2] };
  const csv = toRepCSV([rec, { participant: 'P01', test: 'plank', run: runFromResult(result), raters: [30, 31] }], { plank: 's' });
  const filas = leerPlanilla(csv);
  assert.equal(filas.length, 3, 'la plancha no entra');
  assert.deepEqual(filas.map((f) => f.app), [true, false, true]);
  assert.ok(csv.includes('Baja más'));
  // Los evaluadores completan: el 1 coincide con la app; el 2 da por buena la segunda y agrega un intento que la app no vio.
  const llena = csv.trim().split('\n').map((l, i) => {
    if (i === 0) return l;
    const c = l.split(';');
    c[3] = c[5]; c[4] = i === 2 ? 'válida' : c[5];
    return c.join(';');
  }).concat(['P01;pushup;4;válida;válida;;;']).join('\n');
  const inf = informe(leerPlanilla(llena));
  assert.equal(inf.total.intentos, 4);
  assert.equal(inf.total.noRegistradas, 1);
  assert.equal(inf.total.appE1.acuerdo, 1);
  assert.equal(inf.total.descartes.buenas, 2);
  assert.equal(inf.total.descartes.especificidad, 1);
});
