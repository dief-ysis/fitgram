/* ====================================================================
   FitGram — el estado de la app y su guardado en el teléfono.

   Caso de uso: no toca localStorage directamente, recibe un `almacen`
   (infra/almacen.mjs). Guarda tres cosas, cada una en su clave:
     datos     perfil, historial, ajustes y mediciones borradas ('fitgram.v0')
     árbol     ejercicios dominados y cuándo cambió (para sincronizar)
   En modo stand (S.stand) no se escriben los datos: el teléfono es prestado.
   ==================================================================== */

import * as Hist from '../dominio/historial.mjs';

const CLAVES = Object.freeze({ datos: 'fitgram.v0', arbol: 'fitgram-arbol-v1', arbolEn: 'fitgram-arbol-en' });

const AJUSTES_DE_FABRICA = Object.freeze({ voice: true, angles: true, model: 'auto', facing: 'user', show3d: true, valid: false,
  tiltCorrection: true, grabarVideo: false, mostrarJuego: true, silueta: true });

/**
 * @param almacen  { leer, escribir, borrar } (infra/almacen.mjs)
 * @param pruebas  las pruebas del historial (pruebas.mjs: TODAS)
 */
function crearEstado(almacen, pruebas) {
  const guardado = almacen.leer(CLAVES.datos, {}) || {};
  const migrado = Hist.migrateStore(guardado, pruebas);
  const S = {
    profile: guardado.profile || { age: null, sex: null },
    // `history` es la fuente: la serie completa de cada prueba.
    // `results` es solo el ultimo de cada serie, porque las pantallas ya lo usan asi.
    history: migrado.history,
    results: migrado.results,
    settings: Object.assign({}, AJUSTES_DE_FABRICA, guardado.settings || {}),
    borrados: guardado.borrados || [], // mediciones borradas («prueba|fecha»), para que la sincronización no las traiga de vuelta
    valid: [], // mediciones del modo validación: las carga su pantalla, en su propia llave
    screen: null,
    stand: false, // modo stand: efímero, no toca el almacenamiento
    test: null,
    last: null, // última prueba terminada, para la pantalla de resultado
  };

  function guardar() {
    if (S.stand) return; // modo stand: no se escribe nada en este teléfono
    almacen.escribir(CLAVES.datos, { profile: S.profile, results: S.results, history: S.history, settings: S.settings, borrados: S.borrados });
  }

  const arbol = {
    leer: () => new Set(almacen.leer(CLAVES.arbol, [])),
    /** Cuándo cambió el árbol (ms): al sincronizar gana el lado que lo cambió último. */
    en: () => Number(almacen.leer(CLAVES.arbolEn, 0)) || 0,
    guardar(dominados, en = Date.now()) {
      almacen.escribir(CLAVES.arbol, [...dominados]);
      almacen.escribir(CLAVES.arbolEn, en);
    },
  };

  /** «Borrar todos mis datos»: perfil, historial, ajustes (vuelven a los de fábrica) y árbol. */
  function borrarTodo(orden) {
    almacen.borrar(CLAVES.datos, CLAVES.arbol, CLAVES.arbolEn);
    Object.assign(S, { profile: { age: null, sex: null }, results: {}, history: Hist.emptyHistory(orden), last: null, borrados: [],
      settings: Object.assign({}, AJUSTES_DE_FABRICA) });
  }

  /** Lo que se sube al servidor. */
  const paraSincronizar = () => ({ profile: S.profile, history: S.history, arbol: [...arbol.leer()], arbolEn: arbol.en(), borrados: S.borrados });

  /** Aplica lo que volvió del servidor ya combinado. */
  function aplicarSincronizado(datos, pruebasTodas) {
    S.profile = datos.profile;
    S.history = datos.history;
    S.results = Hist.latestMap(S.history, pruebasTodas);
    S.borrados = datos.borrados;
    arbol.guardar(new Set(datos.arbol), datos.arbolEn);
    guardar();
  }

  return { S, guardar, arbol, borrarTodo, paraSincronizar, aplicarSincronizado };
}

export { crearEstado, CLAVES, AJUSTES_DE_FABRICA };
