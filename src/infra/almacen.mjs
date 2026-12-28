/* ====================================================================
   FitGram — almacenamiento en el teléfono (adaptador de localStorage).

   La única puerta a localStorage para las capas de adentro: ellas reciben
   este objeto y no saben dónde se guarda. Todo se guarda como JSON. Si el
   almacenamiento falla (memoria llena, navegación privada), leer devuelve el
   valor por defecto y escribir devuelve false, sin lanzar.
   ==================================================================== */

/** @param {Storage} [ls] el almacenamiento real; en las pruebas, uno falso en memoria. */
function crearAlmacen(ls = globalThis.localStorage) {
  return {
    leer(clave, defecto) {
      try {
        const t = ls.getItem(clave);
        return t == null ? defecto : JSON.parse(t);
      } catch { return defecto; }
    },
    escribir(clave, valor) {
      try { ls.setItem(clave, JSON.stringify(valor)); return true; } catch { return false; }
    },
    borrar(...claves) {
      for (const k of claves) { try { ls.removeItem(k); } catch { /* sin almacenamiento */ } }
    },
  };
}

/** Almacén en memoria, para las pruebas y para lo que no debe tocar el teléfono. */
function almacenEnMemoria(inicial = {}) {
  const m = new Map(Object.entries(inicial));
  return crearAlmacen({ getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
}

export { crearAlmacen, almacenEnMemoria };
