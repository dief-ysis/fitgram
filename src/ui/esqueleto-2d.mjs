// FitGram — el esqueleto dibujado sobre el video en vivo (canvas 2D). El modelo de pose está en esqueleto.mjs.

import { SKELETON_CONFIG, H36M, H_SIDE, visOf, blazeposeToH36M, TWO_PI, completarLadoOculto, HI } from '../dominio/esqueleto.mjs';

// ───────────────────────────── Dibujo 2D sobre el video ─────────────────────────────

/**
 * Arma la función `project(nx, ny) → [px, py]` que necesita drawSkeleton2D para un video mostrado con
 * CSS `object-fit: cover` (por defecto) o `'contain'` y `object-position: 50% 50%` dentro de una caja de
 * `width × height` px de CSS. `mirror` = el elemento de video está volteado con `transform: scaleX(-1)`
 * (vista de selfie). `scale` multiplica la salida (pasar devicePixelRatio cuando el contexto del canvas
 * NO está ya escalado por él, junto con `opts.scale` de drawSkeleton2D).
 * @param {{videoWidth:number, videoHeight:number, width:number, height:number, mirror?:boolean, fit?:'cover'|'contain', scale?:number}} p
 * @returns {(nx:number, ny:number) => number[]}
 */
function makeCoverProjection({ videoWidth, videoHeight, width, height, mirror = false, fit = 'cover', scale = 1 }) {
  const vw = videoWidth > 0 ? videoWidth : width, vh = videoHeight > 0 ? videoHeight : height;
  const k = (fit === 'contain' ? Math.min : Math.max)(width / vw, height / vh);
  const dw = vw * k, dh = vh * k, ox = (width - dw) / 2, oy = (height - dh) / 2;
  return (nx, ny) => [(ox + (mirror ? 1 - nx : nx) * dw) * scale, (oy + ny * dh) * scale];
}

/** Junta los colores dados con los por defecto; acepta `axial` o su alias `axis`. */
function resolveColors(c) {
  const d = SKELETON_CONFIG.colors;
  return { left: c?.left || d.left, right: c?.right || d.right, axial: c?.axial || c?.axis || d.axial };
}

// Casillas de dibujo: 0..16 = articulaciones H36M, luego 17 l_heel, 18 r_heel, 19 l_foot, 20 r_foot.
const SK_NSLOT = 21;
const SK_FOOT_BP = Object.freeze([29, 30, 31, 32]);
const SK_SLOT = Object.freeze({ ...HI, nose: 9, l_heel: 17, r_heel: 18, l_foot: 19, r_foot: 20 });
// Lado de cada casilla: 0 eje, 1 izquierda, 2 derecha.
const SK_SLOT_SIDE = Uint8Array.from({ length: SK_NSLOT }, (_, i) =>
  (i >= 17 ? (i % 2 ? 1 : 2) : H_SIDE[i] === 'left' ? 1 : H_SIDE[i] === 'right' ? 2 : 0));
// Segmentos = 16 huesos H36M + triángulos de los pies (tobillo → talón → punta → tobillo).
const SK_SEGS = Object.freeze([...H36M.bones, [6, 17], [17, 19], [19, 6], [3, 18], [18, 20], [20, 3]]);
const SK_NSEG = SK_SEGS.length;
// Definición de ángulos anatómicos (con prefijo l_/r_): [extremo A, vértice, extremo B].
const SK_ANGLE_DEF = Object.freeze({
  elbow: ['shoulder', 'elbow', 'wrist'], knee: ['hip', 'knee', 'ankle'], hip: ['shoulder', 'hip', 'knee'],
  shoulder: ['hip', 'shoulder', 'elbow'], ankle: ['knee', 'ankle', 'foot'],
});
// Arreglos de trabajo (la geometría no pide memoria en cada cuadro).
const SK_PX = new Float64Array(SK_NSLOT), SK_PY = new Float64Array(SK_NSLOT);
const SK_PZ = new Float64Array(SK_NSLOT), SK_PV = new Float64Array(SK_NSLOT);
const SK_ORDER2 = new Int16Array(SK_NSEG + SK_NSLOT), SK_DEPTH2 = new Float64Array(SK_NSEG + SK_NSLOT);

