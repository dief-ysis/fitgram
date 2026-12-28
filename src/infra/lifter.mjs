// FitGram — «elevador» 2D→3D: puntos de mundo de MediaPipe hoy, VideoPose3D (ONNX) en la fase 2.

import { SKELETON_CONFIG, H36M, COCO17_FROM_BLAZEPOSE, blazeposeToH36M, normalizeScreenCoordinates } from '../dominio/esqueleto.mjs';

// ───────────────────────────── Elevadores 2D → 3D ─────────────────────────────

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/**
 * Crea un elevador 2D→3D. Los dos tipos comparten una interfaz:
 * `{ kind, ready, push(frame), lift(frame) → points | null, liftAsync(frame?) → Promise<points | null>, reset() }`
 * donde points = 17 articulaciones Human3.6M `{x, y, z, v}` en metros, ejes de MediaPipe (x a la derecha,
 * y HACIA ABAJO, z profundidad), origen en la pelvis (= centro de caderas), listas para View3D#setPose.
 * - 'mediapipe' (v0): `lift(frame)` = blazeposeToH36M(frame.world); null si falta frame.world.
 *   Sin estado, siempre listo.
 * - 'videopose3d' (fase 2): un {@link VideoPose3DLifter} (opts como su constructor); devuelve null
 *   hasta que se fija una sesión ONNX con setSession(). Los pesos son CC BY-NC 4.0 (no comercial).
 * @param {'mediapipe'|'videopose3d'} [kind='mediapipe']
 * @param {object} [opts] opciones de VideoPose3DLifter
 * @returns {{kind:string, ready:boolean, push:Function, lift:Function, liftAsync:Function, reset:Function}}
 */
function createLifter(kind = 'mediapipe', opts = {}) {
  if (kind === 'videopose3d') return new VideoPose3DLifter(opts);
  if (kind !== 'mediapipe') throw new RangeError(`createLifter: unknown kind "${kind}"`);
  const lift = (frame) => (frame && Array.isArray(frame.world) && frame.world.length ? blazeposeToH36M(frame.world) : null);
  let last = null;
  return {
    kind: 'mediapipe',
    ready: true,
    push(frame) { last = frame || null; },
    lift,
    async liftAsync(frame) { return lift(frame || last); },
    reset() { last = null; },
  };
}

/**
 * Elevador de la fase 2: VideoPose3D (Pavllo et al., CVPR 2019 — convoluciones temporales dilatadas sobre
 * puntos 2D) exportado a ONNX con `tools/export_videopose3d_onnx.py` y corrido con onnxruntime-web.
 * Entrada: puntos COCO-17 (tomados de `lm` de BlazePose) de los últimos `receptiveField` cuadros,
 * normalizados como en VideoPose3D (normalizeScreenCoordinates sobre una imagen nominal de refHeight·aspect ×
 * refHeight; el resultado no depende de refHeight). Entrada/salida del modelo: `[1, RF, 17, 2]` → `[1, 1, 17, 3]`.
 * Salida: 17 articulaciones H36M en el espacio de cámara de VideoPose3D (metros, relativas a la raíz, x a la
 * derecha, y hacia abajo, z adelante — los mismos ejes y orientación que world de MediaPipe), centradas en la raíz.
 *
 * LICENCIA Y VALIDEZ: los pesos preentrenados (`pretrained_h36m_detectron_coco.bin`) son
 * CC BY-NC 4.0 — solo uso no comercial. Se entrenaron con Human3.6M (acciones cotidianas de pie,
 * 4 cámaras fijas, 50 fps) y nunca han visto flexiones, planchas ni otros ejercicios en el suelo: la fase 2
 * tiene que ajustar y/o validar el modelo con videos de FitGram antes de que algún resultado dependa de él.
 *
 * Tiempos: el modelo de referencia (simétrico) predice el cuadro del CENTRO de su ventana. Con
 * `window: 'causal'` (por defecto; exacto para un modelo entrenado con causal=True) la ventana son los
 * últimos RF cuadros, así un modelo simétrico se atrasa (RF−1)/2 cuadros (4 s a 30 fps con RF 243).
 * `window: 'edge'` centra el cuadro más nuevo y lo repite en la mitad futura (el relleno de borde de
 * VideoPose3D al final de una secuencia): sin atraso, algo menos preciso. No se hace aquí: el aumento por
 * volteo de VideoPose3D al predecir, ni llevar la entrada de 30 fps a los 50 fps del entrenamiento.
 */
