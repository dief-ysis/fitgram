/* ====================================================================
   FitGram — cliente HTTP del backend en Go (adaptador de fetch).

   Nunca lanza: un error de red vuelve como { ok: false, status: 0 }. Recibe
   `fetch` por parámetro para probarlo sin red.
   ==================================================================== */

/** `base` es la URL del servidor, sin la barra final. */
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
    borrarCuenta: (token) => pedir('DELETE', '/api/cuenta', token),
  };
}

export { crearCliente };