/** Ordena los índices 0..n-1 por profundidad, primero el mayor (más lejano); ordenamiento por inserción estable. */
function skSortFarFirst(order, depth, n) {
  for (let i = 0; i < n; i++) order[i] = i;
  for (let i = 1; i < n; i++) {
    const k = order[i], d = depth[k];
    let j = i - 1;
    while (j >= 0 && depth[order[j]] < d) { order[j + 1] = order[j]; j--; }
    order[j + 1] = k;
  }
}

function skFinite2(i) {
  return Number.isFinite(SK_PX[i]) && Number.isFinite(SK_PY[i]);
}

/** Resuelve un ángulo a casillas [a, vértice, b], o null. Articulación sin prefijo → el lado más visible. */
function skAngleSlots(spec) {
  const name = String(spec && spec.joint || '');
  let side = name.startsWith('l_') ? 'l_' : name.startsWith('r_') ? 'r_' : '';
  const def = SK_ANGLE_DEF[side ? name.slice(2) : name];
  if (!def) return null;
  if (!side) {
    const vis = (p) => SK_PV[SK_SLOT[p + def[0]]] + SK_PV[SK_SLOT[p + def[1]]] + SK_PV[SK_SLOT[p + def[2]]];
    side = vis('l_') >= vis('r_') ? 'l_' : 'r_';
  }
  const bw = Array.isArray(spec.between) ? spec.between : null;
  const a = SK_SLOT[bw ? bw[0] : side + def[0]], v = SK_SLOT[side + def[1]], b = SK_SLOT[bw ? bw[1] : side + def[2]];
  return a === undefined || b === undefined ? null : [a, v, b];
}

/**
 * Dibuja el esqueleto Human3.6M (desde `frame.lm` con blazeposeToH36M) y ambos pies sobre un video.
 * Los huesos son líneas de punta redonda con un borde oscuro fino (se leen sobre cualquier video), las
 * articulaciones son puntos rellenos con un anillo claro, en colores izquierda/derecha/eje; se dibuja de
 * lejos a cerca según `lm.z`. Las de visibilidad < `minVisibility` van tenues y punteadas. Nunca lanza
 * error con datos parciales (se saltan los puntos que faltan o NaN). No borra el canvas salvo con `opts.clear`.
 * @param {CanvasRenderingContext2D} ctx contexto del dibujo (px de CSS salvo que uses opts.scale)
 * @param {{lm:Array<{x:number,y:number,z?:number,visibility?:number}>}} frame PoseFrame
 * @param {object} [opts]
 * @param {number} [opts.width] ancho del canvas para la proyección por defecto (por defecto ctx.canvas.width)
 * @param {number} [opts.height] alto del canvas para la proyección por defecto
 * @param {boolean} [opts.mirror] la proyección por defecto voltea x (vista de selfie)
 * @param {(nx:number, ny:number) => number[]} [opts.project] imagen normalizada → px del canvas (ver makeCoverProjection)
 * @param {string[]} [opts.highlight] articulaciones a destacar: nombres H36M, 'nose', 'l_heel', 'r_foot'…; 'knee' sin prefijo = ambos lados
 * @param {Array<{joint:string, value?:number|null, between?:string[]}>} [opts.angles] arcos + etiquetas, p. ej.
 *   `{ joint: 'l_elbow', value: 92 }`. joint ∈ {l_,r_,}{elbow,knee,hip,shoulder,ankle} (hip = hombro–cadera–rodilla;
 *   sin prefijo = el lado más visible); `value` null → el ángulo 2D medido en pantalla; `between` cambia los extremos.
 * @param {number} [opts.minVisibility=0.5]
 * @param {{left?:string, right?:string, axial?:string}} [opts.colors]
 * @param {number} [opts.scale=1] multiplica grosores, radios y tamaño de letra (p. ej. devicePixelRatio)
 * @param {boolean} [opts.clear=false] primero clearRect(0, 0, width, height)
 */