class VideoPose3DLifter {
  /**
   * @param {{receptiveField?: 243|81|27, refHeight?: number, window?: 'causal'|'edge'}} [opts]
   */
  constructor(opts = {}) {
    const d = SKELETON_CONFIG.lifter;
    const rf = opts.receptiveField ?? d.receptiveField;
    if (![27, 81, 243].includes(rf)) throw new RangeError('VideoPose3DLifter: receptiveField must be 27, 81 or 243');
    /** @type {'videopose3d'} */ this.kind = 'videopose3d';
    /** Cuadros de contexto 2D por predicción (3^bloques). @type {number} */ this.receptiveField = rf;
    /** Alto nominal del cuadro (px) para pasar de píxeles a normalizado. @type {number} */
    this.refHeight = opts.refHeight ?? d.refHeight;
    /** Alineación de la ventana, ver la descripción de la clase. @type {'causal'|'edge'} */
    this.window = opts.window === 'edge' ? 'edge' : 'causal';
    /** Verdadero una vez que se llamó setSession(). @type {boolean} */ this.ready = false;
    /** InferenceSession de onnxruntime-web (null hasta fijarla). */ this.session = null;
    /** Espacio de nombres de onnxruntime-web (null hasta fijarlo). */ this.ort = null;
    /** Último error de inferencia de lift() (null si no hay). */ this.error = null;
    this._buf = new Float32Array(rf * 34); // búfer en anillo: COCO-17 normalizado (x, y) por cuadro
    this._head = 0;  // próxima casilla a escribir
    this._count = 0; // cuadros guardados (≤ rf)
    this._vis = null; // visibilidades H36M del cuadro más nuevo
    this._last = null;
    this._lastPushT = NaN;
    this._busy = false;
  }

  /** Cuadros guardados ahora (≤ receptiveField). @type {number} */
  get length() {
    return this._count;
  }

  /** Borra los cuadros guardados y el último resultado (clip o sesión nueva). */
  reset() {
    this._head = 0; this._count = 0; this._vis = null; this._last = null; this._lastPushT = NaN;
  }

  /**
   * Agrega un cuadro al búfer en anillo. Se ignoran: cuadros sin 33 puntos y un cuadro con el mismo `t`
   * que el anterior (así llamar lift() dos veces para un cuadro no hace daño). Una coordenada no finita
   * repite el valor del cuadro anterior (0 en el primero).
   * @param {{t?: number, lm: Array<{x:number, y:number, visibility?:number}>, aspect: number}} frame PoseFrame
   * @returns {boolean} true si el cuadro se agregó
   */
  push(frame) {
    const lm = frame && frame.lm;
    if (!Array.isArray(lm) || lm.length < 33) return false;
    if (Number.isFinite(frame.t) && frame.t === this._lastPushT) return false;
    this._lastPushT = frame.t;
    const aspect = Number.isFinite(frame.aspect) && frame.aspect > 0 ? frame.aspect : 1;
    const h = this.refHeight, w = h * aspect;
    const px = COCO17_FROM_BLAZEPOSE.map((i) => (lm[i] ? [lm[i].x * w, lm[i].y * h] : [NaN, NaN]));
    const xy = normalizeScreenCoordinates(px, w, h);
    const rf = this.receptiveField, o = this._head * 34, prev = ((this._head + rf - 1) % rf) * 34;
    for (let k = 0; k < 34; k++) {
      const v = xy[k >> 1][k & 1];
      this._buf[o + k] = Number.isFinite(v) ? v : (this._count ? this._buf[prev + k] : 0);
    }
    this._head = (this._head + 1) % rf;
    this._count = Math.min(this._count + 1, rf);
    this._vis = blazeposeToH36M(lm).map((p) => p.v);
    return true;
  }

