/* ====================================================================
   FitGram — cuenta y sincronización con el backend en Go (opcional).

   Caso de uso: recibe el `almacen` (dónde se guarda la sesión) y
   `crearCliente` (cómo se habla con el servidor). La app sigue funcionando sin
   cuenta y sin internet. El servidor guarda un documento por persona con un
   número de versión; si otro dispositivo guardó antes responde 409, y aquí se
   combinan los dos sin perder nada (dominio/nube.mjs).
   ==================================================================== */

import { combinar } from '../dominio/nube.mjs';

const CLAVE_CUENTA = 'fitgram-cuenta-v1';
/** El servidor de FitGram (en casa de David, publicado con Tailscale Funnel). */
const SERVIDOR = 'https://fitgram-server.tail913f2e.ts.net';

/**
 * Baja lo del servidor, lo combina con lo local y sube el resultado.
 * Si otro dispositivo guardó entremedio (409), combina otra vez con lo último y reintenta una vez.
 * @returns {Promise<{ok:boolean, datos?:object, version?:number, error?:string, status?:number}>}
 */
async function sincronizar(cliente, token, local, order) {
  const r = await cliente.leer(token);
  if (!r.ok) return { ok: false, status: r.status, error: r.data.error || 'No se pudo leer tu avance.' };
  let version = Number(r.data.version) || 0;
  let datos = combinar(local, r.data.datos, order);
  for (let intento = 0; intento < 2; intento++) {
    const g = await cliente.guardar(token, version, datos);
    if (g.ok) return { ok: true, datos, version: Number(g.data.version) };
    if (g.status !== 409) return { ok: false, status: g.status, error: g.data.error || 'No se pudo guardar tu avance.' };
    const actual = g.data.actual || {};
    version = Number(actual.version) || 0;
    datos = combinar(datos, actual.datos, order);
  }
  return { ok: false, status: 409, error: 'Otro dispositivo está guardando al mismo tiempo. Intenta de nuevo.' };
}

function crearCuenta(almacen, crearCliente) {
  const leer = () => almacen.leer(CLAVE_CUENTA, {}) || {};
  const guardar = (c) => almacen.escribir(CLAVE_CUENTA, c);

  /** Crea la cuenta o entra a una que existe; si sale bien, deja la sesión guardada. */
  async function entrar({ servidor, apodo, clave, crear }) {
    if (!/^https?:\/\//.test(servidor)) return { ok: false, error: 'Escribe la dirección del servidor (https://…).' };
    const cli = crearCliente(servidor);
    const r = crear ? await cli.registro(apodo, clave) : await cli.sesion(apodo, clave);
    if (!r.ok) return { ok: false, error: r.data.error || 'No se pudo.' };
    guardar({ servidor, apodo, token: r.data.token });
    return { ok: true };
  }

  /** Cierra la sesión en el teléfono (y en el servidor si responde: si no, el token vence solo). */
  function salir() {
    const c = leer();
    if (c.token) crearCliente(c.servidor).salir(c.token);
    guardar({ servidor: c.servidor });
  }

  /** Borra la cuenta y todo lo suyo en el servidor. Lo del teléfono se queda. */
  async function borrar() {
    const c = leer();
    if (!c.token) return { ok: false, error: 'No hay sesión iniciada.' };
    const r = await crearCliente(c.servidor).borrarCuenta(c.token);
    if (!r.ok && r.status !== 401) return { ok: false, error: r.data.error || 'No se pudo borrar la cuenta. Intenta de nuevo.' };
    guardar({ servidor: c.servidor });
    return { ok: true };
  }

  /** Sincroniza `local`. Si la sesión venció (401), la olvida. */
  async function sincronizarAhora(local, order) {
    const c = leer();
    if (!c.token || !c.servidor) return { ok: false, sinSesion: true };
    const r = await sincronizar(crearCliente(c.servidor), c.token, local, order);
    if (!r.ok && r.status === 401) { delete c.token; guardar(c); }
    if (r.ok) guardar({ ...c, sincronizado: Date.now() });
    return r;
  }

  /** Cambia el servidor sin tocar la sesión. */
  const usarServidor = (servidor) => guardar({ ...leer(), servidor });

  return { leer, usarServidor, entrar, salir, borrar, sincronizar: sincronizarAhora };
}

export { crearCuenta, sincronizar, SERVIDOR, CLAVE_CUENTA };
