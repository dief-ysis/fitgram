// Respiro entre detecciones en teléfonos lentos (src/infra/motor.mjs#pausaEntreDetecciones) y que el conteo lo aguante.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pausaEntreDetecciones } from '../src/infra/motor.mjs';
import { createAnalyzer } from '../src/dominio/ejercicios.mjs';
import { synthSession } from '../src/dominio/sintetico.mjs';
import { toJoints } from '../src/dominio/esqueleto.mjs';

const veces = (n, ms) => Array(n).fill(ms);

test('rápido o con pocas muestras: detecta en cada cuadro', () => {
  assert.equal(pausaEntreDetecciones(veces(30, 20)), 0);
  assert.equal(pausaEntreDetecciones(veces(5, 90)), 0);
  assert.equal(pausaEntreDetecciones(null), 0);
});

test('lento: deja un respiro proporcional, con tope', () => {
  assert.ok(Math.abs(pausaEntreDetecciones(veces(30, 60)) - 66) < 1e-9);
  assert.equal(pausaEntreDetecciones(veces(30, 400)), 150);
});

test('con el respiro de un teléfono lento el conteo sale igual', () => {
  // Un teléfono que tarda 60 ms por detección queda en una cada 66 ms: ~15 cuadros por segundo.
  const ses = synthSession('pushup', { reps: 8, seed: 8, invalidAt: [3], kind: 'no_lockout' });   // el caso que falla a 75 ms
  const contar = (paso) => {
    const an = createAnalyzer('pushup'), js = ses.frames.map(toJoints);
    an.start(js[0].t);
    let st, ultimo = -Infinity;
    for (const j of js) { if (j.t - ultimo < paso) continue; ultimo = j.t; st = an.update(j); }
    return an.stop(js.at(-1).t);
  };
  const todos = contar(0), espaciados = contar(pausaEntreDetecciones(veces(30, 60)));
  assert.equal(todos.value, ses.meta.expectedValid);
  assert.equal(espaciados.value, todos.value);
  assert.equal(espaciados.invalid, todos.invalid);
});
