// FitGram v0 — src/dominio/esqueleto.mjs
//
// Mapas de articulaciones (BlazePose 33 → Human3.6M 17 / COCO 17), PoseFrame → Joints, suavizado 1€,
// el modelo de pose puro. El dibujo 2D está en ui/esqueleto-2d.mjs, el visor 3D en ui/vista-3d.mjs y el
// elevador 2D→3D en infra/lifter.mjs.
//
// Reglas del módulo (CONTRACT.md): ES2022, sin dependencias, sin tocar el DOM al cargar el módulo,
// funciona igual en Node 22 y en navegadores de celular.
//
// Convenciones de coordenadas en todo el archivo:
// - `lm`    : coordenadas de imagen normalizadas, x,y en [0,1], y HACIA ABAJO, sin espejo (MediaPipe).
// - `world` : metros, origen = centro de caderas, x a la derecha, y HACIA ABAJO, z profundidad (z menor = más cerca).
// - el visor 3D usa por dentro un sistema con y HACIA ARRIBA: X = x, Y = -y, Z = -z (dextrógiro; la
//   cámara de la vista "frente" está en +Z mirando hacia -Z, como la cámara del teléfono).

/**
 * Constantes ajustables de esqueleto.mjs, agrupadas y congeladas (CONTRACT: un objeto congelado por módulo).
 * - `headFactor`: coronilla ≈ centroOrejas + headFactor × (centroOrejas − tórax).
 * - `minVisibility`: bajo esto, articulaciones y huesos se dibujan tenues y punteados.
 * - `colors`: convención de captura de movimiento (izquierda del sujeto azul, derecha naranja, eje gris).
 * - `smoother`: valores por defecto de PoseSmoother (filtro 1€, Casiez 2012) ajustados para pose a ~30 fps.
 * - `draw2D` / `view3D`: estilos de dibujo (px de CSS salvo que se diga; tamaños 3D en metros).
 * - `lifter`: valores por defecto del elevador VideoPose3D.
 * @type {Readonly<object>}
 */
const SKELETON_CONFIG = Object.freeze({
  headFactor: 0.45,
  minVisibility: 0.5,
  colors: Object.freeze({ left: '#2F9BD3', right: '#E8613C', axial: '#8A96A3' }),
  smoother: Object.freeze({
    lm: Object.freeze({ minCutoff: 1.0, beta: 20 }),    // unidades de imagen normalizadas (velocidad en unidades/s)
    world: Object.freeze({ minCutoff: 1.0, beta: 10 }), // metros (velocidad en m/s)
    dCutoff: 1.0,
  }),
  draw2D: Object.freeze({
    boneWidth: 4.5, outlineWidth: 1.25, outlineColor: 'rgba(8,12,18,0.72)',
    jointRadius: 4, ringWidth: 1.5, ringColor: 'rgba(255,255,255,0.92)',
    footWidthFactor: 0.7, fadedAlpha: 0.38, dash: 6,
    highlightFactor: 2.0, angleRadius: 34, angleFill: 'rgba(255,255,255,0.32)',
    labelFont: '700 {px}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    labelSize: 18, labelColor: '#FFFFFF', labelOutline: 'rgba(8,12,18,0.85)',
  }),
  view3D: Object.freeze({
    fovDeg: 32,                 // campo visual en el lado más corto del canvas
    near: 0.05, minDistance: 1.2, maxDistance: 12, minDepth: 0.6,
    radiusDistance: 3.0,        // cámara a ≥ 3 radios del cuerpo del objetivo (limita la distorsión de perspectiva)
    framing: 0.85,              // los extremos del cuerpo pueden llegar al 85 % de media vista
    background: '#0E1318',
    ankleHeight: 0.08, floorClearance: 0.03, // suelo = mín(tobillo más bajo − 8 cm, articulación más baja − 3 cm)
    gridStep: 0.25, gridHalf: 2.0, gridAlphas: Object.freeze([0.28, 0.18, 0.10, 0.045]), gridRGB: '255,255,255',
    spotAlpha: 0.08, shadowAlpha: 0.24,
    boneRadius: 0.022, jointRadius: 0.03, headRadius: 0.1, minPx: 1.5, maxPx: 16, depthDarken: 0.5,
    fadedAlpha: 0.35, outline: 'rgba(4,7,10,0.55)', ring: 'rgba(255,255,255,0.85)', gloss: 'rgba(255,255,255,0.22)',
    easeSeconds: 0.18, followSeconds: 0.8, fitSeconds: 1.0, autoRotateSpeed: 0.35, // rad/s
    dragPerSide: Math.PI,       // radianes de órbita por arrastre a lo ancho del lado más corto del canvas
    pitchMin: -0.2, pitchMax: 1.5,
    tapSlopPx: 10, tapMaxMs: 300, doubleTapMs: 350,
  }),
  lifter: Object.freeze({ receptiveField: 243, refHeight: 1000 }),
});

