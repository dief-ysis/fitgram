import { test } from 'node:test';
import assert from 'node:assert/strict';
import { racha, diaNumero, fechaLocal, estadoDelDia, avisoEvaluacion } from '../src/dominio/racha.mjs';

const HOY = '2026-12-08';

test('racha: casos básicos', () => {
  assert.equal(racha([], HOY), 0);
  assert.equal(racha(['2026-12-08'], HOY), 1);
  assert.equal(racha(['2026-12-08', '2026-12-07', '2026-12-06'], HOY), 3);
  assert.equal(racha(['2026-12-07'], HOY), 1, 'si jugó ayer, la racha sigue viva');
  assert.equal(racha(['2026-12-06'], HOY), 0, 'antes de ayer: se cortó');
});

test('racha: un hueco corta, repetidos y desorden no importan', () => {
  assert.equal(racha(['2026-12-08', '2026-12-06', '2026-12-05'], HOY), 1);
  assert.equal(racha(['2026-12-07', '2026-12-08', '2026-12-08', '2026-12-07'], HOY), 2);
});

test('racha: cambio de mes, de año y 29 de febrero', () => {
  assert.equal(racha(['2026-11-29', '2026-11-30', '2026-12-01'], '2026-12-01'), 3);
  assert.equal(racha(['2026-12-31', '2027-01-01'], '2027-01-01'), 2);
  assert.equal(racha(['2028-02-28', '2028-02-29', '2028-03-01'], '2028-03-01'), 3);
  assert.equal(diaNumero('2027-03-01') - diaNumero('2027-02-28'), 1, '2027 no es bisiesto');
});

test('racha: fechas futuras o mal escritas se ignoran', () => {
  assert.equal(racha(['2026-12-09', 'ayer', null, '2026-13-01', '2026-12-08'], HOY), 1);
  assert.equal(racha(['2026-12-08'], 'basura'), 0);
});

test('fechaLocal usa la hora local, no UTC', () => {
  assert.equal(fechaLocal(new Date(2026, 11, 8, 23, 30)), '2026-12-08');
  assert.equal(fechaLocal(new Date(2026, 0, 5, 0, 10)), '2026-01-05');
});

test('estado del día: sin racha, racha viva sin jugar hoy, y ya jugó', () => {
  assert.equal(estadoDelDia([], HOY).titulo, 'Juego de hoy');
  const viva = estadoDelDia(['2026-12-07', '2026-12-06'], HOY);
  assert.equal(viva.racha, 2);
  assert.equal(viva.jugoHoy, false);
  assert.match(viva.detalle, /no cortarla/);
  assert.equal(estadoDelDia([HOY], HOY).titulo, 'Jugaste hoy ✓');
  assert.equal(estadoDelDia([HOY, '2026-12-07', '2026-12-06'], HOY).titulo, '🔥 3 días seguidos');
  assert.equal(estadoDelDia(['2026-12-07'], HOY).titulo, '🔥 Racha de 1 día');
});

test('aviso de evaluación: nunca, toca y faltan días', () => {
  assert.equal(avisoEvaluacion({ sinceDays: null }).toca, true);
  assert.match(avisoEvaluacion({ due: true, sinceDays: 30, daysLeft: 0 }).texto, /hace 30 días/);
  const f = avisoEvaluacion({ due: false, sinceDays: 27, daysLeft: 1 });
  assert.equal(f.toca, false);
  assert.match(f.texto, /en 1 día\./);
});
