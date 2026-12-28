// Plancha lateral (McGill 1999) y puente a una pierna (Worst y Henderson 2026), con sesiones sintéticas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { synthSession } from '../src/dominio/sintetico.mjs';
import { createAnalyzer } from '../src/dominio/ejercicios.mjs';
import { toJoints } from '../src/dominio/esqueleto.mjs';

function correr(prueba, o) {
  const s = synthSession(prueba, { seed: 3, ...o }), a = createAnalyzer(prueba);
  a.start(0);
  let st, avisos = 0;
  for (const f of s.frames) {
    st = a.update(toJoints(f));
    avisos += (st.events || []).filter((e) => e.type === 'cue').length;
    if (st.phase === 'ended') break;
  }
  if (st.phase !== 'ended') st = a.stop(s.frames.at(-1).t);
  return { ...st, avisos };
}

test('plancha lateral: sostenida cuenta todo el tiempo', () => {
  const st = correr('sideplank', { seconds: 30 });
  assert.ok(Math.abs(st.value - 30) <= 1, st.value);
  assert.equal(st.endReason, 'manual');
});

test('plancha lateral: si cae la cadera, termina ahí', () => {
  const st = correr('sideplank', { seconds: 40, collapseAt: 20 });
  assert.equal(st.endReason, 'position_lost');
  assert.ok(st.value >= 19.5 && st.value <= 22, st.value);
});

test('plancha lateral: la cadera caída sin corregir termina con un solo aviso (McGill)', () => {
  const st = correr('sideplank', { seconds: 40, sagAt: [{ t: 10, depth: 0.12, recover: false }] });
  assert.equal(st.endReason, 'technique');
  assert.equal(st.invalid, 1);
  assert.ok(st.value >= 15 && st.value <= 18, st.value);
});

test('plancha lateral: hay que estar de frente a la cámara', () => {
  const s = synthSession('plank', { seconds: 5, seed: 1 });
  const a = createAnalyzer('sideplank');
  let r;
  for (const f of s.frames.slice(0, 20)) r = a.check(toJoints(f));
  assert.equal(r.ok, false);
  assert.equal(r.msg, 'Ponte de frente a la cámara');
});

test('puente: sostenido cuenta todo el tiempo', () => {
  const st = correr('bridge', { seconds: 30 });
  assert.ok(Math.abs(st.value - 30) <= 1, st.value);
});

test('puente: una bajada leve que se corrige da un aviso y sigue', () => {
  const st = correr('bridge', { seconds: 40, sagAt: [{ t: 10, dur: 3, depth: 0.055 }] });
  assert.equal(st.endReason, 'manual');
  assert.equal(st.avisos, 1);
  assert.equal(st.invalid, 0);
});

test('puente: la cadera baja más de 10° de donde partió y termina (Worst y Henderson)', () => {
  const st = correr('bridge', { seconds: 40, sagAt: [{ t: 12, depth: 0.2, recover: false }] });
  assert.equal(st.endReason, 'position_lost');
  assert.ok(st.value >= 11.5 && st.value <= 14, st.value);
});

test('puente: con las dos piernas abajo no parte', () => {
  const s = synthSession('squat', { reps: 1, seed: 1 });
  const a = createAnalyzer('bridge');
  let r;
  for (const f of s.frames.slice(0, 20)) r = a.check(toJoints(f));
  assert.equal(r.ok, false);
});

test('colgarse: colgado quieto cuenta todo el tiempo', () => {
  const st = correr('hang', { seconds: 30 });
  assert.ok(st.value >= 28 && st.value <= 31, st.value);
});

test('colgarse: al soltar la barra termina ahí', () => {
  const st = correr('hang', { seconds: 40, releaseAt: 20 });
  assert.equal(st.endReason, 'position_lost');
  assert.ok(st.value >= 18.5 && st.value <= 21.5, st.value);
});

test('colgarse: de pie no parte', () => {
  const s = synthSession('squat', { reps: 1, seed: 1 });
  const a = createAnalyzer('hang');
  let r;
  for (const f of s.frames.slice(0, 20)) r = a.check(toJoints(f));
  assert.equal(r.ok, false);
});

function contar(prueba, o) {
  const s = synthSession(prueba, { seed: 4, ...o }), a = createAnalyzer(prueba);
  a.start(0);
  let st;
  for (const f of s.frames) { st = a.update(toJoints(f)); if (st.phase === 'ended') break; }
  if (st.phase !== 'ended') st = a.stop(s.frames.at(-1).t);
  return { st, meta: s.meta };
}

for (const prueba of ['wallpush', 'inclinepush']) {
  test(`${prueba}: cuenta como el pronóstico, con repeticiones buenas y malas`, () => {
    for (const o of [{ reps: 12 }, { reps: 10, invalidAt: [3, 4], kind: 'shallow' }, { reps: 10, invalidAt: [5], kind: 'sag' }]) {
      const { st, meta } = contar(prueba, o);
      assert.equal(st.value, meta.expectedValid, JSON.stringify(o));
      assert.equal(st.invalid, meta.expectedInvalid, JSON.stringify(o));
      assert.equal(st.endReason === 'manual' ? null : st.endReason, meta.endReason, JSON.stringify(o));
    }
  });
}

test('flexión en pared: una flexión en el suelo no pasa como flexión en pared', () => {
  const s = synthSession('pushup', { reps: 2, seed: 1 });
  const a = createAnalyzer('wallpush');
  let r;
  for (const f of s.frames.slice(0, 15)) r = a.check(toJoints(f));
  assert.equal(r.ok, false);
});

test('fondos en banco: cuenta como el pronóstico, con repeticiones buenas y malas', () => {
  for (const o of [{ reps: 12 }, { reps: 10, invalidAt: [3, 4], kind: 'shallow' }, { reps: 10, invalidAt: [6], kind: 'no_lockout' }]) {
    const { st, meta } = contar('benchdip', o);
    assert.equal(st.value, meta.expectedValid, JSON.stringify(o));
    assert.equal(st.invalid, meta.expectedInvalid, JSON.stringify(o));
  }
});

test('fondos en banco: de pie no parte', () => {
  const s = synthSession('squat', { reps: 1, seed: 1 });
  const a = createAnalyzer('benchdip');
  let r;
  for (const f of s.frames.slice(0, 20)) r = a.check(toJoints(f));
  assert.equal(r.ok, false);
});

test('puente de glúteo: sostenido cuenta todo el tiempo y la cadera que cae lo termina', () => {
  assert.ok(Math.abs(correr('glutebridge', { seconds: 30 }).value - 30) <= 1);
  const st = correr('glutebridge', { seconds: 40, collapseAt: 15 });
  assert.equal(st.endReason, 'position_lost');
  assert.ok(st.value >= 14.5 && st.value <= 17, st.value);
});

test('dominada australiana: cuenta como el pronóstico, con repeticiones buenas y malas', () => {
  for (const o of [{ reps: 12 }, { reps: 10, invalidAt: [3, 4], kind: 'shallow' }, { reps: 10, invalidAt: [5], kind: 'sag' }]) {
    const { st, meta } = contar('row', o);
    assert.equal(st.value, meta.expectedValid, JSON.stringify(o));
    assert.equal(st.invalid, meta.expectedInvalid, JSON.stringify(o));
  }
});

test('dominada australiana: una flexión inclinada (manos abajo) no parte', () => {
  const s = synthSession('inclinepush', { reps: 2, seed: 1 });
  const a = createAnalyzer('row');
  let r;
  for (const f of s.frames.slice(0, 15)) r = a.check(toJoints(f));
  assert.equal(r.ok, false);
});