/**
 * Nombre de punto de MediaPipe BlazePose → índice (33 puntos; "l_" = la izquierda del sujeto).
 * @type {Readonly<Record<string, number>>}
 */
const BP = Object.freeze({
  nose: 0, l_eye_inner: 1, l_eye: 2, l_eye_outer: 3, r_eye_inner: 4, r_eye: 5, r_eye_outer: 6,
  l_ear: 7, r_ear: 8, mouth_l: 9, mouth_r: 10, l_shoulder: 11, r_shoulder: 12,
  l_elbow: 13, r_elbow: 14, l_wrist: 15, r_wrist: 16, l_pinky: 17, r_pinky: 18,
  l_index: 19, r_index: 20, l_thumb: 21, r_thumb: 22, l_hip: 23, r_hip: 24,
  l_knee: 25, r_knee: 26, l_ankle: 27, r_ankle: 28, l_heel: 29, r_heel: 30,
  l_foot: 31, r_foot: 32,
});

const H36M_NAMES = Object.freeze([
  'pelvis', 'r_hip', 'r_knee', 'r_ankle', 'l_hip', 'l_knee', 'l_ankle', 'spine', 'thorax',
  'neck_nose', 'head', 'l_shoulder', 'l_elbow', 'l_wrist', 'r_shoulder', 'r_elbow', 'r_wrist',
]);
const H36M_PARENTS = Object.freeze([-1, 0, 1, 2, 0, 4, 5, 0, 7, 8, 9, 8, 11, 12, 8, 14, 15]);

/**
 * Esqueleto Human3.6M de 17 articulaciones en el orden de VideoPose3D.
 * - `names[i]`, `parents[i]` (−1 para la raíz `pelvis`),
 * - `left` / `right`: índices de los miembros izquierdos/derechos del sujeto (joints_left/right de VideoPose3D),
 * - `bones`: 16 pares de índices `[padre, hijo]`.
 * @type {Readonly<{names: string[], parents: number[], left: number[], right: number[], bones: number[][]}>}
 */
const H36M = Object.freeze({
  names: H36M_NAMES,
  parents: H36M_PARENTS,
  left: Object.freeze([4, 5, 6, 11, 12, 13]),
  right: Object.freeze([1, 2, 3, 14, 15, 16]),
  bones: Object.freeze(H36M_PARENTS.flatMap((p, i) => (p >= 0 ? [Object.freeze([p, i])] : []))),
});

/**
 * Los 17 índices de BlazePose en el orden de puntos COCO (nariz, ojo i/d, oreja i/d, hombro i/d,
 * codo i/d, muñeca i/d, cadera i/d, rodilla i/d, tobillo i/d) — la entrada 2D de
 * `pretrained_h36m_detectron_coco.bin` de VideoPose3D (puntos COCO de Detectron).
 * @type {ReadonlyArray<number>}
 */
const COCO17_FROM_BLAZEPOSE = Object.freeze([0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]);

