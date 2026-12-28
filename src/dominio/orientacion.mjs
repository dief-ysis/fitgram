// FitGram, orientación (traído de fitgram-v1 de José, 2026-11-13): inclinación del teléfono -> dirección de la gravedad en
//   la imagen de la cámara -> corrección de la pose. La lógica y los umbrales viven en el núcleo en Rust
//   (nucleo/src/orientacion.rs); este archivo es la puerta de JS y guarda la explicación de las convenciones.
// Recibe: muestras de deviceorientation/devicemotion (objetos simples que empuja sensores.mjs), el ángulo de pantalla y la
//   cámara en uso, Joints sin corregir (esqueleto.mjs#toJoints) para la estimación solo con imagen, y PoseFrames crudos.
// Entrega: un `Tilt` (roll, pitch, gravedad `down` en ejes de imagen, confianza, marcas), un Tilt fusionado (sensor vs.
//   postura inicial), un texto para la interfaz, y PoseFrames corregidos en que +y de la imagen (y del mundo) es la
//   gravedad, que es lo que suponen todos los analizadores de ejercicios.mjs.
//
// ---- Sistemas de referencia (todos dextrógiros) ------------------------------------------------------------------------------
// APARATO (W3C DeviceOrientation §3.1): x = borde derecho de la pantalla en su orientación natural (vertical), y = borde
//   de arriba, z = saliendo de la pantalla hacia quien mira. Los datos del sensor nunca siguen la rotación de pantalla.
// PANTALLA: el sistema del aparato girado en z por el ángulo de pantalla A (0/90/180/270): A = 90 significa que el aparato
//   se giró 90° en sentido antihorario (borde de arriba a la izquierda), así pantalla-derecha = -y_ap y pantalla-arriba = +x_ap:
//     v_scr = [ cosA·x - sinA·y,  sinA·x + cosA·y,  z ]
// IMAGEN (cuadro crudo que recibe MediaPipe, `lm`/`world`): x a la derecha, y HACIA ABAJO, z = eje óptico, + alejándose.
//   Los navegadores entregan los cuadros de getUserMedia derechos respecto de la PANTALLA, así:
//     cámara trasera (facing 'environment', mira hacia -z_ap):  v_img = [  x_pan, -y_pan, -z_pan ]
//     cámara frontal (facing 'user', mira hacia +z_ap, cuadro crudo SIN espejo):  v_img = [ -x_pan, -y_pan,  z_pan ]
// EULER (W3C intrínseco Z-X'-Y'', R = Rz(alpha)·Rx(beta)·Ry(gamma) lleva aparato -> tierra, z de la tierra = arriba):
//   up_ap = R^T·ez = tercera fila de R = [ -cos(beta)·sin(gamma), sin(beta), cos(beta)·cos(gamma) ]  (alpha no influye).
// INCLINACIÓN: down = -up en ejes de imagen; roll = atan2(down.x, down.y) (+ = cámara girada en sentido horario vista desde
//   atrás, así la escena se ve girada en sentido antihorario); pitch = asin(-down.z) (+ = la cámara mira sobre el horizonte).
//   Cámara derecha: down = (0, 1, 0), roll = 0, pitch = 0.
//
// ---- Lo que hacen las plataformas (revisado 2026-11; define el diseño de abajo) ----------------------------------------
// (a) Signo de accelerationIncludingGravity. La norma dice que un aparato acostado, pantalla arriba, marca {0, 0, +9,8}
//     (https://www.w3.org/TR/orientation-event/ §1 ejemplos): en reposo el vector apunta HACIA ARRIBA. Los navegadores
//     de Android la siguen; iOS Safari entrega el signo contrario (z = -9,81 acostado, pantalla arriba):
//     https://lists.w3.org/Archives/Public/public-geolocation/2014Jul/0024.html . beta/gamma no tienen este problema,
//     así que la gravedad se toma primero de deviceorientation; el acelerómetro es el respaldo y nunca se supone su
//     signo: se aprende de beta/gamma cuando existen ambos, si no se toma de opts.accelSign, y si no se elige para que
//     "arriba" caiga en la mitad superior de la pantalla (una imagen de cámara nunca está de cabeza a propósito).
// (b) Ángulo de pantalla. Screen Orientation: angle = grados que la pantalla está girada en sentido antihorario desde su
//     orientación natural; 90 = landscape-primary, 270 = landscape-secondary en un teléfono naturalmente vertical
//     (https://w3c.github.io/screen-orientation). Safari tiene screen.orientation recién desde la 16.4, y la 16.4 salió
//     con 90/270 cambiados respecto de window.orientation y Chrome (https://bugs.webkit.org/show_bug.cgi?id=254863,
//     arreglado después en https://bugs.webkit.org/show_bug.cgi?id=255388). window.orientation (0, 90 = antihorario,
//     -90 = horario, 180; obsoleto pero presente en iOS y Chrome Android:
//     https://developer.mozilla.org/en-US/docs/Web/API/Window/orientation) es la fuente coherente, por eso
//     resolveScreenAngle() la prefiere. Un ángulo cambiado aparece como un roll de ~180° y lo detecta fuseTilt.
// (c) Cuadros de la cámara. La captura se gira para seguir la orientación de la interfaz: ancho y alto se intercambian
//     al girar el teléfono (p. ej. 480x640 -> 640x480, https://bugs.webkit.org/show_bug.cgi?id=220326). Es conducta del
//     navegador, no está en Media Capture. Con la rotación bloqueada, la interfaz queda vertical, el ángulo queda en 0 y
//     un teléfono de costado entrega una imagen girada 90°: los sensores lo ven y correctFrame la gira un cuarto de
//     vuelta (quarterTurn, desde 25-nov-2026); sin sensores se informa como `sideways` y no se corrige.
// (d) Espejo. Los cuadros de getUserMedia de la cámara frontal no vienen en espejo; las páginas ponen en espejo el <video>
//     con CSS (https://lists.w3.org/Archives/Public/public-media-capture/2017Apr/0017.html). La app espeja solo lo que muestra.
// (e) Sensores que faltan. Los navegadores de escritorio disparan los eventos una vez con campos null (norma §4/§6: "null
//     si no se puede entregar"); un sensor cuenta como presente solo después de varias muestras numéricas. rotationRate
//     va en grados/s. iOS necesita DeviceMotionEvent.requestPermission() dentro de un toque (lo hace sensores.mjs).
// Como (a)-(c) igual pueden fallar en algún teléfono, aquí nada confía en una sola convención: la estimación con imagen
// de createPoseLevelEstimator se mide en el mismo cuadro que se corrige, y fuseTilt la deja mandar sobre un sensor que no
// coincide (en especial las firmas de ~90°/~180° de un ángulo de pantalla o un signo de aceleración equivocados).

