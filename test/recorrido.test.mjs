/** Medidor de recorrido y lado oculto de Vector (pedidos de Elías, 29-nov). node --test test/recorrido.test.mjs */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { progreso, crearMarca } from '../src/dominio/recorrido.mjs';
import { EX_CONFIG } from '../src/dominio/ejercicios.mjs';
import { completarLadoOculto } from '../src/dominio/esqueleto.mjs';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);

test('flexiones: brazos estirados es 0 y el codo en la meta del conteo es 1', () => {
  near(progreso('pushup', { elbow: 165 }), 0);
  near(progreso('pushup', { elbow: EX_CONFIG.pushup.bottomElbow }), 1);
  assert.ok(progreso('pushup', { elbow: 80 }) > 1, 'más abajo que la meta pasa de 1');
  assert.equal(progreso('pushup', { elbow: 175 }), 0, 'nunca negativo');
});

test('sentadillas: la meta es el paralelo del conteo; sin cadera usa la rodilla', () => {
  near(progreso('squat', { hipKnee: -EX_CONFIG.squat.parallelTol }), 1);
  assert.ok(progreso('squat', { hipKnee: -0.9 }) < 0.01);
  near(progreso('squat', { knee: EX_CONFIG.squat.bottomKnee, hipKnee: null }), 1);
});

test('plancha y dominadas no muestran recorrido; sin señal tampoco', () => {
  assert.equal(progreso('plank', { elbow: 90 }), null);
  assert.equal(progreso('pullup', { elbow: 90 }), null);
  assert.equal(progreso('pushup', { elbow: null }), null);
});

test('la marca guarda lo más profundo y se reinicia al volver arriba', () => {
  const m = crearMarca();
  m.actualizar(0.3); m.actualizar(1.1);
  assert.equal(m.actualizar(0.6), 1.1);
  assert.equal(m.actualizar(0.05), 0.05, 'volvió arriba: nueva repetición');
});

/** 33 puntos de perfil: lado izquierdo visible, derecho tapado y mal adivinado. */
function perfil() {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
  const set = (i, x, y, v) => { lm[i] = { x, y, z: 0, visibility: v }; };
  set(11, 0.40, 0.30, 0.9); set(12, 0.42, 0.31, 0.6);          // hombros
  set(13, 0.40, 0.45, 0.9); set(15, 0.40, 0.60, 0.9);          // codo y muñeca izquierdos, visibles
  set(14, 0.80, 0.10, 0.1); set(16, 0.10, 0.90, 0.1);          // derechos: tapados y en cualquier parte
  set(23, 0.40, 0.60, 0.9); set(24, 0.42, 0.61, 0.6);
  set(25, 0.40, 0.75, 0.9); set(27, 0.40, 0.90, 0.9);
  set(26, 0.41, 0.76, 0.8); set(28, 0.41, 0.91, 0.8);          // piernas: las dos se ven
  return lm;
}

test('el brazo tapado se rehace desde el visible, corrido lo mismo que el hombro', () => {
  const lm = perfil(), out = completarLadoOculto(lm, 0.5);
  near(out[14].x, 0.42); near(out[14].y, 0.46);
  near(out[16].x, 0.42); near(out[16].y, 0.61);
  assert.ok(out[14].visibility < 0.5, 'sigue marcado como estimado (tenue)');
  assert.equal(lm[14].x, 0.80, 'no modifica el original');
});

test('si los dos lados se ven, no toca nada', () => {
  const lm = perfil();
  lm[14].visibility = 0.9; lm[16].visibility = 0.9;
  assert.equal(completarLadoOculto(lm, 0.5), lm);
  const out = completarLadoOculto(perfil(), 0.5);
  assert.equal(out[26], perfil()[26].x === out[26].x ? out[26] : null, 'piernas visibles quedan igual');
});

/* ------------------------------------------------- avisos en el cuerpo de Vector (29-nov) */
import { zonaDeAviso, ZONAS } from '../src/dominio/esqueleto.mjs';

test('cada aviso de técnica marca la parte del cuerpo que corresponde', () => {
  const M = EX_CONFIG.msg;
  assert.equal(zonaDeAviso(M.extend, M), 'brazos');
  assert.equal(zonaDeAviso(M.lower, M), 'brazos');
  assert.equal(zonaDeAviso(M.depth, M), 'piernas');
  assert.equal(zonaDeAviso(M.hipLow, M), 'tronco');
  assert.equal(zonaDeAviso(M.raiseHip, M), 'tronco');
  assert.equal(zonaDeAviso(M.chinOver, M), 'cabeza');
  assert.equal(zonaDeAviso(M.good, M), null, '¡Bien! no marca nada');
  assert.equal(zonaDeAviso(M.notVisible, M), null);
  for (const z of Object.values(ZONAS)) assert.ok(z.every((i) => i >= 0 && i <= 20));
});
