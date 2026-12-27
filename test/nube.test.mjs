import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combinar, juntarHistorial } from '../src/dominio/nube.mjs';
import { crearCliente } from '../src/infra/servidor.mjs';
import { sincronizar } from '../src/aplicacion/cuenta.mjs';

const ORDER = ['pushup', 'squat', 'plank'];
const res = (date, value) => ({ date, value });

test('nube: juntar historiales une sin repetir la misma fecha', () => {
  const a = { pushup: [res('2026-12-01T10:00:00Z', 20)], squat: [], plank: [] };
  const b = { pushup: [res('2026-12-01T10:00:00Z', 20), res('2026-11-01T10:00:00Z', 15)], squat: [res('2026-12-02T10:00:00Z', 30)] };
  const h = juntarHistorial(a, b, ORDER);
  assert.deepEqual(h.pushup.map((r) => r.value), [15, 20], 'ordenado por fecha y sin duplicar');
  assert.equal(h.squat.length, 1);
  assert.deepEqual(h.plank, []);
});

test('nube: combinar mantiene el perfil local si tiene datos, y une el árbol', () => {
  const local = { profile: { age: 20, sex: 'm' }, history: {}, arbol: ['plancha'] };
  const remoto = { profile: { age: 30, sex: 'f' }, history: {}, arbol: ['plancha', 'hollow'] };
  const c = combinar(local, remoto, ORDER);
  assert.deepEqual(c.profile, { age: 20, sex: 'm' });
  assert.deepEqual(c.arbol.sort(), ['hollow', 'plancha']);
  // Teléfono nuevo, sin perfil: toma el del servidor.
  assert.deepEqual(combinar({ profile: { age: null, sex: null } }, remoto, ORDER).profile, { age: 30, sex: 'f' });
  // Servidor vacío (null) no rompe.
  assert.deepEqual(combinar(local, null, ORDER).arbol, ['plancha']);
});

/** Servidor falso en memoria con la misma regla de versiones que el backend en Go. */
function servidorFalso() {
  const st = { version: 0, datos: null, cuerpos: [] };
  const fetchFn = async (url, op) => {
    const ruta = url.replace('http://x', '');
    const resp = (status, data) => ({ ok: status < 300, status, json: async () => data });
    if (op.headers.Authorization !== 'Bearer tok') return resp(401, { error: 'Falta iniciar sesión.' });
    if (ruta === '/api/avance' && op.method === 'GET') return resp(200, { version: st.version, datos: st.datos });
    if (ruta === '/api/avance' && op.method === 'PUT') {
      const b = JSON.parse(op.body);
      st.cuerpos.push(b);
      if (b.version !== st.version) return resp(409, { error: 'conflicto', actual: { version: st.version, datos: st.datos } });
      st.version++; st.datos = b.datos;
      return resp(200, { version: st.version });
    }
    return resp(404, {});
  };
  return { st, fetchFn };
}

test('nube: sincronizar sube lo local la primera vez', async () => {
  const { st, fetchFn } = servidorFalso();
  const c = crearCliente('http://x/', fetchFn);
  const r = await sincronizar(c, 'tok', { profile: { age: 20, sex: 'm' }, history: {}, arbol: ['plancha'] }, ORDER);
  assert.equal(r.ok, true);
  assert.equal(r.version, 1);
  assert.deepEqual(st.datos.arbol, ['plancha']);
});

test('nube: si otro dispositivo guardó entremedio, combina y reintenta', async () => {
  const { st, fetchFn } = servidorFalso();
  let primeraLectura = true;
  // Entre la lectura y el guardado, «otro teléfono» guarda la versión 1.
  const conCarrera = async (url, op) => {
    const r = await fetchFn(url, op);
    if (op.method === 'GET' && primeraLectura) {
      primeraLectura = false;
      st.version = 1; st.datos = { profile: {}, history: {}, arbol: ['hollow'] };
    }
    return r;
  };
  const c = crearCliente('http://x', conCarrera);
  const r = await sincronizar(c, 'tok', { profile: {}, history: {}, arbol: ['plancha'] }, ORDER);
  assert.equal(r.ok, true);
  assert.equal(r.version, 2);
  assert.deepEqual(st.datos.arbol.sort(), ['hollow', 'plancha'], 'no se pierde lo del otro teléfono');
  assert.equal(st.cuerpos.length, 2);
});

test('nube: errores de sesión y de red se informan sin lanzar', async () => {
  const { fetchFn } = servidorFalso();
  const r = await sincronizar(crearCliente('http://x', fetchFn), 'malo', {}, ORDER);
  assert.equal(r.ok, false);
  assert.equal(r.status, 401);
  const sinRed = crearCliente('http://x', async () => { throw new TypeError('Failed to fetch'); });
  const r2 = await sincronizar(sinRed, 'tok', {}, ORDER);
  assert.equal(r2.ok, false);
  assert.match(r2.error, /conectar/);
});

test('nube: lo borrado en un teléfono no vuelve desde el servidor', () => {
  const d = '2026-11-01T10:00:00Z';
  const servidor = { history: { pushup: [res(d, 20)] }, arbol: ['plancha', 'hollow'], arbolEn: 1000 };
  const telefono = { history: { pushup: [] }, borrados: [`pushup|${d}`], arbol: ['plancha'], arbolEn: 2000 };
  const c = combinar(telefono, servidor, ORDER);
  assert.deepEqual(c.history.pushup, []);
  assert.deepEqual(c.arbol, ['plancha'], 'el desmarcado no vuelve');
  // Otro teléfono que todavía tiene la medición y el árbol viejo recibe el borrado.
  const otro = combinar(servidor, c, ORDER);
  assert.deepEqual(otro.history.pushup, []);
  assert.deepEqual(otro.arbol, ['plancha']);
  // Datos de antes del cambio (sin fecha del árbol): se siguen uniendo.
  assert.deepEqual(combinar({ arbol: ['a'] }, { arbol: ['b'] }, ORDER).arbol.sort(), ['a', 'b']);
});
