/* ====================================================================
   FitGram — árbol de habilidades (2-dic-2026).

   Copia del esquema de José Golborne «Árbol de habilidades · autocarga»
   (imagen del 1-dic-2026): 4 ramas, 6 niveles. Un ejercicio se desbloquea al
   dominar todos sus requisitos; los COMBO piden requisitos de dos ramas.

   ⚖️ Qué significa «dominar» cada ejercicio lo define José. Mientras tanto, la
   persona lo marca a mano. El campo `meta` queda vacío para que José escriba
   el criterio (ej. «3 series de 10 con buena técnica») sin tocar la lógica.
   `juego` dice qué ejercicio del modo juego sirve para practicarlo.
   ==================================================================== */

const RAMAS = {
  traccion: { nombre: 'Tracción', color: '#4A9EF0' },
  empuje: { nombre: 'Empuje', color: '#EF6A4C' },
  piernas: { nombre: 'Piernas', color: '#3DD68C' },
  core: { nombre: 'Core', color: '#A57CF0' },
};

const NIVELES = ['Base', 'Fundamentos', 'Intermedio', 'Avanzado', 'Experto', 'Maestría'];

// [id, nombre, rama, nivel (1-6), requisitos, extra]
const FILAS = [
  // Tracción
  ['colgarse', 'Colgarse en barra', 'traccion', 1, []],
  ['dom-australiana', 'Dominada australiana', 'traccion', 2, ['colgarse']],
  ['retraccion-escapular', 'Retracción escapular', 'traccion', 2, ['colgarse']],
  ['dom-negativa', 'Dominada negativa', 'traccion', 3, ['dom-australiana', 'retraccion-escapular']],
  ['dominada', 'Dominada', 'traccion', 4, ['dom-negativa']],
  ['dom-arquero', 'Dominada arquero', 'traccion', 5, ['dominada']],
  ['dom-explosiva', 'Dominada explosiva', 'traccion', 5, ['dominada']],
  ['dom-una-mano', 'Dominada a una mano', 'traccion', 6, ['dom-arquero'], { final: true }],
  ['muscle-up', 'Muscle up', 'traccion', 6, ['dom-explosiva', 'fondos-paralelas'], { final: true, combo: true }],
  // Empuje
  ['fondos-banco', 'Fondos en banco', 'empuje', 1, []],
  ['flex-pared', 'Flexión en pared', 'empuje', 1, []],
  ['flex-inclinada', 'Flexión inclinada', 'empuje', 2, ['flex-pared']],
  ['fondos-paralelas', 'Fondos en paralelas', 'empuje', 3, ['fondos-banco']],
  ['flexion', 'Flexión de brazos', 'empuje', 3, ['flex-inclinada'], { juego: 'flexion' }],
  ['pike', 'Pike push-up', 'empuje', 3, ['flex-inclinada']],
  ['flex-aplauso', 'Flexión con aplauso', 'empuje', 4, ['flexion']],
  ['flex-diamante', 'Flexión diamante', 'empuje', 4, ['flexion']],
  ['parada-pared', 'Parada de manos en pared', 'empuje', 4, ['pike']],
  ['flex-doble-aplauso', 'Flexión con doble aplauso', 'empuje', 5, ['flex-aplauso']],
  ['flex-arquero', 'Flexión arquero', 'empuje', 5, ['flex-diamante']],
  ['parada-libre', 'Parada de manos libre', 'empuje', 5, ['parada-pared']],
  ['flex-una-mano', 'Flexión a una mano', 'empuje', 6, ['flex-arquero'], { final: true }],
  ['flex-parada', 'Flexión en parada de manos', 'empuje', 6, ['parada-libre'], { final: true }],
  // Piernas
  ['sent-asistida', 'Sentadilla asistida', 'piernas', 1, []],
  ['puente-gluteo', 'Puente de glúteo', 'piernas', 1, []],
  ['sentadilla', 'Sentadilla', 'piernas', 2, ['sent-asistida'], { juego: 'sentadilla' }],
  ['puente-una-pierna', 'Puente a una pierna', 'piernas', 2, ['puente-gluteo']],
  ['sent-salto', 'Sentadilla con salto', 'piernas', 3, ['sentadilla']],
  ['zancada', 'Zancada', 'piernas', 3, ['sentadilla']],
  ['burpee', 'Burpee', 'piernas', 4, ['sent-salto', 'flexion'], { combo: true }],
  ['bulgara', 'Sentadilla búlgara', 'piernas', 4, ['zancada']],
  ['nordico-negativo', 'Curl nórdico negativo', 'piernas', 4, ['puente-una-pierna']],
  ['pistol-asistido', 'Pistol asistido', 'piernas', 5, ['bulgara']],
  ['nordico', 'Curl nórdico', 'piernas', 5, ['nordico-negativo']],
  ['pistol', 'Pistol squat', 'piernas', 6, ['pistol-asistido'], { final: true }],
  // Core
  ['plancha', 'Plancha', 'core', 1, []],
  ['hollow', 'Hollow hold', 'core', 2, ['plancha']],
  ['plancha-lateral', 'Plancha lateral', 'core', 2, ['plancha']],
  ['elev-piernas', 'Elevación de piernas', 'core', 3, ['hollow']],
  ['rodillas-pecho', 'Rodillas al pecho colgado', 'core', 3, ['plancha-lateral']],
  ['l-sit', 'L-sit', 'core', 4, ['elev-piernas']],
  ['toes-bar', 'Toes to bar', 'core', 4, ['rodillas-pecho']],
  ['v-sit', 'V-sit', 'core', 5, ['l-sit']],
  ['dragon-negativo', 'Dragon flag negativo', 'core', 5, ['toes-bar']],
  ['dragon-flag', 'Dragon flag', 'core', 6, ['v-sit', 'dragon-negativo'], { final: true }],
];

