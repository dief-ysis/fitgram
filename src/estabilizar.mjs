/* ====================================================================
   FitGram — estabilizar el dibujo cuando una parte del cuerpo no se ve
   (27-nov-2026, videos de David).

   Cuando MediaPipe pierde un punto (el brazo tapado por el cuerpo en el fondo
   de la flexión, una mano que sale del cuadro), igual entrega una posición
   adivinada que salta de un lado a otro, y el monito "actúa raro". Aquí, si
   un punto se ve poco, se dibuja donde estaba la última vez que se vio bien,
   relativo a la cadera (así sigue a la persona si se mueve), durante un rato
   corto. Si pasa más tiempo sin verse, se deja de inventar y queda como
   llegó: tenue y punteado en el dibujo, como siempre.

   SOLO para lo que se dibuja (esqueleto sobre la imagen, vista 3D y la
   animación 3D que se guarda). El conteo no pasa por aquí: los analizadores
   tienen sus propias reglas para lo que no se ve, y la huella de las reglas
   no cambia.

   La lógica vive en el núcleo en Rust (nucleo/src/estabilizar.rs); aquí se
   pasan los puntos en binario y se arman los objetos de vuelta.
   ==================================================================== */

import { crearObjeto } from './nucleo.mjs';

const ESTAB_CONFIG = Object.freeze({
  visMin: 0.5,        // bajo esta visibilidad el punto se considera "no visto"
  holdMs: 700,        // cuánto rato se sostiene la última posición buena
  visSostenido: 0.45, // visibilidad con que se dibuja el punto sostenido (tenue, para que se note que no se ve)
});

const P = 5; // [presente, x, y, z, visibilidad] por punto
const num = (v) => (typeof v === 'number' ? v : NaN);
const visDe = (p) => (p ? (p.visibility ?? p.v ?? 1) : 0);

/** Escribe una lista de puntos en el búfer desde `ini`. `zFn` decide cómo va z. */
function poner(b, ini, pts, zFn) {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], k = ini + i * P;
    if (!p) { b[k] = 0; b[k + 1] = b[k + 2] = b[k + 3] = b[k + 4] = NaN; continue; }
    b[k] = 1; b[k + 1] = num(p.x); b[k + 2] = num(p.y); b[k + 3] = zFn(p); b[k + 4] = Number(visDe(p));
  }
}

/**
 * Crea un estabilizador para una serie de cuadros (uno por prueba; se reinicia solo si el tiempo retrocede).
 * @returns {{aplicar: (frame: object) => object, reiniciar: () => void}}
 */
function crearEstabilizador(cfg = ESTAB_CONFIG) {
  const o = crearObjeto('estabilizar.estabilizador', cfg);
  const z = (p) => num(p.z);
  /** Arma la capa de vuelta: los puntos sostenidos son copias con la posición guardada. */
  const sacar = (b, ini, pts) => pts.map((p, i) => {
    const k = ini + i * P;
    if (b[k] !== 2) return p;
    const q = { ...p, x: b[k + 1], y: b[k + 2], z: b[k + 3] };
    if ('visibility' in p || !('v' in p)) q.visibility = b[k + 4];
    else q.v = b[k + 4];
    return q;
  });
  return {
    aplicar(frame) {
      if (!frame) return frame;
      const lm = Array.isArray(frame.lm) ? frame.lm : null, w = Array.isArray(frame.world) ? frame.world : null;
      const nl = lm ? lm.length : 0, nw = w ? w.length : 0, n = 3 + (nl + nw) * P;
      const b = o.bufer(n);
      b[0] = typeof frame.t === 'number' && Number.isFinite(frame.t) ? frame.t : NaN;
      b[1] = lm ? nl : -1; b[2] = w ? nw : -1;
      if (lm) poner(b, 3, lm, z);
      if (w) poner(b, 3 + nl * P, w, z);
      const r = o.cuadro(n);
      return { ...frame, lm: lm ? sacar(r, 3, lm) : frame.lm, world: w ? sacar(r, 3 + nl * P, w) : frame.world };
    },
    reiniciar() { o.llamar('reiniciar'); },
    soltar() { o.soltar(); },
  };
}

const LARGOS_CONFIG = Object.freeze({ visMin: 0.5, ventana: 150, minMuestras: 8 });

/**
 * Largos de hueso fijos en el 3D (29-nov-2026): se aprende la mediana de cada hueso
 * y se rehace el esqueleto desde la pelvis conservando la dirección de cada hueso.
 * @returns {{aplicar: (pts: Array<{x,y,z,v}>) => Array<{x,y,z,v}>, largos: () => Array<number|null>, reiniciar: () => void}}
 */
function crearLargosFijos(cfg = LARGOS_CONFIG) {
  const o = crearObjeto('estabilizar.largos', cfg);
  const z = (p) => num(p.z || 0);
  return {
    aplicar(pts) {
      if (!Array.isArray(pts) || pts.length < 17) return pts;
      const n = 1 + pts.length * P, b = o.bufer(n);
      b[0] = pts.length;
      poner(b, 1, pts, z);
      const r = o.cuadro(n);
      return pts.map((p, i) => {
        if (!p) return p;
        const k = 1 + i * P;
        return r[k] === 2 ? { ...p, x: r[k + 1], y: r[k + 2], z: r[k + 3] } : { ...p };
      });
    },
    largos() { return o.llamar('largos'); },
    reiniciar() { o.llamar('reiniciar'); },
    soltar() { o.soltar(); },
  };
}

export { ESTAB_CONFIG, crearEstabilizador, LARGOS_CONFIG, crearLargosFijos };
