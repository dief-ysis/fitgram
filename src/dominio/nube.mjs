/* ====================================================================
   FitGram — reglas para combinar el avance del teléfono con el del servidor.
   Viven en el núcleo en Rust (nucleo/src/nube.rs); esto es la puerta en JS.
   ==================================================================== */

import { llamar } from '../nucleo.mjs';

/** Junta dos historiales: une las series de cada prueba sin repetir resultados de la misma fecha. */
const juntarHistorial = (a, b, order) => llamar('nube.juntarHistorial', a ?? null, b ?? null, order);

/**
 * Combina lo del teléfono con lo del servidor. El historial se une menos lo borrado; el árbol viene del lado que
 * lo cambió último; del perfil manda el del teléfono si tiene datos.
 */
const combinar = (local, remoto, order) => llamar('nube.combinar', { ...local, arbol: local?.arbol ? [...local.arbol] : [] }, remoto ?? null, order);

export { combinar, juntarHistorial };