// Índice H36M por nombre, y el lado de dibujo ('left' | 'right' | 'axial') de cada articulación.
const HI = Object.freeze(Object.fromEntries(H36M_NAMES.map((n, i) => [n, i])));
const H_SIDE = Object.freeze(H36M_NAMES.map((_, i) =>
  (H36M.left.includes(i) ? 'left' : H36M.right.includes(i) ? 'right' : 'axial')));

// Nombres de articulaciones que entrega toJoints() (CONTRACT `Joints`).
// Las orejas, las comisuras de la boca y los nudillos del índice y el meñique se agregaron para las pruebas con barra
// (v1 de José, 26-nov-2026): la boca da el mentón de las dominadas y los nudillos, la línea de la barra.
const JOINT_NAMES = Object.freeze([
  'nose', 'l_ear', 'r_ear', 'mouth_l', 'mouth_r', 'l_shoulder', 'r_shoulder', 'l_elbow', 'r_elbow', 'l_wrist', 'r_wrist',
  'l_index', 'r_index', 'l_pinky', 'r_pinky', 'l_hip', 'r_hip',
  'l_knee', 'r_knee', 'l_ankle', 'r_ankle', 'l_heel', 'r_heel', 'l_foot', 'r_foot',
]);

/**
 * Convierte un PoseFrame en la estructura `Joints` que usa ejercicios.mjs.
 * - `j2[name] = { x: lm.x * aspect, y: lm.y, v }` (unidades de imagen corregidas por aspecto, y hacia abajo),
 * - `j3[name] = { x, y, z, v }` copiado de `frame.world` (metros, y hacia abajo) o `j3 = null`,
 * - `v = visibility ?? 1`. Los puntos que faltan quedan `{ x: NaN, y: NaN, (z: NaN), v: 0 }`.
 * @param {{t:number, lm:Array<object>, world?:Array<object>|null, aspect:number}} frame
 * @returns {{j2: Record<string, {x:number,y:number,v:number}>, j3: Record<string, {x:number,y:number,z:number,v:number}>|null, t:number}}
 */
function toJoints(frame) {
  const lm = frame && Array.isArray(frame.lm) ? frame.lm : null;
  const world = frame && Array.isArray(frame.world) && frame.world.length ? frame.world : null;
  const aspect = frame && Number.isFinite(frame.aspect) && frame.aspect > 0 ? frame.aspect : 1;
  const j2 = {};
  const j3 = world ? {} : null;
  for (const name of JOINT_NAMES) {
    const i = BP[name];
    const p = lm ? lm[i] : null;
    j2[name] = p ? { x: p.x * aspect, y: p.y, v: p.visibility ?? 1 } : { x: NaN, y: NaN, v: 0 };
    if (j3) {
      const q = world[i];
      j3[name] = q ? { x: q.x, y: q.y, z: q.z, v: q.visibility ?? 1 } : { x: NaN, y: NaN, z: NaN, v: 0 };
    }
  }
  return { j2, j3, t: frame ? frame.t : NaN };
}

// Receta de cada articulación H36M como suma ponderada de puntos BlazePose: [índices, pesos].
const HEAD_K = SKELETON_CONFIG.headFactor;
const H36M_RECIPE = Object.freeze([
  [[23, 24], [0.5, 0.5]],                                         // 0 pelvis = centro de caderas
  [[24], [1]], [[26], [1]], [[28], [1]],                          // 1-3 pierna derecha
  [[23], [1]], [[25], [1]], [[27], [1]],                          // 4-6 pierna izquierda
  [[23, 24, 11, 12], [0.25, 0.25, 0.25, 0.25]],                   // 7 columna = punto medio(pelvis, tórax)
  [[11, 12], [0.5, 0.5]],                                         // 8 tórax = centro de hombros
  [[0], [1]],                                                     // 9 neck_nose = nariz
  [[7, 8, 11, 12], [(1 + HEAD_K) / 2, (1 + HEAD_K) / 2, -HEAD_K / 2, -HEAD_K / 2]], // 10 coronilla
  [[11], [1]], [[13], [1]], [[15], [1]],                          // 11-13 brazo izquierdo
  [[12], [1]], [[14], [1]], [[16], [1]],                          // 14-16 brazo derecho
].map((r) => Object.freeze(r)));

