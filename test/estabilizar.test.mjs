// Estabilizar el dibujo cuando una parte del cuerpo no se ve (27-nov-2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crearEstabilizador, ESTAB_CONFIG } from '../src/dominio/estabilizar.mjs';

/** Cuadro de 33 puntos: caderas en (cx, 0.5), muñeca izquierda (15) en (cx + 0.2, 0.3) con la visibilidad dada. */
function cuadro(t, cx, visMuneca = 0.95, xMuneca = null) {
  const lm = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, z: 0, visibility: 0.95 }));
  lm[23] = { x: cx - 0.02, y: 0.5, z: 0, visibility: 0.95 };
  lm[24] = { x: cx + 0.02, y: 0.5, z: 0, visibility: 0.95 };
  lm[15] = { x: xMuneca ?? cx + 0.2, y: 0.3, z: 0, visibility: visMuneca };
  return { t, lm, world: null, aspect: 1 };
}

test('un punto que deja de verse se dibuja donde estaba, siguiendo a la cadera', () => {
  const e = crearEstabilizador();
  e.aplicar(cuadro(0, 0.5));
  // la muñeca se pierde y MediaPipe la adivina lejos; la persona se corrió 0,05 a la derecha
  const r = e.aplicar(cuadro(200, 0.55, 0.1, 0.9));
  assert.ok(Math.abs(r.lm[15].x - 0.75) < 1e-9, `sigue a la cadera: ${r.lm[15].x}`);
  assert.ok(Math.abs(r.lm[15].y - 0.3) < 1e-9);
  assert.equal(r.lm[15].visibility, ESTAB_CONFIG.visSostenido, 'se dibuja tenue');
});

test('si pasa mucho rato sin verse, deja de inventar', () => {
  const e = crearEstabilizador();
  e.aplicar(cuadro(0, 0.5));
  const r = e.aplicar(cuadro(ESTAB_CONFIG.holdMs + 100, 0.5, 0.1, 0.9));
  assert.equal(r.lm[15].x, 0.9, 'queda como llegó');
  assert.equal(r.lm[15].visibility, 0.1);
});

test('los puntos que se ven no se tocan, y un punto que nunca se vio tampoco', () => {
  const e = crearEstabilizador();
  const a = cuadro(0, 0.5, 0.1, 0.9);
  const r = e.aplicar(a);
  assert.deepEqual(r.lm[15], a.lm[15], 'nunca se vio: no hay de dónde sacarlo');
  const b = cuadro(100, 0.5);
  assert.deepEqual(e.aplicar(b).lm, b.lm);
});

test('si el tiempo retrocede (clip nuevo, vuelta del demo) olvida lo anterior', () => {
  const e = crearEstabilizador();
  e.aplicar(cuadro(5000, 0.5));
  const r = e.aplicar(cuadro(100, 0.5, 0.1, 0.9));
  assert.equal(r.lm[15].x, 0.9);
});

test('no cambia la entrada y aguanta cuadros vacíos', () => {
  const e = crearEstabilizador();
  e.aplicar(cuadro(0, 0.5));
  const f = cuadro(100, 0.5, 0.1, 0.9);
  const copia = JSON.stringify(f);
  e.aplicar(f);
  assert.equal(JSON.stringify(f), copia);
  assert.equal(e.aplicar(null), null);
});

/* ------------------------------------------------- largos de hueso fijos en el 3D (29-nov) */
import { crearLargosFijos } from '../src/dominio/estabilizar.mjs';

/** Esqueleto H36M de pie con la canilla izquierda de largo `canilla` y el codo izquierdo doblado. */
function pose17(canilla = 0.4) {
  const P = Array.from({ length: 17 }, () => ({ x: 0, y: 0, z: 0, v: 0.9 }));
  const set = (i, x, y, z = 0) => { P[i] = { x, y, z, v: 0.9 }; };
  set(0, 0, 0); set(1, -0.1, 0); set(2, -0.1, 0.4); set(3, -0.1, 0.8);
  set(4, 0.1, 0); set(5, 0.1, 0.4); set(6, 0.1, 0.4 + canilla);
  set(7, 0, -0.25); set(8, 0, -0.5); set(9, 0, -0.6); set(10, 0, -0.75);
  set(11, 0.18, -0.5); set(12, 0.18, -0.25); set(13, 0.38, -0.25);
  set(14, -0.18, -0.5); set(15, -0.18, -0.25); set(16, -0.18, 0);
  return P;
}

test('largos fijos: un cuadro con la canilla encogida se corrige al largo aprendido', () => {
  const L = crearLargosFijos();
  for (let k = 0; k < 20; k++) L.aplicar(pose17(0.4));
  const out = L.aplicar(pose17(0.1));               // MediaPipe la encogió a 10 cm
  const largo = Math.hypot(out[6].x - out[5].x, out[6].y - out[5].y);
  assert.ok(Math.abs(largo - 0.4) < 0.02, `canilla ${largo}`);
  assert.ok(out[6].y > out[5].y, 'mantiene la dirección (hacia abajo)');
});

test('largos fijos: no cambian los ángulos de las articulaciones', () => {
  const L = crearLargosFijos();
  for (let k = 0; k < 20; k++) L.aplicar(pose17());
  const P = pose17(); P[13] = { x: 0.18 + 0.05, y: -0.25 + 0.05, z: 0.02, v: 0.9 };   // antebrazo corto y torcido
  const out = L.aplicar(P);
  const ang = (a, b, c) => { const u = [a.x - b.x, a.y - b.y, a.z - b.z], w = [c.x - b.x, c.y - b.y, c.z - b.z];
    return Math.acos((u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / Math.hypot(...u) / Math.hypot(...w)); };
  assert.ok(Math.abs(ang(P[11], P[12], P[13]) - ang(out[11], out[12], out[13])) < 1e-9);
});

test('largos fijos: sin muestras suficientes deja el esqueleto como llegó', () => {
  const L = crearLargosFijos();
  const P = pose17(0.1), out = L.aplicar(P);
  assert.equal(out[6].y, P[6].y);
});
