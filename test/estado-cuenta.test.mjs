// Casos de uso de estado y cuenta, con un almacén en memoria y un servidor falso: sin navegador.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { almacenEnMemoria } from '../src/infra/almacen.mjs';
import { crearEstado, CLAVES } from '../src/aplicacion/estado.mjs';
import { crearCuenta, CLAVE_CUENTA } from '../src/aplicacion/cuenta.mjs';
import { TODAS, ORDER } from '../src/dominio/pruebas.mjs';

test('estado: lee lo guardado, guarda, y en modo stand no escribe', () => {
  const al = almacenEnMemoria({ [CLAVES.datos]: JSON.stringify({ profile: { age: 21, sex: 'F' }, settings: { voice: false } }) });
  const E = crearEstado(al, TODAS);
  assert.deepEqual(E.S.profile, { age: 21, sex: 'F' });
  assert.equal(E.S.settings.voice, false);
  assert.equal(E.S.settings.silueta, true, 'los ajustes que faltan vienen de fábrica');
  E.S.profile.age = 30; E.guardar();
  assert.equal(al.leer(CLAVES.datos).profile.age, 30);
  E.S.stand = true; E.S.profile.age = 99; E.guardar();
  assert.equal(al.leer(CLAVES.datos).profile.age, 30);
});

test('estado: el árbol guarda cuándo cambió, y borrar todo lo deja como recién instalado', () => {
  const al = almacenEnMemoria();
  const E = crearEstado(al, TODAS);
  E.arbol.guardar(new Set(['plancha']), 1234);
  assert.deepEqual([...E.arbol.leer()], ['plancha']);
  assert.equal(E.arbol.en(), 1234);
  E.S.settings.voice = false; E.guardar();
  E.borrarTodo(ORDER);
  assert.equal(al.leer(CLAVES.datos, null), null);
  assert.deepEqual([...E.arbol.leer()], []);
  assert.equal(E.S.settings.voice, true);
  assert.deepEqual(E.S.profile, { age: null, sex: null });
});

test('estado: los datos guardados por la versión anterior se leen igual', () => {
  // La versión anterior guardaba la fecha del árbol como texto y no como JSON de número.
  const al = almacenEnMemoria({ [CLAVES.arbol]: '["colgarse"]', [CLAVES.arbolEn]: '1700000000000' });
  const E = crearEstado(al, TODAS);
  assert.deepEqual([...E.arbol.leer()], ['colgarse']);
  assert.equal(E.arbol.en(), 1700000000000);
});

function servidorFalso() {
  let doc = { version: 0, datos: null };
  const res = (status, data) => ({ ok: status < 300, status, json: async () => data });
  const fetchFn = async (url, o) => {
    const ruta = new URL(url).pathname;
    if (ruta === '/api/registro' || ruta === '/api/sesion') return res(200, { token: 't1' });
    if (ruta === '/api/avance' && o.method === 'GET') return res(200, doc);
    if (ruta === '/api/avance') { const b = JSON.parse(o.body); doc = { version: doc.version + 1, datos: b.datos }; return res(200, { version: doc.version }); }
    if (ruta === '/api/cuenta') return res(204, null);
    return res(404, {});
  };
  return { fetchFn, doc: () => doc };
}

test('cuenta: entrar, sincronizar, salir y borrar dejan la sesión como corresponde', async () => {
  const { crearCliente } = await import('../src/infra/servidor.mjs');
  const srv = servidorFalso();
  const al = almacenEnMemoria();
  const C = crearCuenta(al, (base) => crearCliente(base, srv.fetchFn));
  assert.equal((await C.entrar({ servidor: 'ftp://x', apodo: 'ana', clave: 'x', crear: true })).ok, false, 'pide https');
  assert.equal((await C.entrar({ servidor: 'https://s.test', apodo: 'ana', clave: 'clave-larga', crear: true })).ok, true);
  assert.equal(C.leer().token, 't1');
  const E = crearEstado(almacenEnMemoria(), TODAS);
  E.arbol.guardar(new Set(['plancha']), 5);
  const r = await C.sincronizar(E.paraSincronizar(), TODAS);
  assert.equal(r.ok, true);
  assert.deepEqual(srv.doc().datos.arbol, ['plancha']);
  assert.ok(C.leer().sincronizado);
  C.salir();
  assert.equal(C.leer().token, undefined);
  assert.equal(C.leer().servidor, 'https://s.test', 'el servidor elegido se recuerda');
  assert.equal((await C.sincronizar(E.paraSincronizar(), TODAS)).sinSesion, true);
  await C.entrar({ servidor: 'https://s.test', apodo: 'ana', clave: 'clave-larga', crear: false });
  assert.equal((await C.borrar()).ok, true);
  assert.equal(al.leer(CLAVE_CUENTA).token, undefined);
});