function drawSkeleton2D(ctx, frame, opts = {}) {
  if (!ctx || !frame || !Array.isArray(frame.lm) || frame.lm.length === 0) return;
  const cfg = SKELETON_CONFIG.draw2D;
  const width = opts.width ?? ctx.canvas?.width ?? 0, height = opts.height ?? ctx.canvas?.height ?? 0;
  const mirror = !!opts.mirror;
  const project = typeof opts.project === 'function' ? opts.project
    : (nx, ny) => [(mirror ? 1 - nx : nx) * width, ny * height];
  const minVis = opts.minVisibility ?? SKELETON_CONFIG.minVisibility;
  const vector = opts.estilo === 'vector';
  const col = vector ? VECTOR_ESTILO.colores : resolveColors(opts.colors);
  const sideColor = [col.axial, col.left, col.right];
  const s = opts.scale > 0 ? opts.scale : 1;
  const lm = opts.completarOculto ? completarLadoOculto(frame.lm, minVis) : frame.lm;
  const h = blazeposeToH36M(lm);
  for (let i = 0; i < SK_NSLOT; i++) {
    const p = i < 17 ? h[i] : lm[SK_FOOT_BP[i - 17]];
    let x = NaN, y = NaN;
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      const q = project(p.x, p.y);
      if (q) { x = q[0]; y = q[1]; }
    }
    const v = p ? (i < 17 ? p.v : visOf(p)) : 0;
    SK_PX[i] = x; SK_PY[i] = y;
    SK_PZ[i] = p && Number.isFinite(p.z) ? p.z : 0;
    SK_PV[i] = Number.isFinite(v) ? v : 0;
  }
  // Casillas destacadas.
  const hi = new Set();
  for (const n of opts.highlight || []) {
    if (SK_SLOT[n] !== undefined) hi.add(SK_SLOT[n]);
    else if (SK_SLOT['l_' + n] !== undefined) { hi.add(SK_SLOT['l_' + n]); hi.add(SK_SLOT['r_' + n]); }
  }
  // Orden de profundidad: segmentos (z media) y articulaciones (z, un poco más cerca para tapar sus huesos).
  for (let k = 0; k < SK_NSEG; k++) SK_DEPTH2[k] = (SK_PZ[SK_SEGS[k][0]] + SK_PZ[SK_SEGS[k][1]]) / 2;
  for (let i = 0; i < SK_NSLOT; i++) SK_DEPTH2[SK_NSEG + i] = SK_PZ[i] - 1e-3;
  skSortFarFirst(SK_ORDER2, SK_DEPTH2, SK_NSEG + SK_NSLOT);

  ctx.save();
  if (opts.clear && ctx.clearRect) ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const dashes = typeof ctx.setLineDash === 'function';
  let bw = cfg.boneWidth * s, ow = cfg.outlineWidth * s, jr = cfg.jointRadius * s, rw = cfg.ringWidth * s;
  let halo = cfg.outlineColor, tronco = 0;
  if (vector) {
    // Vector: grosor proporcional al tronco (como la silueta guía), halo blanco y articulaciones blancas con aro de color.
    tronco = skFinite2(0) && skFinite2(8) ? Math.hypot(SK_PX[0] - SK_PX[8], SK_PY[0] - SK_PY[8]) : 0;
    bw = Math.max(4 * s, tronco * VECTOR_ESTILO.grosor); ow = Math.max(1.5, bw * 0.3);
    jr = bw * 0.45; rw = Math.max(1.5, bw * 0.3); halo = VECTOR_ESTILO.halo;
  }
  const alerta = opts.alerta && opts.alerta.slots ? opts.alerta : null;
  const enAlerta = (i) => !!alerta && alerta.slots.has(i);
  for (let n = 0; n < SK_NSEG + SK_NSLOT; n++) {
    const item = SK_ORDER2[n];
    if (item < SK_NSEG) {
      const [a, b] = SK_SEGS[item];
      if (!skFinite2(a) || !skFinite2(b)) continue;
      if (vector && (b === 9 || b === 10)) continue;          // la cabeza de Vector es un círculo (se dibuja al final)
      const faded = Math.min(SK_PV[a], SK_PV[b]) < minVis;
      const w = item >= 16 ? bw * cfg.footWidthFactor : bw;
      const rojo = enAlerta(a) && enAlerta(b);
      ctx.globalAlpha = faded ? cfg.fadedAlpha : 1;
      if (dashes) ctx.setLineDash(faded ? [w * 0.9, w * 1.9] : []);
      ctx.beginPath();
      ctx.moveTo(SK_PX[a], SK_PY[a]);
      ctx.lineTo(SK_PX[b], SK_PY[b]);
      if (rojo) {                                              // resplandor rojo que late con el aviso
        ctx.save(); ctx.globalAlpha *= 0.55 * alerta.fuerza; ctx.strokeStyle = VECTOR_ESTILO.alerta;
        ctx.lineWidth = w * 3.4 + 2 * ow; ctx.stroke(); ctx.restore();
      }
      ctx.strokeStyle = halo;
      ctx.lineWidth = w + 2 * ow;
      ctx.stroke();
      ctx.strokeStyle = rojo ? VECTOR_ESTILO.alerta : sideColor[SK_SLOT_SIDE[b]];
      ctx.lineWidth = w;
      ctx.stroke();
    } else {
      const i = item - SK_NSEG;
      if (!skFinite2(i)) continue;
      if (vector && (i === 9 || i === 10)) continue;
      const x = SK_PX[i], y = SK_PY[i], faded = SK_PV[i] < minVis;
      const color = enAlerta(i) ? VECTOR_ESTILO.alerta : sideColor[SK_SLOT_SIDE[i]];
      const r = jr * (i >= 17 ? 0.7 : i === 7 ? 0.75 : 1) * (hi.has(i) ? 1.25 : 1);
      if (dashes) ctx.setLineDash([]);
      if (hi.has(i)) {
        const R = r * cfg.highlightFactor + 2 * s;
        ctx.globalAlpha = faded ? cfg.fadedAlpha : 1;
        ctx.beginPath(); ctx.arc(x, y, R, 0, TWO_PI);
        ctx.fillStyle = color; ctx.globalAlpha *= 0.3; ctx.fill();
        ctx.globalAlpha = faded ? cfg.fadedAlpha : 1;
        ctx.strokeStyle = cfg.outlineColor; ctx.lineWidth = rw + 2 * ow; ctx.stroke();
        ctx.strokeStyle = cfg.ringColor; ctx.lineWidth = rw; ctx.stroke();
      }
      ctx.globalAlpha = faded ? cfg.fadedAlpha : 1;
      if (!faded) {
        // Vector: aro de color y centro blanco; estilo clásico: aro blanco y centro de color.
        ctx.beginPath(); ctx.arc(x, y, r + rw + ow, 0, TWO_PI); ctx.fillStyle = halo; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, r + rw, 0, TWO_PI); ctx.fillStyle = vector ? color : cfg.ringColor; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, r, 0, TWO_PI); ctx.fillStyle = vector ? '#FFFFFF' : color; ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(x, y, r, 0, TWO_PI); ctx.fillStyle = color; ctx.fill();
        if (dashes) ctx.setLineDash([2 * s, 2 * s]);
        ctx.strokeStyle = cfg.ringColor; ctx.lineWidth = rw; ctx.stroke();
      }
    }
  }
  if (dashes) ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  if (vector) skCabezaVector(ctx, tronco, bw, enAlerta(9) || enAlerta(10));
  if (Array.isArray(opts.angles)) {
    for (const spec of opts.angles) skDrawAngle(ctx, spec, cfg, s, width, height);
  }
  ctx.restore();
}

