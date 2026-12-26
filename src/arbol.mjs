/* ====================================================================
   FitGram — árbol de habilidades (2-dic-2026).

   Copia del esquema de José Golborne «Árbol de habilidades · autocarga»
   (imagen del 1-dic-2026): 4 ramas, 6 niveles. Un ejercicio se desbloquea al
   dominar todos sus requisitos; los COMBO piden requisitos de dos ramas.

   ⚖️ Qué significa «dominar» cada ejercicio lo define José. Mientras tanto, la
   persona lo marca a mano. El campo `meta` queda vacío para que José escriba
   el criterio (ej. «3 series de 10 con buena técnica») sin tocar la lógica.
   `juego` dice qué ejercicio del modo juego sirve para practicarlo.

   Los datos y la lógica viven en el núcleo en Rust (nucleo/src/arbol.rs);
   aquí se traducen los Set de JS a arreglos y de vuelta.
   ==================================================================== */

import { llamar } from './nucleo.mjs';

const DATOS = llamar('arbol.datos');
const RAMAS = DATOS.ramas;
const NIVELES = DATOS.niveles;
const NODOS = Object.fromEntries(DATOS.nodos.map((n) => [n.id, n]));

/** 'dominado' | 'disponible' | 'bloqueado' */
const estado = (id, dominados) => llamar('arbol.estado', id, [...dominados]);

/** Marca o desmarca. Al desmarcar, también desmarca lo que dependía de él (ya no cumple requisitos). */
const alternar = (id, dominados) => new Set(llamar('arbol.alternar', id, [...dominados]));

const nodosDeRama = (rama) => llamar('arbol.nodosDeRama', rama);

const resumen = (dominados) => llamar('arbol.resumen', [...dominados]);

/** Requisitos que faltan para desbloquear un ejercicio; los de otra rama llevan la rama entre paréntesis. */
const faltantes = (id, dominados) => llamar('arbol.faltantes', id, [...dominados]);

/**
 * Lee un respaldo JSON de la pantalla de validación: [mediciones...] o
 * { mediciones, arbol }. Del árbol quedan solo ids que existen; `arbol` es null si no venía.
 */
const separarRespaldo = (datos) => llamar('arbol.separarRespaldo', datos ?? null);

/** Junta lo dominado en el teléfono con lo del respaldo, sin quitar nada. */
const juntarArbol = (actual, entrante) => new Set(llamar('arbol.juntar', [...actual], [...entrante]));

export { RAMAS, NIVELES, NODOS, estado, alternar, nodosDeRama, resumen, faltantes, separarRespaldo, juntarArbol };