/** Visibilidad de un punto: `visibility` de MediaPipe, o un `v` ya convertido, si no 1. */
function visOf(p) {
  return p.visibility ?? p.v ?? 1;
}

/**
 * Convierte 33 puntos BlazePose (`lm` 2D o `world` 3D) en las 17 articulaciones Human3.6M.
 * Derivadas: pelvis = centro de caderas; tórax = centro de hombros; columna = punto medio pelvis–tórax;
 * neck_nose = nariz; cabeza (coronilla) = centroOrejas + 0,45 × (centroOrejas − tórax). Las demás van directo.
 * `z` se mantiene si todos los puntos que aportan tienen z numérica; `v` = visibilidad media de esos puntos.
 * Una articulación a la que le falta un punto queda `{ x: NaN, y: NaN, v: 0 }` (nunca lanza error).
 * @param {Array<{x:number,y:number,z?:number,visibility?:number,v?:number}>} points
 * @returns {Array<{x:number,y:number,z?:number,v:number}>} 17 puntos en orden H36M
 */
function blazeposeToH36M(points) {
  const out = new Array(17);
  for (let j = 0; j < 17; j++) {
    const [idx, w] = H36M_RECIPE[j];
    let x = 0, y = 0, z = 0, v = 0, hasZ = true, ok = true;
    for (let k = 0; k < idx.length; k++) {
      const p = points ? points[idx[k]] : null;
      if (!p) { ok = false; break; }
      x += w[k] * p.x;
      y += w[k] * p.y;
      if (typeof p.z === 'number') z += w[k] * p.z; else hasZ = false;
      v += visOf(p);
    }
    if (!ok) out[j] = { x: NaN, y: NaN, v: 0 };
    else out[j] = hasZ ? { x, y, z, v: v / idx.length } : { x, y, v: v / idx.length };
  }
  return out;
}

function isPair(a) {
  return a != null && typeof a[0] === 'number';
}

/**
 * Normalización de pantalla de VideoPose3D (`common/camera.py`): `X / w * 2 − [1, h / w]`, o sea x en
 * [0, w] → [−1, 1] e y escalada por el mismo factor (se mantiene la proporción, centro de la imagen → 0).
 * Acepta un arreglo de pares de píxeles `[x, y]` (devuelve un arreglo nuevo de pares) o un solo par.
 * @param {Array<number[]>|number[]} xyPixels
 * @param {number} w ancho de la imagen en píxeles
 * @param {number} h alto de la imagen en píxeles
 * @returns {Array<number[]>|number[]}
 */
function normalizeScreenCoordinates(xyPixels, w, h) {
  if (!(w > 0) || !(h > 0)) throw new RangeError('normalizeScreenCoordinates: w and h must be > 0');
  const f = (p) => [p[0] / w * 2 - 1, p[1] / w * 2 - h / w];
  return isPair(xyPixels) ? f(xyPixels) : Array.from(xyPixels, f);
}

/**
 * Inversa de {@link normalizeScreenCoordinates} (`image_coordinates` de VideoPose3D):
 * `(X + [1, h / w]) * w / 2`. Las mismas formas de entrada (arreglo de pares o un solo par).
 * @param {Array<number[]>|number[]} xyNorm
 * @param {number} w ancho de la imagen en píxeles
 * @param {number} h alto de la imagen en píxeles
 * @returns {Array<number[]>|number[]} coordenadas en píxeles
 */
function imageCoordinates(xyNorm, w, h) {
  if (!(w > 0) || !(h > 0)) throw new RangeError('imageCoordinates: w and h must be > 0');
  const f = (p) => [(p[0] + 1) * w / 2, (p[1] + h / w) * w / 2];
  return isPair(xyNorm) ? f(xyNorm) : Array.from(xyNorm, f);
}