import { llamar, crearObjeto } from './nucleo.mjs';

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

/**
 * Umbrales del módulo de orientación (congelados; de dónde sale cada número, en nucleo/src/orientacion.rs).
 * Ángulos en grados, tiempos en ms, aceleraciones en m/s², velocidades de giro en grados/s.
 */
const ORIENT_CONFIG = deepFreeze(llamar('orientacion.config'));
const OC = ORIENT_CONFIG;
const num = (v) => (typeof v === 'number' ? v : NaN);
const o = (f) => (...args) => llamar(`orientacion.${f}`, ...args.map((a) => a ?? null));

/** Lleva un ángulo a (-180, 180]. */
const wrapDeg = (deg) => (Number.isFinite(deg) ? llamar('orientacion.wrapDeg', deg) : NaN);
/** Ángulo de pantalla normalizado a 0/90/180/270; prefiere window.orientation. @param {{windowOrientation?, screenAngle?}} [src] */
const resolveScreenAngle = (src = {}) => llamar('orientacion.resolveScreenAngle', { windowOrientation: src?.windowOrientation ?? null, screenAngle: src?.screenAngle ?? null });
/** Vector "arriba" en ejes del APARATO desde beta/gamma (grados); null si un ángulo no es finito. */
const upFromEuler = o('upFromEuler');
/** Verdadero si una inclinación se puede corregir sola (ver nucleo/src/orientacion.rs). */
const isCorrectable = (tilt) => llamar('orientacion.isCorrectable', tilt ?? null);
/** Cuarto de vuelta (±90) de un teléfono de costado con la rotación bloqueada; si no, 0. */
const quarterTurn = (tilt) => llamar('orientacion.quarterTurn', tilt ?? null);
/** "Arriba" del aparato -> Tilt de la imagen. @param {{screenAngle?, facing?}} [view] */
const deviceToImage = (upDevice, view = {}) => llamar('orientacion.deviceToImage', upDevice ?? null, view ?? {});
/** Elige la inclinación entre la de los sensores y la de la postura inicial; siempre con `reason` y `correctable`. */
const fuseTilt = o('fuseTilt');
/** Estado corto para la interfaz: {level: 'ok'|'warn'|'bad', msg}. */
const describeTilt = (tilt) => llamar('orientacion.describeTilt', tilt ?? null);

