// FitGram — visor 3D sin dependencias sobre un canvas 2D. El modelo de pose está en esqueleto.mjs.

import { SKELETON_CONFIG, H36M_PARENTS, H36M, H_SIDE, TWO_PI } from '../dominio/esqueleto.mjs';
import { resolveColors, skSortFarFirst } from './esqueleto-2d.mjs';

// ───────────────────────────── Visor 3D ─────────────────────────────

const V3_SHADES = 8; // niveles de sombra por profundidad guardados por color de lado
const V3_SIDE = Uint8Array.from(H_SIDE, (s) => (s === 'left' ? 1 : s === 'right' ? 2 : 0));
const V3_VIEWS = Object.freeze({
  front: Object.freeze({ yaw: 0, pitch: 0.08 }),
  side: Object.freeze({ yaw: Math.PI / 2, pitch: 0.08 }),
  top: Object.freeze({ yaw: 0, pitch: 1.5 }),
});

/** Lee '#rgb', '#rrggbb(aa)' o 'rgb()/rgba()' como [r, g, b] (0..255), si no null. */
function parseRGB(c) {
  const s = typeof c === 'string' ? c.trim() : '';
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return [...m[1]].map((d) => parseInt(d + d, 16));
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m) return [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16));
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s);
  return m ? [+m[1], +m[2], +m[3]] : null;
}

/** Reloj siempre creciente en ms. */
function nowMs() {
  const p = globalThis.performance;
  return p && typeof p.now === 'function' ? p.now() : Date.now();
}

/** Lleva un ángulo a [−π, π). */
function wrapPi(a) {
  const r = (a + Math.PI) % TWO_PI;
  return (r < 0 ? r + TWO_PI : r) - Math.PI;
}