// ───────────────────────────── Suavizado (filtro 1€) ─────────────────────────────

const TWO_PI = 2 * Math.PI;
const DEFAULT_DT = 1 / 30; // período de muestreo supuesto cuando no llega una marca de tiempo usable

/** Factor de suavizado exponencial de un pasa-bajos de primer orden en `cutoff` Hz con paso `dt` s. */
function smoothingAlpha(cutoff, dt) {
  const tau = 1 / (TWO_PI * cutoff);
  return 1 / (1 + tau / dt);
}

/**
 * Filtro 1€ escalar (Casiez, Roussel y Vogel, CHI 2012): un pasa-bajos adaptativo cuyo corte
 * crece con la velocidad (filtrada) — `cutoff = minCutoff + beta · |dx/dt|` — así quita el
 * temblor en reposo (`minCutoff` bajo) y mantiene poco retraso en movimientos rápidos (`beta` más alto).
 * Unidades: `minCutoff` y `dCutoff` en Hz, `beta` en 1/(unidad del valor), marcas de tiempo en segundos.
 * Los valores no finitos pasan sin tocar el estado; una marca repetida o más vieja devuelve la
 * última salida; sin marca de tiempo supone 30 Hz.
 */
class OneEuroFilter {
  /**
   * @param {{minCutoff?:number, beta?:number, dCutoff?:number}} [opts]
   *   minCutoff (Hz, por defecto 1), beta (por defecto 0 = pasa-bajos simple), dCutoff (Hz, por defecto 1).
   */
  constructor({ minCutoff = 1, beta = 0, dCutoff = 1 } = {}) {
    if (!(minCutoff > 0) || !(dCutoff > 0) || !(beta >= 0)) {
      throw new RangeError('OneEuroFilter: minCutoff, dCutoff must be > 0 and beta >= 0');
    }
    /** @type {number} */ this.minCutoff = minCutoff;
    /** @type {number} */ this.beta = beta;
    /** @type {number} */ this.dCutoff = dCutoff;
    this.reset();
  }

  /** Olvida la historia; la próxima muestra se devuelve sin cambios. */
  reset() {
    this._x = NaN;   // último valor filtrado
    this._dx = 0;    // última derivada filtrada (unidades/s)
    this._t = NaN;   // última marca de tiempo (s)
    this._has = false;
  }

  /** Último valor filtrado (NaN antes de la primera muestra). @type {number} */
  get value() {
    return this._x;
  }

  /**
   * Filtra una muestra.
   * @param {number} value muestra cruda
   * @param {number} [tSeconds] marca de tiempo en segundos (siempre creciente)
   * @returns {number} valor filtrado
   */
  filter(value, tSeconds) {
    if (!Number.isFinite(value)) return value;
    const t = Number.isFinite(tSeconds) ? tSeconds : (this._has ? this._t + DEFAULT_DT : 0);
    if (!this._has) {
      this._x = value; this._dx = 0; this._t = t; this._has = true;
      return value;
    }
    const dt = t - this._t;
    if (!(dt > 0)) return this._x; // marca de tiempo repetida o desordenada
    const dx = (value - this._x) / dt;
    this._dx += smoothingAlpha(this.dCutoff, dt) * (dx - this._dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this._dx);
    this._x += smoothingAlpha(cutoff, dt) * (value - this._x);
    this._t = t;
    return this._x;
  }
}

/**
 * Suaviza un PoseFrame por punto y por eje con filtros 1€: `lm` x,y,z (unidades de imagen
 * normalizadas) y `world` x,y,z (metros) usan ajustes distintos. Los valores por defecto
 * (`SKELETON_CONFIG.smoother`) están ajustados para MediaPipe a ~30 fps. Medido en
 * `test/esqueleto.test.mjs`: en reposo divide el ruido por 2,7, y en una bajada de flexión
 * (0,6 unidades/s) se arrastra 0,35 cuadros. Tras un hueco largo —la cámara se queda
 * pegada— el paso de tiempo grande hace que el filtro siga el dato nuevo casi sin promediar
 * con el viejo, que es lo que corresponde cuando ya hay poca información.
 * `smooth()` nunca cambia su entrada; `visibility` y los demás campos pasan tal cual.
 * Un `world` ausente (null) pasa tal cual y sus filtros no se tocan. Si el tiempo retrocede
 * (clip nuevo, vuelta del demo) el suavizador se reinicia solo.
 */