const NODOS = Object.fromEntries(FILAS.map(([id, nombre, rama, nivel, req, extra = {}]) =>
  [id, { id, nombre, rama, nivel, req, combo: !!extra.combo, final: !!extra.final, juego: extra.juego || null, meta: extra.meta || '' }]));

/** 'dominado' | 'disponible' | 'bloqueado' */
function estado(id, dominados) {
  if (dominados.has(id)) return 'dominado';
  return NODOS[id].req.every((r) => dominados.has(r)) ? 'disponible' : 'bloqueado';
}

/** Marca o desmarca. Al desmarcar, también desmarca lo que dependía de él (ya no cumple requisitos). */
function alternar(id, dominados) {
  const d = new Set(dominados);
  if (d.has(id)) {
    const quitar = [id];
    while (quitar.length) {
      const x = quitar.pop();
      if (!d.delete(x)) continue;
      for (const n of Object.values(NODOS)) if (n.req.includes(x)) quitar.push(n.id);
    }
  } else if (estado(id, d) === 'disponible') d.add(id);
  return d;
}

function nodosDeRama(rama) {
  return Object.values(NODOS).filter((n) => n.rama === rama).sort((a, b) => a.nivel - b.nivel);
}

function resumen(dominados) {
  const total = Object.keys(NODOS).length;
  const hechos = Object.keys(NODOS).filter((id) => dominados.has(id)).length;
  return { total, hechos };
}

/**
 * Devuelve la lista de requisitos que faltan para desbloquear un ejercicio.
 * Cada requisito se muestra con su nombre; si es de otra rama, incluye la rama entre paréntesis.
 * Si el ejercicio ya está dominado o disponible, devuelve un arreglo vacío.
 */
function faltantes(id, dominados) {
  const st = estado(id, dominados);
  if (st !== 'bloqueado') return [];
  const n = NODOS[id];
  return n.req.filter((r) => !dominados.has(r)).map((r) => {
    const x = NODOS[r];
    return x.rama === n.rama ? x.nombre : `${x.nombre} (${RAMAS[x.rama].nombre.toLowerCase()})`;
  });
}

/**
 * Lee un respaldo JSON de la pantalla de validación.
 *   formato antiguo: [mediciones...]
 *   formato nuevo:   { mediciones: [...], arbol: [ids dominados] }
 * Del árbol se quedan solo los ids que existen; `arbol` es null si no venía.
 */
function separarRespaldo(datos) {
  if (Array.isArray(datos)) return { mediciones: datos, arbol: null };
  if (datos && typeof datos === 'object') {
    const arbol = Array.isArray(datos.arbol) ? [...new Set(datos.arbol.filter((id) => typeof id === 'string' && NODOS[id]))] : null;
    return { mediciones: Array.isArray(datos.mediciones) ? datos.mediciones : [], arbol };
  }
  return { mediciones: [], arbol: null };
}

/** Junta lo dominado en el teléfono con lo del respaldo, sin quitar nada (como las mediciones). */
function juntarArbol(actual, entrante) {
  return new Set([...actual, ...entrante]);
}

export { RAMAS, NIVELES, NODOS, estado, alternar, nodosDeRama, resumen, faltantes, separarRespaldo, juntarArbol };