function clamp(x, lo, hi) {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * Visor 3D de las 17 articulaciones Human3.6M dibujado con la API 2D simple del canvas (sin WebGL, sin librerías).
 * Los puntos de entrada son metros en la convención de MediaPipe (x a la derecha, y HACIA ABAJO, z profundidad,
 * z menor = más cerca); por dentro pasan a un sistema con y hacia arriba (X = x, Y = −y, Z = −z).
 * - Suelo: plano horizontal bajo el punto de apoyo más bajo — mín(tobillo más bajo − 8 cm, articulación más
 *   baja − 3 cm) — suponiendo imagen-abajo = gravedad (teléfono derecho). La pose se muestra anclada al
 *   suelo, así en una sentadilla baja el cuerpo en vez de subir el suelo.
 * - Cámara en perspectiva que orbita el eje de la pelvis (con transición; altura = mitad de la caja del
 *   cuerpo); su distancia se ajusta sola para que el cuerpo entero quepa. Vistas fijas con setView().
 * - Dibuja una grilla de suelo suave que se desvanece con la distancia, una sombra vertical suave, y huesos y
 *   articulaciones ordenados de lejos a cerca, más gruesos y claros cuanto más cerca; los de v < minVisibility tenues.
 * - Interacción: arrastrar (mouse/dedo, con captura del puntero) orbita; doble toque/doble clic →
 *   'front'. El constructor pone `touch-action: none` en el canvas (la página no se desplaza al arrastrar).
 * - Mientras la cámara transita, se arrastra o gira sola, el visor se vuelve a dibujar con
 *   requestAnimationFrame, así la app solo tiene que llamar render() después de setPose().
 * El tamaño del canvas se da con CSS; resize() (llamado solo por un ResizeObserver si existe) lee su
 * caja de CSS y devicePixelRatio. render() cuesta bastante menos de 1 ms de JS para 17 articulaciones.
 */
class View3D {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} [opts]
   * @param {{left?:string, right?:string, axial?:string, axis?:string}} [opts.colors] colores de los miembros (`axis` = alias de `axial`)
   * @param {string} [opts.background='#0E1318'] color CSS; 'transparent' o 'rgba(0,0,0,0)' deja ver lo de atrás
   * @param {boolean} [opts.grid=true] grilla del suelo, foco de luz y sombra
   * @param {boolean} [opts.autoRotate=false] giro lento tipo tornamesa cuando no se arrastra
   * @param {number} [opts.minVisibility=0.5] articulaciones y huesos bajo esto se dibujan tenues
   * @param {'front'|'side'|'top'} [opts.view='front'] vista inicial
   */
  constructor(canvas, opts = {}) {
    const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) throw new TypeError('View3D: a canvas with a 2D context is required');
    const cfg = SKELETON_CONFIG.view3D;
    /** @type {HTMLCanvasElement} */ this.canvas = canvas;
    /** @type {CanvasRenderingContext2D} */ this.ctx = ctx;
    /** Opciones vigentes. */
    this.opts = {
      grid: opts.grid !== false, autoRotate: !!opts.autoRotate, background: opts.background ?? cfg.background,
      minVisibility: opts.minVisibility ?? SKELETON_CONFIG.minVisibility,
    };
    this.setColors(opts.colors);
    this._gridStyles = cfg.gridAlphas.map((a) => `rgba(${cfg.gridRGB},${a})`);
    this._spotGrad = null;
    // Pose en el sistema de dibujo (X a la derecha, Y arriba, Z hacia la cámara de frente) + visibilidad.
    this._P = new Float64Array(51).fill(NaN);
    this._V = new Float64Array(17);
    this._hasPose = false;
    this._fresh = true; // la próxima pose fija el objetivo y el ajuste de la cámara sin transición
    // Arreglos de trabajo: coordenadas de pantalla y profundidad de articulaciones y sus sombras, grilla, orden.
    this._sx = new Float64Array(17); this._sy = new Float64Array(17); this._sd = new Float64Array(17);
    this._hx = new Float64Array(17); this._hy = new Float64Array(17);
    const M = 2 * Math.round(cfg.gridHalf / cfg.gridStep) + 1;
    this._gx = new Float64Array(M * M); this._gy = new Float64Array(M * M);
    this._order = new Int16Array(33); this._depth = new Float64Array(33);
    this._ps = new Float64Array(2);  // último resultado de la proyección (sx, sy)
    this._cam = new Float64Array(12); // posición de la cámara, derecha, arriba, atrás (vectores unitarios)
    // Estado de la cámara (actual + objetivo), todo con transición en render().
    const v0 = V3_VIEWS[opts.view] || V3_VIEWS.front;
    this._yaw = this._tyaw = v0.yaw;
    this._pitch = this._tpitch = v0.pitch;
    this._dist = this._need = 3.6;
    this._cx = 0; this._cy = 0.85; this._cz = 0; this._floor = -0.95;
    this._w = 0; this._h = 0; this._dpr = 1; this._f = 1;
    this._lastT = NaN; this._lastRender = -Infinity; this._raf = 0;
    this._drag = null; this._tap = null; this._destroyed = false;
    const st = canvas.style;
    if (st) {
      st.touchAction = 'none'; st.userSelect = 'none'; st.webkitUserSelect = 'none';
      st.webkitTapHighlightColor = 'transparent';
    }
    this._onDown = (e) => this._pointerDown(e);
    this._onMove = (e) => this._pointerMove(e);
    this._onUp = (e) => this._pointerUp(e);
    if (typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('pointerdown', this._onDown);
      canvas.addEventListener('pointermove', this._onMove);
      canvas.addEventListener('pointerup', this._onUp);
      canvas.addEventListener('pointercancel', this._onUp);
    }
    this._ro = null;
    if (typeof globalThis.ResizeObserver === 'function') {
      this._ro = new globalThis.ResizeObserver(() => { if (this.resize()) this.render(); });
      this._ro.observe(canvas);
    }
    this.resize();
  }

  /**
   * Cambia los colores de los miembros (`axis` se acepta como alias de `axial`). Los colores que no son
   * hex/rgb() se usan tal cual, sin sombra por profundidad.
   * @param {{left?:string, right?:string, axial?:string, axis?:string}} [colors]
   */
  setColors(colors) {
    const c = resolveColors(colors), dark = SKELETON_CONFIG.view3D.depthDarken;
    this._shade = [c.axial, c.left, c.right].map((css) => {
      const rgb = parseRGB(css);
      return Array.from({ length: V3_SHADES }, (_, k) => {
        if (!rgb) return css;
        const f = 1 - dark * k / (V3_SHADES - 1);
        return `rgb(${Math.round(rgb[0] * f)},${Math.round(rgb[1] * f)},${Math.round(rgb[2] * f)})`;
      });
    });
  }

  /**
   * Fija la pose que se muestra (los valores se copian). Después hay que llamar render().
   * @param {Array<{x:number, y:number, z?:number, v?:number, visibility?:number}|number[]>|null} points17
   *   17 articulaciones H36M en metros, convención de MediaPipe (x a la derecha, y HACIA ABAJO, z profundidad;
   *   z menor = más cerca), relativas a la raíz o no; también acepta arreglos `[x, y, z]`. Las que faltan o NaN
   *   se saltan; null borra.
   */
  setPose(points17) {
    let n = 0;
    for (let i = 0; i < 17; i++) {
      const p = points17 ? points17[i] : null;
      const arr = Array.isArray(p);
      const x = p == null ? NaN : arr ? p[0] : p.x, y = p == null ? NaN : arr ? p[1] : p.y;
      const z0 = p == null ? NaN : arr ? p[2] : p.z, z = Number.isFinite(z0) ? z0 : 0;
      const ok = Number.isFinite(x) && Number.isFinite(y);
      this._P[3 * i] = ok ? x : NaN; this._P[3 * i + 1] = ok ? -y : NaN; this._P[3 * i + 2] = ok ? -z : NaN;
      const v = p && !arr ? (p.v ?? p.visibility ?? 1) : 1;
      this._V[i] = Number.isFinite(v) ? v : 1;
      if (ok) n++;
    }
    this._hasPose = n >= 2;
    if (!this._hasPose) this._fresh = true;
  }

  /**
   * Lleva la cámara a una vista fija con transición: 'front' = el punto de vista de la cámara del teléfono
   * (sin espejo, un poco elevado para ver el suelo), 'side' = 90° a la derecha de la cámara, 'top' = desde
   * arriba con el teléfono abajo de la pantalla. Los nombres desconocidos se ignoran.
   * @param {'front'|'side'|'top'} name
   * @param {{instant?: boolean}} [o] instant = saltar sin transición
   */
  setView(name, o = {}) {
    const v = V3_VIEWS[name];
    if (!v) return;
    this._tyaw = this._yaw + wrapPi(v.yaw - this._yaw);
    this._tpitch = v.pitch;
    if (o.instant) { this._yaw = this._tyaw; this._pitch = this._tpitch; }
    this._kick();
  }

  /**
   * Foto de la cámara: yaw/pitch actuales (radianes), los ángulos hacia los que transita (goalYaw/goalPitch),
   * distancia (m) y objetivo de la órbita (sistema de dibujo: y arriba, suelo en 0).
   * @returns {{yaw:number, pitch:number, goalYaw:number, goalPitch:number, distance:number, target:number[]}}
   */
  get camera() {
    return {
      yaw: this._yaw, pitch: this._pitch, goalYaw: this._tyaw, goalPitch: this._tpitch,
      distance: this._dist, target: [this._cx, this._cy, this._cz],
    };
  }

  /**
   * Vuelve a leer el tamaño CSS del canvas y devicePixelRatio (tope 3) y ajusta el búfer interno.
   * Sin tamaño del DOM (p. ej. en las pruebas) usa canvas.width/height con razón 1.
   * @returns {boolean} true si cambió el tamaño CSS o la razón de píxeles
   */
  resize() {
    const c = this.canvas;
    const dom = typeof c.clientWidth === 'number';
    const w = dom ? c.clientWidth : (c.width || 0), h = dom ? c.clientHeight : (c.height || 0);
    const dpr = dom ? Math.min(3, globalThis.devicePixelRatio || 1) : 1;
    const changed = w !== this._w || h !== this._h || dpr !== this._dpr;
    this._w = w; this._h = h; this._dpr = dpr;
    if (dom && w > 0 && h > 0) {
      const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
      if (c.width !== bw) c.width = bw;
      if (c.height !== bh) c.height = bh;
      // Un canvas sin tamaño CSS sigue sus atributos: se fija para no caer en un ciclo de redimensionar.
      if (c.style && (c.clientWidth !== w || c.clientHeight !== h)) { c.style.width = `${w}px`; c.style.height = `${h}px`; }
    }
    return changed;
  }

  /** Quita oyentes y observadores y cancela los cuadros pendientes (el canvas queda como está). */
  destroy() {
    this._destroyed = true;
    const c = this.canvas;
    if (typeof c.removeEventListener === 'function') {
      c.removeEventListener('pointerdown', this._onDown);
      c.removeEventListener('pointermove', this._onMove);
      c.removeEventListener('pointerup', this._onUp);
      c.removeEventListener('pointercancel', this._onUp);
    }
    if (this._raf && typeof globalThis.cancelAnimationFrame === 'function') globalThis.cancelAnimationFrame(this._raf);
    this._raf = 0; this._drag = null;
    if (this._ro) { this._ro.disconnect(); this._ro = null; }
  }

  /** @private */
  _pointerDown(e) {
    if (this._drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    this._drag = { id: e.pointerId, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: nowMs(), moved: false };
    try { this.canvas.setPointerCapture?.(e.pointerId); } catch { /* not capturable: drag still works inside */ }
    if (e.cancelable !== false) e.preventDefault?.();
  }

  /** @private */
  _pointerMove(e) {
    const d = this._drag;
    if (!d || e.pointerId !== d.id) return;
    const cfg = SKELETON_CONFIG.view3D;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    d.x = e.clientX; d.y = e.clientY;
    if (Math.hypot(d.x - d.x0, d.y - d.y0) > cfg.tapSlopPx) d.moved = true;
    const k = cfg.dragPerSide / Math.max(100, Math.min(this._w, this._h) || 0);
    this._yaw = this._tyaw = this._yaw - dx * k;
    this._pitch = this._tpitch = clamp(this._pitch + dy * k, cfg.pitchMin, cfg.pitchMax);
    this._kick();
  }

  /** @private pointerup / pointercancel; dos toques rápidos → setView('front'). */
  _pointerUp(e) {
    const d = this._drag;
    if (!d || e.pointerId !== d.id) return;
    this._drag = null;
    try { this.canvas.releasePointerCapture?.(e.pointerId); } catch { /* already released */ }
    const cfg = SKELETON_CONFIG.view3D, t = nowMs();
    if (e.type !== 'pointerup' || d.moved || t - d.t0 > cfg.tapMaxMs) { this._tap = null; return; }
    const p = this._tap;
    if (p && t - p.t < cfg.doubleTapMs && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 3 * cfg.tapSlopPx) {
      this._tap = null;
      this.setView('front');
    } else {
      this._tap = { t, x: e.clientX, y: e.clientY };
    }
  }

  /**
   * Dibuja un cuadro: fondo, suelo (foco de luz + grilla que se desvanece + sombra) y el esqueleto.
   * Mueve la cámara según el tiempo desde el dibujo anterior (tope 0,1 s) y se sigue dibujando en
   * cuadros de animación mientras la cámara se mueve. Nunca lanza error con poses parciales.
   */
  render() {
    if (this._destroyed) return;
    if (!(this._w > 0 && this._h > 0)) {
      this.resize();
      if (!(this._w > 0 && this._h > 0)) return;
    }
    const t = nowMs();
    const dt = Number.isFinite(this._lastT) ? clamp((t - this._lastT) / 1000, 0, 0.1) : 0;
    this._lastT = t;
    this._lastRender = t;
    this._update(dt);
    const ctx = this.ctx, bg = this.opts.background;
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, this._w, this._h);
    if (bg && bg !== 'transparent') { ctx.fillStyle = bg; ctx.fillRect(0, 0, this._w, this._h); }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (this.opts.grid) this._drawFloor(ctx);
    if (this._hasPose) this._drawPose(ctx);
    ctx.globalAlpha = 1;
    if (this._animating()) this._kick();
  }

  /** @private Hace transitar ángulos, objetivo y distancia de ajuste; calcula el suelo y la base de la cámara. */
  _update(dt) {
    const cfg = SKELETON_CONFIG.view3D, P = this._P, C = this._cam;
    const ease = (tau) => (dt > 0 ? 1 - Math.exp(-dt / tau) : 0);
    if (!this._drag) {
      if (this.opts.autoRotate) this._tyaw += cfg.autoRotateSpeed * dt;
      this._yaw += wrapPi(this._tyaw - this._yaw) * ease(cfg.easeSeconds);
      this._pitch += (this._tpitch - this._pitch) * ease(cfg.easeSeconds);
      if (Math.abs(wrapPi(this._tyaw - this._yaw)) < 1e-4) this._yaw = this._tyaw;
      if (Math.abs(this._tpitch - this._pitch) < 1e-4) this._pitch = this._tpitch;
    }
    const cy = Math.cos(this._yaw), sy = Math.sin(this._yaw), cp = Math.cos(this._pitch), sp = Math.sin(this._pitch);
    C[3] = cy; C[4] = 0; C[5] = -sy;             // derecha (horizontal)
    C[9] = sy * cp; C[10] = sp; C[11] = cy * cp; // atrás: objetivo → cámara
    C[6] = C[10] * C[5] - C[11] * C[4];          // arriba = atrás × derecha
    C[7] = C[11] * C[3] - C[9] * C[5];
    C[8] = C[9] * C[4] - C[10] * C[3];
    this._f = 0.5 * Math.min(this._w, this._h) / Math.tan(cfg.fovDeg * Math.PI / 360);
    if (this._hasPose) {
      let lowAll = Infinity, lowAnkle = Infinity;
      for (let i = 0; i < 17; i++) {
        const y = P[3 * i + 1];
        if (y < lowAll) lowAll = y;
        if ((i === 3 || i === 6) && y < lowAnkle) lowAnkle = y;
      }
      const fl = this._floor = Math.min(lowAnkle - cfg.ankleHeight, lowAll - cfg.floorClearance);
      // Objetivo: X/Z de la pelvis (centroide si falta); altura = mitad de la caja anclada al suelo.
      let tx = P[0], tz = P[2], top = 0, n = 0, mx = 0, mz = 0;
      for (let i = 0; i < 17; i++) {
        if (!Number.isFinite(P[3 * i])) continue;
        mx += P[3 * i]; mz += P[3 * i + 2]; n++;
        top = Math.max(top, P[3 * i + 1] - fl);
      }
      if (!Number.isFinite(tx)) { tx = mx / n; tz = mz / n; }
      const k = this._fresh ? 1 : ease(cfg.followSeconds);
      this._cx += (tx - this._cx) * k; this._cy += (top / 2 - this._cy) * k; this._cz += (tz - this._cz) * k;
      // Ajuste: la menor distancia que deja cada articulación dentro de framing × media vista (y minDepth adelante).
      const ex = (this._w / 2) / this._f * cfg.framing, ey = (this._h / 2) / this._f * cfg.framing;
      let need = cfg.minDistance, rad = 0;
      for (let i = 0; i < 17; i++) {
        if (!Number.isFinite(P[3 * i])) continue;
        const px = P[3 * i] - this._cx, py = P[3 * i + 1] - fl - this._cy, pz = P[3 * i + 2] - this._cz;
        rad = Math.max(rad, Math.hypot(px, py, pz));
        const a = Math.abs(px * C[3] + py * C[4] + pz * C[5]) / ex;
        const b = Math.abs(px * C[6] + py * C[7] + pz * C[8]) / ey;
        const d = Math.max(a, b, cfg.minDepth) + px * C[9] + py * C[10] + pz * C[11];
        if (d > need) need = d;
      }
      this._need = need = Math.min(Math.max(need, cfg.radiusDistance * rad), cfg.maxDistance);
      this._dist += (need - this._dist) * (this._fresh ? 1 : ease(need > this._dist ? cfg.easeSeconds : cfg.fitSeconds));
      this._fresh = false;
    }
    C[0] = this._cx + this._dist * C[9];
    C[1] = this._cy + this._dist * C[10];
    C[2] = this._cz + this._dist * C[11];
  }

  /**
   * @private Proyecta un punto de dibujo (Y medida desde el suelo) en this._ps (px de CSS).
   * @returns {number} profundidad en metros, NaN si queda detrás del plano cercano (this._ps queda NaN)
   */
  _proj(X, Y, Z) {
    const C = this._cam, ps = this._ps;
    const qx = X - C[0], qy = Y - C[1], qz = Z - C[2];
    const depth = -(qx * C[9] + qy * C[10] + qz * C[11]);
    if (!(depth > SKELETON_CONFIG.view3D.near)) { ps[0] = NaN; ps[1] = NaN; return NaN; }
    const k = this._f / depth;
    ps[0] = this._w / 2 + (qx * C[3] + qy * C[4] + qz * C[5]) * k;
    ps[1] = this._h / 2 - (qx * C[6] + qy * C[7] + qz * C[8]) * k;
    return depth;
  }

  /** @private Foco de luz y grilla circular (que se desvanece con la distancia) en el plano del suelo Y = 0. */
  _drawFloor(ctx) {
    const cfg = SKELETON_CONFIG.view3D, C = this._cam, ps = this._ps, R = cfg.gridHalf;
    const cx = this._cx, cz = this._cz;
    if (typeof ctx.createRadialGradient === 'function') {
      if (!this._spotGrad) {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, `rgba(${cfg.gridRGB},${cfg.spotAlpha})`);
        g.addColorStop(1, `rgba(${cfg.gridRGB},0)`);
        this._spotGrad = g;
      }
      // Sin roll de cámara → el disco proyectado es casi una elipse alineada con los ejes.
      const r = 0.8 * R, hl = Math.hypot(C[9], C[11]) || 1, bx = r * C[9] / hl, bz = r * C[11] / hl;
      this._proj(cx - r * C[3], 0, cz - r * C[5]); const xL = ps[0];
      this._proj(cx + r * C[3], 0, cz + r * C[5]); const xR = ps[0];
      this._proj(cx + bx, 0, cz + bz); const yN = ps[1];
      this._proj(cx - bx, 0, cz - bz); const yF = ps[1];
      const rx = Math.abs(xR - xL) / 2, ry = Math.abs(yN - yF) / 2;
      if (rx > 1 && ry > 0.5) {
        ctx.save();
        ctx.translate((xL + xR) / 2, (yN + yF) / 2);
        ctx.scale(rx, ry);
        ctx.beginPath(); ctx.arc(0, 0, 1, 0, TWO_PI);
        ctx.fillStyle = this._spotGrad; ctx.fill();
        ctx.restore();
      }
    }
    const step = cfg.gridStep, N = Math.round(R / step), M = 2 * N + 1, gx = this._gx, gy = this._gy;
    const ox = Math.round(cx / step) * step, oz = Math.round(cz / step) * step;
    for (let i = 0; i < M; i++) {
      for (let j = 0; j < M; j++) {
        this._proj(ox + (i - N) * step, 0, oz + (j - N) * step);
        gx[i * M + j] = ps[0]; gy[i * M + j] = ps[1];
      }
    }
    const nb = this._gridStyles.length, half = step / 2;
    ctx.lineWidth = 1;
    for (let b = 0; b < nb; b++) { // un trazo por anillo de desvanecido
      ctx.beginPath();
      let any = false;
      for (let i = 0; i < M; i++) {
        for (let j = 0; j < M; j++) {
          const k = i * M + j;
          if (gx[k] !== gx[k]) continue; // NaN: detrás de la cámara
          const x0 = ox + (i - N) * step - cx, z0 = oz + (j - N) * step - cz;
          if (i + 1 < M && gx[k + M] === gx[k + M] && Math.floor(Math.hypot(x0 + half, z0) / R * nb) === b) {
            ctx.moveTo(gx[k], gy[k]); ctx.lineTo(gx[k + M], gy[k + M]); any = true;
          }
          if (j + 1 < M && gx[k + 1] === gx[k + 1] && Math.floor(Math.hypot(x0, z0 + half) / R * nb) === b) {
            ctx.moveTo(gx[k], gy[k]); ctx.lineTo(gx[k + 1], gy[k + 1]); any = true;
          }
        }
      }
      if (any) { ctx.strokeStyle = this._gridStyles[b]; ctx.stroke(); }
    }
  }

  /** @private Sombra suave, luego huesos, articulaciones y cabeza ordenados de lejos a cerca. */
  _drawPose(ctx) {
    const cfg = SKELETON_CONFIG.view3D, P = this._P, V = this._V, fl = this._floor, f = this._f, ps = this._ps;
    const sx = this._sx, sy = this._sy, sd = this._sd, hx = this._hx, hy = this._hy;
    const order = this._order, depth = this._depth, minVis = this.opts.minVisibility;
    let dmin = Infinity, dmax = -Infinity;
    for (let i = 0; i < 17; i++) {
      const X = P[3 * i], Z = P[3 * i + 2];
      const d = sd[i] = this._proj(X, P[3 * i + 1] - fl, Z);
      sx[i] = ps[0]; sy[i] = ps[1];
      if (d < dmin) dmin = d;
      if (d > dmax) dmax = d;
      this._proj(X, 0, Z); hx[i] = ps[0]; hy[i] = ps[1];
    }
    if (!(dmax >= dmin)) return;
    const span = dmax - dmin > 1e-6 ? dmax - dmin : 1;
    const boneW = (d) => clamp(2 * cfg.boneRadius * f / d, cfg.minPx, cfg.maxPx);
    if (this.opts.grid) { // sombra: huesos bajados en vertical al suelo, dos pasadas suaves
      ctx.beginPath();
      let any = false;
      for (let i = 1; i < 17; i++) {
        const a = H36M_PARENTS[i];
        if (i !== 10 && hx[a] === hx[a] && hx[i] === hx[i]) { ctx.moveTo(hx[a], hy[a]); ctx.lineTo(hx[i], hy[i]); any = true; }
      }
      if (any) {
        const w = 1.5 * boneW(this._dist);
        ctx.strokeStyle = '#000';
        ctx.globalAlpha = 0.45 * cfg.shadowAlpha; ctx.lineWidth = 2.4 * w; ctx.stroke();
        ctx.globalAlpha = cfg.shadowAlpha; ctx.lineWidth = w; ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    // Cabeza: esfera en torno al punto medio(neck_nose, coronilla); reemplaza el hueso 9→10 y el punto 9.
    let hd = NaN, hsx = NaN, hsy = NaN, hr = 0, hm = cfg.headRadius;
    const ok9 = Number.isFinite(P[27]), ok10 = Number.isFinite(P[30]);
    if (ok9 || ok10) {
      const i0 = ok9 ? 9 : 10, i1 = ok10 ? 10 : 9;
      hd = this._proj((P[3 * i0] + P[3 * i1]) / 2, (P[3 * i0 + 1] + P[3 * i1 + 1]) / 2 - fl, (P[3 * i0 + 2] + P[3 * i1 + 2]) / 2);
      hsx = ps[0]; hsy = ps[1];
      const len = Math.hypot(P[27] - P[30], P[28] - P[31], P[29] - P[32]);
      hm = clamp(Number.isFinite(len) ? 0.6 * len : cfg.headRadius, 0.07, 0.13);
      hr = clamp(hm * f / hd, 2.5, 60);
    }
    // Elementos: 0..15 huesos (articulación hija = elemento + 1), 16..32 articulaciones; invisible → −∞ (al final).
    for (let i = 1; i < 17; i++) {
      const d = i === 10 ? NaN : (sd[H36M_PARENTS[i]] + sd[i]) / 2;
      depth[i - 1] = d === d ? d : -Infinity;
    }
    for (let j = 0; j < 17; j++) {
      const d = j === 9 ? NaN : j === 10 ? hd - hm : sd[j] - cfg.jointRadius;
      depth[16 + j] = d === d ? d : -Infinity;
    }
    skSortFarFirst(order, depth, 33);
    for (let n = 0; n < 33; n++) {
      const it = order[n], dd = depth[it];
      if (dd === -Infinity) break;
      const lvl = Math.round(clamp((dd - dmin) / span, 0, 1) * (V3_SHADES - 1));
      if (it < 16) {
        const b = it + 1, a = H36M_PARENTS[b], w = boneW(dd);
        ctx.globalAlpha = Math.min(V[a], V[b]) < minVis ? cfg.fadedAlpha : 1;
        ctx.beginPath(); ctx.moveTo(sx[a], sy[a]); ctx.lineTo(sx[b], sy[b]);
        ctx.strokeStyle = cfg.outline; ctx.lineWidth = w + 2; ctx.stroke();
        ctx.strokeStyle = this._shade[V3_SIDE[b]][lvl]; ctx.lineWidth = w; ctx.stroke();
        if (w >= 4) { // franja brillante: se lee como un tubo
          const o = 0.18 * w;
          ctx.beginPath(); ctx.moveTo(sx[a] - o, sy[a] - o); ctx.lineTo(sx[b] - o, sy[b] - o);
          ctx.strokeStyle = cfg.gloss; ctx.lineWidth = 0.3 * w; ctx.stroke();
        }
      } else {
        const j = it - 16, head = j === 10;
        const r = head ? hr : clamp(cfg.jointRadius * f / sd[j], cfg.minPx, 0.6 * cfg.maxPx);
        ctx.globalAlpha = V[j] < minVis ? cfg.fadedAlpha : 1;
        ctx.beginPath(); ctx.arc(head ? hsx : sx[j], head ? hsy : sy[j], r, 0, TWO_PI);
        ctx.fillStyle = this._shade[V3_SIDE[j]][lvl]; ctx.fill();
        ctx.strokeStyle = cfg.ring; ctx.lineWidth = head ? 1.5 : Math.max(1, 0.3 * r); ctx.stroke();
      }
    }
  }

  /** @private Verdadero mientras la cámara se sigue moviendo sola (transición, giro automático, ajuste). */
  _animating() {
    return this.opts.autoRotate || this._yaw !== this._tyaw || this._pitch !== this._tpitch
      || Math.abs(this._need - this._dist) > 0.005 * this._dist;
  }

  /** @private Agenda un dibujo propio en el próximo cuadro de animación (solo navegadores). */
  _kick() {
    if (this._raf || this._destroyed || typeof globalThis.requestAnimationFrame !== 'function') return;
    this._raf = globalThis.requestAnimationFrame(() => {
      this._raf = 0;
      if (nowMs() - this._lastRender > 12) this.render();
      else if (this._animating()) this._kick();
    });
  }
}

export { clamp, View3D };