class PoseSmoother {
  /**
   * @param {{lm?:{minCutoff?:number,beta?:number}, world?:{minCutoff?:number,beta?:number}, dCutoff?:number}} [opts]
   */
  constructor(opts = {}) {
    const d = SKELETON_CONFIG.smoother;
    const pick = (o, def) => ({ minCutoff: o?.minCutoff ?? def.minCutoff, beta: o?.beta ?? def.beta });
    /** Ajustes vigentes. */
    this.opts = { lm: pick(opts.lm, d.lm), world: pick(opts.world, d.world), dCutoff: opts.dCutoff ?? d.dCutoff };
    this._lm = [];    // por índice de punto: [fx, fy, fz]
    this._world = [];
    this._lastT = NaN; // ms
  }

  /** Borra todo el estado de los filtros (llamar al empezar una sesión o clip nuevo). */
  reset() {
    this._lm.length = 0;
    this._world.length = 0;
    this._lastT = NaN;
  }

  /**
   * Devuelve una copia suavizada de `frame` (`{ ...frame, lm: [...], world: [...] | null }`).
   * @param {{t:number, lm:Array<object>, world?:Array<object>|null, aspect:number}} frame
   * @returns {object} new PoseFrame
   */
  smooth(frame) {
    if (!frame || typeof frame !== 'object') return frame;
    let tMs = Number(frame.t);
    if (Number.isFinite(tMs) && tMs < this._lastT) this.reset();
    if (!Number.isFinite(tMs)) tMs = Number.isFinite(this._lastT) ? this._lastT + DEFAULT_DT * 1000 : 0;
    const tSec = tMs / 1000;
    const out = { ...frame };
    if (Array.isArray(frame.lm)) out.lm = this._smoothList(frame.lm, this._lm, this.opts.lm, tSec);
    if (Array.isArray(frame.world)) out.world = this._smoothList(frame.world, this._world, this.opts.world, tSec);
    this._lastT = tMs;
    return out;
  }

  /** @private */
  _smoothList(list, bank, o, tSec) {
    const out = new Array(list.length);
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p || typeof p !== 'object') { out[i] = p; continue; }
      let f = bank[i];
      if (!f) {
        const fo = { minCutoff: o.minCutoff, beta: o.beta, dCutoff: this.opts.dCutoff };
        f = bank[i] = [new OneEuroFilter(fo), new OneEuroFilter(fo), new OneEuroFilter(fo)];
      }
      const q = { ...p };
      q.x = f[0].filter(p.x, tSec);
      q.y = f[1].filter(p.y, tSec);
      if (typeof p.z === 'number') q.z = f[2].filter(p.z, tSec);
      out[i] = q;
    }
    return out;
  }
}

/* Avisos en el cuerpo (29-nov, pedido de Elías): cuando la app corrige, la parte responsable se pone roja.
   Casillas: 0 pelvis, 1/4 caderas, 2/5 rodillas, 3/6 tobillos, 7 columna, 8 tórax, 9 nariz, 10 cabeza,
   11/14 hombros, 12/15 codos, 13/16 muñecas, 17-20 pies. */
const ZONAS = Object.freeze({
  brazos: Object.freeze([11, 12, 13, 14, 15, 16]),
  piernas: Object.freeze([1, 2, 3, 4, 5, 6, 17, 18, 19, 20]),
  tronco: Object.freeze([0, 1, 4, 7, 8]),
  cabeza: Object.freeze([8, 9, 10]),
});