/**
 * Estimador de inclinación que la capa del DOM alimenta con muestras de deviceorientation / devicemotion.
 * `state(now)` devuelve `{ sensors, available, still, tilt, samples, lastStill, gravitySource, accelSign,
 * accelSignFrom, disagreeDeg, screen }`, el mismo objeto mientras no llegue nada nuevo.
 * @param {{screenAngle?: number, facing?: 'user'|'environment', accelSign?: 1|-1}} [opts]
 */
function createTiltEstimator(opts = {}) {
  const est = crearObjeto('orientacion.sensores', { screenAngle: opts?.screenAngle ?? null, facing: opts?.facing ?? null, accelSign: opts?.accelSign ?? null });
  let version = -1, valor = null;
  const fila = (e, campos) => Object.fromEntries(campos.map((k) => [k, e[k] ?? null]));
  return {
    setScreen(s = {}) { est.llamar('setScreen', { angle: s?.angle ?? null, facing: s?.facing ?? null }); },
    pushOrientation(e) { if (e) est.llamar('pushOrientation', fila(e, ['t', 'beta', 'gamma'])); },
    pushMotion(e) { if (e) est.llamar('pushMotion', fila(e, ['t', 'accG', 'rot'])); },
    state(now) {
      const r = est.llamar('state', Number.isFinite(now) ? now : null);
      if (r.version !== version) { version = r.version; valor = r.valor; }
      return valor;
    },
    reset() { est.llamar('reset'); },
    soltar() { est.soltar(); },
  };
}

/** Articulaciones de cada lado que mira el estimador con imagen, en el orden del búfer. */
const PARTES = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'foot'];
const NOMBRES = ['l_', 'r_'].flatMap((p) => PARTES.map((n) => p + n));

/**
 * Roll de la cámara estimado solo con la imagen, desde la postura inicial de cada prueba (videos, escritorios,
 * sensores negados). push(joints) recibe Joints SIN CORREGIR y dice si el cuadro se aceptó; state() da
 * {tilt, n, spread, fresh, seen} (tilt retenido entre cuadros: el mismo objeto mientras no cambie).
 * @param {'pushup'|'squat'|'plank'|'pullup'|'dip'} test
 * @param {{variant?: 'toes'|'knees'|'auto'}} [opts]
 */
function createPoseLevelEstimator(test, opts = {}) {
  const est = crearObjeto('orientacion.imagen', { test, variant: opts?.variant ?? 'auto' });
  let cache = null, tilt = null, versionTilt = -1;
  const N = 2 + NOMBRES.length * 4;
  return {
    push(joints) {
      cache = null;
      const b = est.bufer(N), j2 = joints && joints.j2;
      b[0] = joints && typeof joints.t === 'number' && Number.isFinite(joints.t) ? joints.t : NaN;
      b[1] = j2 ? 1 : 0;
      if (j2) {
        for (let i = 0; i < NOMBRES.length; i++) {
          const p = j2[NOMBRES[i]], k = 2 + i * 4;
          if (!p) { b[k] = 0; b[k + 1] = b[k + 2] = b[k + 3] = NaN; continue; }
          b[k] = 1; b[k + 1] = num(p.x); b[k + 2] = num(p.y); b[k + 3] = Number(p.v);
        }
      }
      return est.cuadro(N)[0] === 1;
    },
    state() {
      if (cache) return cache;
      const { version, ...s } = est.llamar('state');
      if (version !== versionTilt) { versionTilt = version; tilt = s.tilt; }
      s.tilt = tilt;
      return (cache = s);
    },
    reset() { cache = null; est.llamar('reset'); },
    soltar() { est.soltar(); },
  };
}

