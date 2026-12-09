import { test } from 'node:test';
import assert from 'node:assert/strict';
import { racha, diaNumero, fechaLocal } from '../src/racha.mjs';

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
