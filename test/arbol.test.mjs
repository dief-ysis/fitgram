import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NODOS, RAMAS, estado, alternar, nodosDeRama, resumen, faltantes, separarRespaldo, juntarArbol } from '../src/dominio/arbol.mjs';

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

test('árbol: faltantes de un combo (burpee) sin nada dominado', () => {
  const d = new Set();
  assert.deepEqual(faltantes('burpee', d), ['Sentadilla con salto', 'Flexión de brazos (empuje)']);
});

test('árbol: ejercicio disponible no tiene faltantes', () => {
  const d = new Set(['plancha']);
  assert.deepEqual(faltantes('hollow', d), []);
});

test('árbol: ejercicio dominado no tiene faltantes', () => {
  const d = new Set(['plancha', 'hollow']);
  assert.deepEqual(faltantes('hollow', d), []);
});

test('respaldo: formato antiguo (lista) sigue funcionando, sin árbol', () => {
  const r = separarRespaldo([{ a: 1 }]);
  assert.deepEqual(r, { mediciones: [{ a: 1 }], arbol: null });
});

test('respaldo: formato nuevo filtra ids inventados y repetidos', () => {
  const r = separarRespaldo({ mediciones: [], arbol: ['plancha', 'no-existe', 'plancha', 3, 'hollow'] });
  assert.deepEqual(r.arbol, ['plancha', 'hollow']);
});

test('respaldo: basura no rompe', () => {
  for (const x of [null, 'hola', 5, {}]) assert.deepEqual(separarRespaldo(x), { mediciones: [], arbol: null });
});

test('respaldo: juntar el árbol no quita lo que ya estaba', () => {
  assert.deepEqual([...juntarArbol(new Set(['plancha', 'hollow']), ['plancha', 'sentadilla'])].sort(), ['hollow', 'plancha', 'sentadilla']);
});

test('cada ejercicio que se demuestra con la cámara apunta a una prueba que existe, con su unidad', async () => {
  const { TESTS } = await import('../src/dominio/pruebas.mjs');
  const conPrueba = Object.values(NODOS).filter((n) => n.prueba);
  assert.ok(conPrueba.length >= 12);
  for (const n of conPrueba) {
    const t = TESTS[n.prueba.test];
    assert.ok(t, `${n.id}: no existe la prueba ${n.prueba.test}`);
    assert.equal(n.prueba.unidad === 's', t.unit === 's', `${n.id}: la unidad no calza`);
    assert.ok(n.prueba.meta > 0);
  }
});
