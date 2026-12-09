/* ====================================================================
   FitGram — cuenta y sincronización con el backend en Go (8-dic-2026).

   La app sigue funcionando sin cuenta y sin internet: esto es opcional. El
   servidor guarda un documento por persona { profile, history, arbol } con un
   número de versión; si otro dispositivo guardó antes, responde 409 y aquí se
   combinan los dos sin perder nada.

   Lógica pura y un cliente que recibe `fetch` por parámetro, para probarlo
   sin red: `node --test test/nube.test.mjs`.
   ==================================================================== */

import * as Hist from './history.mjs';

/** Junta dos historiales: une las series de cada prueba sin repetir resultados de la misma fecha. */
function juntarHistorial(a, b, order) {
  const h = Hist.emptyHistory(order);
  for (const t of order) {
    const porFecha = new Map();
    for (const r of [...((a && a[t]) || []), ...((b && b[t]) || [])]) {
      if (r && r.date && !porFecha.has(r.date)) porFecha.set(r.date, r);
    }
    h[t] = [...porFecha.values()];
  }
  return Hist.trim(h, order);
}

/**
 * Combina lo del teléfono con lo del servidor. Nada se pierde: historial y
 * árbol se unen; del perfil manda el del teléfono si tiene datos.
 */
function combinar(local, remoto, order) {
  const r = remoto && typeof remoto === 'object' ? remoto : {};
  const lp = local.profile || {}, rp = r.profile || {};
  const profile = lp.age && lp.sex ? lp : (rp.age && rp.sex ? rp : lp);
  const arbol = [...new Set([...(local.arbol || []), ...(Array.isArray(r.arbol) ? r.arbol : [])])];
  return { profile, history: juntarHistorial(local.history, r.history, order), arbol };
}

/** Cliente HTTP mínimo. `base` es la URL del servidor, sin la barra final. */
function crearCliente(base, fetchFn = (...a) => fetch(...a)) {
  const url = String(base || '').replace(/\/+$/, '');
  async function pedir(metodo, ruta, token, cuerpo) {
    const headers = {};
    if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    let res;
    try {
      res = await fetchFn(url + ruta, { method: metodo, headers, body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
    } catch {
      return { ok: false, status: 0, data: { error: 'No se pudo conectar con el servidor.' } };
    }
    let data = null;
    try { data = await res.json(); } catch { /* sin cuerpo */ }
    return { ok: res.ok, status: res.status, data: data || {} };
  }
  return {
    registro: (apodo, clave) => pedir('POST', '/api/registro', null, { apodo, clave }),
    sesion: (apodo, clave) => pedir('POST', '/api/sesion', null, { apodo, clave }),
    salir: (token) => pedir('DELETE', '/api/sesion', token),
    leer: (token) => pedir('GET', '/api/avance', token),
    guardar: (token, version, datos) => pedir('PUT', '/api/avance', token, { version, datos }),
  };
}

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

export { combinar, juntarHistorial, crearCliente, sincronizar };