/** Zona del cuerpo que corresponde a un aviso del analizador (textos de EX_CONFIG.msg), o null. */
function zonaDeAviso(msg, M) {
  if (!msg || !M) return null;
  if ([M.extend, M.lower, M.extendDown, M.extendUp, M.dipDepth, M.plankArms].includes(msg)) return 'brazos';
  if ([M.depth, M.standUp, M.kneesStraight, M.noKick, M.noSwing].includes(msg)) return 'piernas';
  if ([M.hipLow, M.hipHigh, M.raiseHip, M.lowerHip, M.standTall].includes(msg)) return 'tronco';
  if (msg === M.chinOver) return 'cabeza';
  return null;
}

/* Lado oculto (29-nov, pedido de Elías). De perfil, el brazo y la pierna del lado lejano quedan tapados y MediaPipe
   los adivina: saltan y se doblan raro, y Vector se ve mal justo durante la evaluación. Si un lado se ve y el otro no,
   el oculto se dibuja copiando el visible, desplazado lo mismo que su hombro o su cadera (de perfil los dos brazos y las
   dos piernas van casi paralelos). Sigue tenue y punteado, porque es una estimación. Solo afecta el dibujo: la medición
   ya usa el lado que mejor se ve. */
const CADENAS_OCULTAS = Object.freeze([
  // [ancla izquierda, ancla derecha, partes izquierdas, partes derechas] en índices BlazePose
  [11, 12, [13, 15, 17, 19, 21], [14, 16, 18, 20, 22]],          // brazo: codo, muñeca, meñique, índice, pulgar
  [23, 24, [25, 27, 29, 31], [26, 28, 30, 32]],                  // pierna: rodilla, tobillo, talón, punta del pie
]);

/** Copia de `lm` con el brazo y la pierna ocultos rehechos a partir del lado visible (ver arriba). */
function completarLadoOculto(lm, minVis = SKELETON_CONFIG.minVisibility) {
  if (!Array.isArray(lm) || lm.length < 33) return lm;
  const vis = (i) => (lm[i] ? visOf(lm[i]) : 0);
  const ok = (i) => lm[i] && Number.isFinite(lm[i].x) && Number.isFinite(lm[i].y);
  const media = (ids) => ids.reduce((a, i) => a + vis(i), 0) / ids.length;
  let out = lm;
  for (const [al, ar, il, ir] of CADENAS_OCULTAS) {
    const vl = media(il.slice(0, 2)), vr = media(ir.slice(0, 2));   // codo y muñeca / rodilla y tobillo deciden
    let cerca, lejos, ac, aj;
    if (vl >= minVis && vr < minVis) { cerca = il; lejos = ir; ac = al; aj = ar; }
    else if (vr >= minVis && vl < minVis) { cerca = ir; lejos = il; ac = ar; aj = al; }
    else continue;
    if (!ok(ac) || !ok(aj)) continue;
    const dx = lm[aj].x - lm[ac].x, dy = lm[aj].y - lm[ac].y;
    const dz = Number.isFinite(lm[aj].z) && Number.isFinite(lm[ac].z) ? lm[aj].z - lm[ac].z : 0;
    if (out === lm) out = lm.slice();
    cerca.forEach((ic, k) => {
      if (!ok(ic)) return;
      const p = lm[ic], q = { ...p, x: p.x + dx, y: p.y + dy, visibility: Math.min(vis(lejos[k]), minVis * 0.99) };
      if (Number.isFinite(p.z)) q.z = p.z + dz;
      delete q.v;
      out[lejos[k]] = q;
    });
  }
  return out;
}

export { SKELETON_CONFIG, ZONAS, zonaDeAviso, completarLadoOculto, BP, H36M, COCO17_FROM_BLAZEPOSE, toJoints, blazeposeToH36M, normalizeScreenCoordinates, imageCoordinates, OneEuroFilter, PoseSmoother, H36M_PARENTS, H_SIDE, TWO_PI, visOf, HI };
