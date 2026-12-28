/* ====================================================================
   FitGram — ¿se puede confiar en esta medición?

   La app contaba repeticiones con la misma seguridad daba igual lo que
   estuviera viendo. Midiendo el barrido sintético se ve que el conteo no se
   degrada despacio: aguanta sin despeinarse hasta cierto nivel de ruido en los
   puntos del cuerpo y después se cae entero. Con ruido alto llega a contar
   CERO repeticiones de trece, sin decir nada.

   Lo que no lo rompe: los cuadros por segundo. El mismo barrido a 30 y a 6 fps
   da el mismo conteo. El problema es el temblor de los puntos, no la cadencia.

   El temblor se mide con la segunda diferencia de los puntos clave: un
   movimiento rápido pero limpio tiene primera diferencia grande y segunda
   chica, mientras que el ruido invierte la dirección cuadro a cuadro y dispara
   la segunda. Por eso la medida sale casi igual a 30 que a 15 fps: mide ruido,
   no velocidad. Se toma la mediana de la ventana para que un cuadro perdido no
   la dispare.

   Los umbrales salen de ese barrido sintético y por eso son PROVISORIOS: el
   generador mete ruido independiente en cada punto y cada cuadro, y el ruido
   de MediaPipe real está correlacionado. El estudio de validación los va a
   calibrar solo, porque cada medición queda guardada con su temblor.

   Las constantes, los textos y el cálculo viven en el núcleo en Rust
   (nucleo/src/calidad.rs). El temblor de cada cuadro pasa en binario.
   ==================================================================== */

import { llamar, crearObjeto } from './nucleo.mjs';

const K = llamar('calidad.constantes');
const congelar = (o) => Object.freeze(o);

/** Los puntos que usan las tres pruebas: hombros, codos, muñecas, caderas, rodillas, tobillos. */
const CLAVE = congelar(K.CLAVE);
/** Umbrales provisorios, del barrido sintético. Se avisa antes de que el conteo empiece a perder. */
const UMBRAL = congelar(K.UMBRAL);
/** Cuántos cuadros hacen falta antes de decir algo. */
const MIN_MUESTRAS = K.MIN_MUESTRAS;
/** Lo que se dice sobre la imagen (cartel grande, hasta MAX_MENSAJE caracteres). Solo el nivel 'malo'. */
const MENSAJE = congelar(K.MENSAJE);
const MAX_MENSAJE = K.MAX_MENSAJE;
/** Lo que se dice en el resultado, donde hay espacio para explicar. */
const RESULTADO = congelar(K.RESULTADO);
/** Segundos sin ver a partir de los cuales conviene decirlo. */
const SIN_VER_MIN = K.SIN_VER_MIN;

const nan = (x) => (x == null ? NaN : x);

/** Qué decir sobre el tiempo en que la app no estuvo mirando (o null si fue poco). */
const sinVerTexto = (test, segundos, termino = null) => llamar('calidad.sinVerTexto', test ?? null, Number.isFinite(segundos) ? segundos : null, termino ?? null);
const nivelDe = (temblor) => llamar('calidad.nivelDe', Number.isFinite(temblor) ? temblor : null);
/** El temblor de un cuadro, dados los dos anteriores. NaN si falta algún punto. */
const temblorCuadro = (a, b, c) => nan(llamar('calidad.temblorCuadro', a ?? null, b ?? null, c ?? null));
const mediana = (xs) => nan(llamar('calidad.mediana', xs));

/**
 * Sigue el temblor a lo largo de una corrida. `ventana` son los cuadros recientes
 * que miran `nivel()` y `temblor()`; aparte se guarda toda la corrida para el resultado.
 */
function createJitterTracker({ ventana = 90 } = {}) {
  const o = crearObjeto('calidad.temblor', { ventana });
  return {
    reset() { o.llamar('reset'); },
    /** `lm` son los puntos SIN suavizar: suavizados ya no tienen el temblor que se busca. */
    push(lm) {
      if (!Array.isArray(lm)) return;
      const b = o.bufer(1 + 2 * lm.length);
      b[0] = lm.length;
      for (let i = 0; i < lm.length; i++) {
        const p = lm[i];
        b[1 + 2 * i] = p ? +p.x : NaN;
        b[2 + 2 * i] = p ? +p.y : NaN;
      }
      o.cuadro(1 + 2 * lm.length);
    },
    /** Temblor de los cuadros recientes, para avisar en vivo. */
    temblor() { return nan(o.llamar('temblor')); },
    nivel() { return o.llamar('nivel'); },
    /** Resumen de toda la corrida, para guardar con el resultado. */
    resumen() { return o.llamar('resumen'); },
    soltar() { o.soltar(); },
  };
}

export { CLAVE, UMBRAL, MIN_MUESTRAS, MENSAJE, MAX_MENSAJE, RESULTADO, SIN_VER_MIN, sinVerTexto, nivelDe, temblorCuadro, createJitterTracker, mediana };
