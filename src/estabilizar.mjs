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
   ==================================================================== */

const ESTAB_CONFIG = Object.freeze({
  visMin: 0.5,        // bajo esta visibilidad el punto se considera "no visto"
  holdMs: 700,        // cuánto rato se sostiene la última posición buena
  visSostenido: 0.45, // visibilidad con que se dibuja el punto sostenido (tenue, para que se note que no se ve)
});

const CADERAS = [23, 24];
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const visDe = (p) => (p ? (p.visibility ?? p.v ?? 1) : 0);

/** Centro de caderas de una lista de puntos, o null si no se ven. */
function centro(pts) {
  if (!Array.isArray(pts)) return null;
  const vis = CADERAS.map((i) => pts[i]).filter((p) => p && visDe(p) >= ESTAB_CONFIG.visMin && fin(p.x) && fin(p.y));
  if (!vis.length) return null;
  return {
    x: vis.reduce((a, p) => a + p.x, 0) / vis.length,
    y: vis.reduce((a, p) => a + p.y, 0) / vis.length,
    z: vis.every((p) => fin(p.z)) ? vis.reduce((a, p) => a + p.z, 0) / vis.length : 0,
  };
}

/**
 * Crea un estabilizador para una serie de cuadros (uno por prueba; se reinicia solo si el tiempo retrocede).
 * @returns {{aplicar: (frame: object) => object, reiniciar: () => void}}
 */
function crearEstabilizador(cfg = ESTAB_CONFIG) {
  let memoria = { lm: [], world: [] }, ultimoT = -Infinity;
  const reiniciar = () => { memoria = { lm: [], world: [] }; ultimoT = -Infinity; };

  /** Una lista de puntos: guarda los que se ven bien y sostiene los que no, relativo al centro de caderas. */
  const capa = (pts, mem, t) => {
    if (!Array.isArray(pts)) return pts;
    const c = centro(pts);
    return pts.map((p, i) => {
      if (!p) return p;
      if (visDe(p) >= cfg.visMin && fin(p.x) && fin(p.y)) {
        if (c) mem[i] = { dx: p.x - c.x, dy: p.y - c.y, dz: fin(p.z) ? p.z - c.z : 0, t };
        return p;
      }
      const m = mem[i];
      if (!m || !c || t - m.t > cfg.holdMs) return p;   // nunca se vio, no hay cadera, o pasó mucho rato: no se inventa
      const q = { ...p, x: c.x + m.dx, y: c.y + m.dy, z: c.z + m.dz };
      if ('visibility' in p || !('v' in p)) q.visibility = Math.max(visDe(p), cfg.visSostenido);
      else q.v = Math.max(visDe(p), cfg.visSostenido);
      return q;
    });
  };

  return {
    aplicar(frame) {
      if (!frame) return frame;
      const t = fin(frame.t) ? frame.t : ultimoT;
      if (t < ultimoT) reiniciar();
      ultimoT = t;
      return { ...frame, lm: capa(frame.lm, memoria.lm, t), world: capa(frame.world, memoria.world, t) };
    },
    reiniciar,
  };
}

/* --------------------------------------------------------------------
   Largos de hueso fijos en el 3D (29-nov-2026). En los esqueletos exportados
   de las pruebas del 25 y 26-nov, el mismo hueso cambiaba de largo entre un 10
   y un 27 % (un antebrazo de 6 cm en un cuadro y de 30 en otro), y por eso la
   vista 3D se deformaba. Un cuerpo no cambia de largo: se aprende el largo de
   cada hueso de la persona (mediana de los cuadros en que se ve, promediando
   izquierda y derecha) y se rehace el esqueleto desde la pelvis conservando la
   DIRECCIÓN de cada hueso. Los ángulos no cambian (dependen solo de las
   direcciones), así que tampoco cambia lo que se mediría con ellos.
   -------------------------------------------------------------------- */

/** Huesos H36M en orden desde la raíz: [padre, hijo]. */
const HUESOS = Object.freeze([
  [0, 1], [1, 2], [2, 3], [0, 4], [4, 5], [5, 6],
  [0, 7], [7, 8], [8, 9], [9, 10], [8, 11], [11, 12], [12, 13], [8, 14], [14, 15], [15, 16],
]);
/** Pares izquierda/derecha (índices en HUESOS) que deben medir lo mismo. */
const PARES = Object.freeze([[0, 3], [1, 4], [2, 5], [10, 13], [11, 14], [12, 15]]);

const LARGOS_CONFIG = Object.freeze({ visMin: 0.5, ventana: 150, minMuestras: 8 });

/**
 * @returns {{aplicar: (pts: Array<{x,y,z,v}>) => Array<{x,y,z,v}>, largos: () => Array<number|null>, reiniciar: () => void}}
 */
function crearLargosFijos(cfg = LARGOS_CONFIG) {
  let muestras = HUESOS.map(() => []);
  const reiniciar = () => { muestras = HUESOS.map(() => []); };
  const largo = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
  const bien = (p) => p && fin(p.x) && fin(p.y) && visDe(p) >= cfg.visMin;
  const mediana = (xs) => { const a = xs.slice().sort((p, q) => p - q), m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

  const largos = () => {
    const med = muestras.map((xs) => (xs.length >= cfg.minMuestras ? mediana(xs) : null));
    const out = med.slice();
    for (const [i, j] of PARES) {
      if (med[i] != null && med[j] != null) out[i] = out[j] = (med[i] + med[j]) / 2;
      else if (med[i] != null) out[j] = med[i];
      else if (med[j] != null) out[i] = med[j];
    }
    return out;
  };

  return {
    aplicar(pts) {
      if (!Array.isArray(pts) || pts.length < 17) return pts;
      HUESOS.forEach(([a, b], k) => {
        if (bien(pts[a]) && bien(pts[b])) {
          const L = largo(pts[a], pts[b]);
          if (L > 1e-4) { muestras[k].push(L); if (muestras[k].length > cfg.ventana) muestras[k].shift(); }
        }
      });
      const Ls = largos();
      const out = pts.map((p) => (p ? { ...p } : p));
      HUESOS.forEach(([a, b], k) => {
        const L = Ls[k], pa = pts[a], pb = pts[b];
        if (L == null || !pa || !pb || ![pa.x, pa.y, pb.x, pb.y].every(fin)) return;
        const dx = pb.x - pa.x, dy = pb.y - pa.y, dz = (pb.z || 0) - (pa.z || 0), n = Math.hypot(dx, dy, dz);
        if (!(n > 1e-6)) return;
        // El hijo cuelga del padre YA corregido, con la dirección original y el largo aprendido.
        out[b].x = out[a].x + (dx / n) * L;
        out[b].y = out[a].y + (dy / n) * L;
        out[b].z = (out[a].z || 0) + (dz / n) * L;
      });
      return out;
    },
    largos,
    reiniciar,
  };
}

export { ESTAB_CONFIG, crearEstabilizador, LARGOS_CONFIG, crearLargosFijos };