/* Estilo Vector (29-nov): el esqueleto en vivo con la cara de la mascota del pitch, igual que la silueta guía. */
const VECTOR_ESTILO = Object.freeze({
  colores: Object.freeze({ axial: '#222427', left: '#3D9EDB', right: '#E8633F' }),
  halo: 'rgba(255,255,255,0.88)',
  alerta: '#FF1F3D',          // rojo intenso: tiene que distinguirse del naranja del lado derecho
  grosor: 0.085,     // grosor del hueso como fracción del largo del tronco (pelvis–tórax)
  cabeza: 0.3,       // radio de la cabeza como fracción del tronco
});

/** Cabeza redonda de Vector: entre la nariz y la coronilla, con halo blanco. */
function skCabezaVector(ctx, tronco, bw, rojo) {
  const ok9 = skFinite2(9), ok10 = skFinite2(10);
  if (!ok9 && !ok10) return;
  const cx = ok9 && ok10 ? (SK_PX[9] + SK_PX[10]) / 2 : ok10 ? SK_PX[10] : SK_PX[9];
  const cy = ok9 && ok10 ? (SK_PY[9] + SK_PY[10]) / 2 : ok10 ? SK_PY[10] : SK_PY[9];
  const r = Math.max(bw * 1.4, tronco * VECTOR_ESTILO.cabeza * 0.75);
  // cuello: del tórax al borde de la cabeza
  if (skFinite2(8)) {
    ctx.beginPath(); ctx.moveTo(SK_PX[8], SK_PY[8]); ctx.lineTo(cx, cy);
    ctx.strokeStyle = VECTOR_ESTILO.halo; ctx.lineWidth = bw * 1.6; ctx.stroke();
    ctx.strokeStyle = VECTOR_ESTILO.colores.axial; ctx.lineWidth = bw; ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TWO_PI);
  ctx.fillStyle = rojo ? VECTOR_ESTILO.alerta : VECTOR_ESTILO.colores.axial; ctx.fill();
  ctx.strokeStyle = VECTOR_ESTILO.halo; ctx.lineWidth = Math.max(2, bw * 0.45); ctx.stroke();
}