/** Sentido elegido para el cuarto de vuelta de cada inclinación (objeto Tilt): se decide una vez y se reusa. */
const sentidoCuarto = new WeakMap();
let corrector = null;
const PC = 4; // [presente, x, y, z] por punto

/**
 * Devuelve un PoseFrame NUEVO en que la gravedad apunta hacia +y, como suponen los analizadores. Nunca cambia la
 * entrada. Lleva `tilt` y `corrected`; con el teléfono de costado gira el cuarto de vuelta y lleva `quarter: true`.
 * @param {{t:number, lm:Array<object>, world?:Array<object>|null, aspect:number}} frame PoseFrame crudo
 * @param {object|null} tilt Tilt (de fuseTilt, createTiltEstimator o createPoseLevelEstimator)
 * @param {{pitch2D?: boolean, longFovDeg?: number, quarterOnly?: boolean}} [opts]
 */
function correctFrame(frame, tilt, opts = {}) {
  if (!frame) return frame;
  corrector ??= crearObjeto('orientacion.corrector');
  const lm = Array.isArray(frame.lm) ? frame.lm : null, w = Array.isArray(frame.world) ? frame.world : null;
  const nl = lm ? lm.length : 0, nw = w ? w.length : 0, n = 12 + (nl + nw) * PC;
  const b = corrector.bufer(n), esObj = !!tilt && typeof tilt === 'object';
  b[0] = tilt ? 1 : 0;
  b[1] = tilt?.source === 'none' ? 1 : 0;
  b[2] = tilt?.source === 'sensor' || (typeof tilt?.reason === 'string' && tilt.reason !== 'image_only') ? 1 : 0;
  b[3] = num(tilt?.roll); b[4] = num(tilt?.pitch);
  b[5] = opts?.quarterOnly ? 1 : 0; b[6] = (opts?.pitch2D ?? OC.pitch2D) ? 1 : 0; b[7] = opts?.longFovDeg ?? OC.longFovDeg;
  b[8] = (esObj && sentidoCuarto.get(tilt)) || 0;
  b[9] = num(frame.aspect); b[10] = lm ? nl : -1; b[11] = w ? nw : -1;
  const poner = (pts, ini) => pts.forEach((q, i) => {
    const k = ini + i * PC;
    if (!q) { b[k] = 0; return; }
    b[k] = 1; b[k + 1] = +q.x; b[k + 2] = +q.y; b[k + 3] = +q.z;
  });
  if (lm) poner(lm, 12);
  if (w) poner(w, 12 + nl * PC);
  const r = corrector.cuadro(n), modo = r[0];
  if (modo === 0) {
    const copy = (arr) => (Array.isArray(arr) ? arr.map((p) => (p ? { ...p } : p)) : arr ?? null);
    return { ...frame, lm: copy(frame.lm), world: copy(frame.world), tilt: tilt ?? null, corrected: false };
  }
  if (modo === 2 && esObj && !sentidoCuarto.has(tilt)) sentidoCuarto.set(tilt, r[1]);
  const lmOut = lm ? lm.map((q, i) => (q ? { ...q, x: r[12 + i * PC + 1], y: r[12 + i * PC + 2] } : q)) : frame.lm;
  const wOut = w ? w.map((q, i) => { const k = 12 + (nl + i) * PC; return q ? { ...q, x: r[k + 1], y: r[k + 2], z: r[k + 3] } : q; }) : frame.world ?? null;
  const out = { ...frame, lm: lmOut, world: wOut, aspect: r[2], tilt, corrected: true };
  if (modo === 2) out.quarter = true;
  return out;
}

export { ORIENT_CONFIG, wrapDeg, resolveScreenAngle, upFromEuler, isCorrectable, quarterTurn, deviceToImage, createTiltEstimator, createPoseLevelEstimator, fuseTilt, correctFrame, describeTilt };