  /**
   * La entrada del modelo para los cuadros guardados, del más viejo al más nuevo: Float32Array(RF × 17 × 2).
   * 'causal': los últimos RF cuadros, rellenados a la izquierda repitiendo el más viejo mientras haya menos.
   * 'edge': los últimos (RF+1)/2 cuadros (rellenados igual), luego (RF−1)/2 copias del más nuevo.
   * @returns {Float32Array|null} null si no se ha agregado ningún cuadro
   */
  inputData() {
    const rf = this.receptiveField, n = this._count;
    if (!n) return null;
    const out = new Float32Array(rf * 34);
    const past = this.window === 'edge' ? (rf + 1) / 2 : rf; // casillas de la ventana hasta el cuadro más nuevo
    const oldest = (this._head - n + rf) % rf;
    for (let k = 0; k < rf; k++) {
      const idx = clamp(k + n - past, 0, n - 1); // cuadro guardado para la casilla k (con relleno de borde a ambos lados)
      const slot = ((oldest + idx) % rf) * 34;
      out.set(this._buf.subarray(slot, slot + 34), k * 34);
    }
    return out;
  }

  /**
   * Fija la sesión ONNX, p. ej. `lifter.setSession(await ort.InferenceSession.create(url), ort)`.
   * @param {{inputNames: string[], outputNames?: string[], run: Function}} session onnxruntime-web InferenceSession
   * @param {{Tensor: Function}} ort el espacio de nombres de onnxruntime-web (se usa como `new ort.Tensor('float32', data, dims)`)
   */
  setSession(session, ort) {
    if (!session || typeof session.run !== 'function' || !ort || typeof ort.Tensor !== 'function') {
      throw new TypeError('VideoPose3DLifter.setSession: an InferenceSession and the ort namespace are required');
    }
    this.session = session;
    this.ort = ort;
    this.ready = true;
  }

  /**
   * Corre el modelo sobre la ventana guardada (agregando antes `frame` si viene).
   * @param {object} [frame] PoseFrame para agregar antes de correr
   * @returns {Promise<Array<{x:number, y:number, z:number, v:number}>|null>} 17 articulaciones H36M, metros,
   *   ejes de MediaPipe, pelvis en el origen, v = visibilidad del cuadro 2D más nuevo; null si no está listo o vacío
   */
  async liftAsync(frame) {
    if (frame) this.push(frame);
    if (!this.ready || !this._count) return null;
    const rf = this.receptiveField, s = this.session;
    const input = new this.ort.Tensor('float32', this.inputData(), [1, rf, 17, 2]);
    const results = await s.run({ [s.inputNames[0]]: input });
    const name = s.outputNames && s.outputNames[0];
    const tensor = (name && results[name]) || Object.values(results)[0];
    const data = tensor && tensor.data;
    if (!data || data.length < 51) return null;
    const o = data.length - 51; // el cuadro más nuevo si el modelo devolvió varios
    const pts = new Array(17);
    for (let j = 0; j < 17; j++) {
      pts[j] = {
        x: data[o + 3 * j] - data[o], y: data[o + 3 * j + 1] - data[o + 1], z: data[o + 3 * j + 2] - data[o + 2],
        v: this._vis ? this._vis[j] : 1,
      };
    }
    this._last = pts;
    return pts;
  }

  /**
   * Fachada sincrónica con la misma firma que el elevador 'mediapipe': agrega `frame`, parte una
   * inferencia si no hay otra corriendo y devuelve el último resultado terminado (null hasta el primero).
   * @param {object} frame PoseFrame
   * @returns {Array<{x:number, y:number, z:number, v:number}>|null}
   */
  lift(frame) {
    this.push(frame);
    if (this.ready && !this._busy) {
      this._busy = true;
      this.liftAsync()
        .then((p) => { if (p) this._last = p; this.error = null; }, (e) => { this.error = e; })
        .finally(() => { this._busy = false; });
    }
    return this._last;
  }
}

export { createLifter, VideoPose3DLifter };