/** Dibuja un arco de ángulo + la etiqueta "92°" (ver opts.angles de drawSkeleton2D). */
function skDrawAngle(ctx, spec, cfg, s, width, height) {
  const slots = skAngleSlots(spec);
  if (!slots) return;
  const [a, v, b] = slots;
  if (!skFinite2(a) || !skFinite2(v) || !skFinite2(b)) return;
  const vx = SK_PX[v], vy = SK_PY[v];
  const ax = SK_PX[a] - vx, ay = SK_PY[a] - vy, bx = SK_PX[b] - vx, by = SK_PY[b] - vy;
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  if (la < 1 || lb < 1) return;
  const ta = Math.atan2(ay, ax);
  let d = Math.atan2(by, bx) - ta;
  if (d > Math.PI) d -= TWO_PI; else if (d <= -Math.PI) d += TWO_PI;
  const value = Number.isFinite(spec.value) ? spec.value : Math.abs(d) * 180 / Math.PI;
  const r = Math.max(8 * s, Math.min(cfg.angleRadius * s, 0.6 * Math.min(la, lb)));
  ctx.beginPath(); ctx.moveTo(vx, vy); ctx.arc(vx, vy, r, ta, ta + d, d < 0); ctx.closePath();
  ctx.fillStyle = cfg.angleFill; ctx.fill();
  ctx.beginPath(); ctx.arc(vx, vy, r, ta, ta + d, d < 0);
  ctx.strokeStyle = cfg.outlineColor; ctx.lineWidth = 4 * s; ctx.stroke();
  ctx.strokeStyle = cfg.labelColor; ctx.lineWidth = 2 * s; ctx.stroke();
  // Dirección de la etiqueta: bisectriz exterior (lejos de ambos huesos); casi recto → lejos del tronco.
  let ux = -(ax / la + bx / lb), uy = -(ay / la + by / lb), ul = Math.hypot(ux, uy);
  if (ul < 0.25) {
    ux = -ay / la; uy = ax / la; ul = 1;
    const cx = skFinite2(7) ? SK_PX[7] : vx, cy = skFinite2(7) ? SK_PY[7] : vy;
    if (ux * (vx - cx) + uy * (vy - cy) < 0) { ux = -ux; uy = -uy; }
  }
  ux /= ul; uy /= ul;
  const px = Math.round(cfg.labelSize * s);
  const text = `${Math.round(value)}°`;
  ctx.font = cfg.labelFont.replace('{px}', String(px));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const tw = typeof ctx.measureText === 'function' ? (ctx.measureText(text)?.width || 0) : 0;
  const dist = r + 4 * s + Math.max(tw / 2, px * 0.5) * Math.abs(ux) + px * 0.55 * Math.abs(uy);
  let lx = vx + ux * dist, ly = vy + uy * dist;
  if (width > 0) lx = Math.min(Math.max(lx, tw / 2 + 2), width - tw / 2 - 2);
  if (height > 0) ly = Math.min(Math.max(ly, px / 2 + 2), height - px / 2 - 2);
  ctx.lineJoin = 'round';
  ctx.strokeStyle = cfg.labelOutline; ctx.lineWidth = 3.5 * s; ctx.strokeText(text, lx, ly);
  ctx.fillStyle = cfg.labelColor; ctx.fillText(text, lx, ly);
}

export { makeCoverProjection, resolveColors, skSortFarFirst, drawSkeleton2D, VECTOR_ESTILO };
