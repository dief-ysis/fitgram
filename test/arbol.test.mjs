import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NODOS, RAMAS, estado, alternar, nodosDeRama, resumen } from '../src/arbol.mjs';

test('árbol: 45 nodos como la imagen de José, requisitos existen y son de nivel menor', () => {
  assert.equal(Object.keys(NODOS).length, 45);
  for (const n of Object.values(NODOS)) {
    assert.ok(RAMAS[n.rama], n.id);
    for (const r of n.req) { assert.ok(NODOS[r], `${n.id} -> ${r}`); assert.ok(NODOS[r].nivel < n.nivel, `${n.id} -> ${r}`); }
    if (n.combo) assert.ok(n.req.some((r) => NODOS[r].rama !== n.rama), `${n.id} combo sin otra rama`);
  }
});

test('árbol: estado y desbloqueo', () => {
  let d = new Set();
  assert.equal(estado('plancha', d), 'disponible');
  assert.equal(estado('hollow', d), 'bloqueado');
  d = alternar('hollow', d);                 // bloqueado: no se marca
  assert.equal(d.size, 0);
  d = alternar('plancha', d);
  assert.equal(estado('hollow', d), 'disponible');
});

test('árbol: combo exige las dos ramas', () => {
  const d = new Set(['sent-asistida', 'sentadilla', 'sent-salto']);
  assert.equal(estado('burpee', d), 'bloqueado');
  d.add('flex-pared'); d.add('flex-inclinada'); d.add('flexion');
  assert.equal(estado('burpee', d), 'disponible');
});

test('árbol: desmarcar arrastra lo que dependía', () => {
  let d = new Set(['plancha', 'hollow', 'elev-piernas', 'plancha-lateral']);
  d = alternar('hollow', d);
  assert.deepEqual([...d].sort(), ['plancha', 'plancha-lateral']);
});

test('árbol: ramas ordenadas y resumen', () => {
  const t = nodosDeRama('traccion');
  assert.equal(t[0].id, 'colgarse');
  assert.equal(t.at(-1).nivel, 6);
  assert.deepEqual(resumen(new Set(['plancha'])), { total: 45, hechos: 1 });
});
