// FitGram, analizadores de ejercicios: flexiones (CSEP), sentadillas (ACE), plancha en antebrazos (Strand 2014),
// dominadas y fondos. El conteo vive en el núcleo en Rust (nucleo/src/ejercicios.rs, con la explicación de cada
// umbral); este archivo es la puerta de JS. Entrada = Joints de skeleton.mjs#toJoints: j2 en unidades de imagen
// corregidas por aspecto (y HACIA ABAJO = gravedad), j3 en metros (y hacia abajo) o null, t en ms. Salida =
// AnalyzerState (ver CONTRACT.md).
import { llamar, crearObjeto } from './nucleo.mjs';

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

/** Umbrales congelados y mensajes (de dónde sale cada número, en nucleo/src/ejercicios.rs). */
const EX_CONFIG = deepFreeze(llamar('ejercicios.config'));
const CM = EX_CONFIG.common;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
/** Textos de los avisos en el orden del núcleo: check() los devuelve por índice. */
const TEXTOS = llamar('ejercicios.mensajes');

const KEY_JOINTS = {   // partes de un lado ('shoulder' -> 'l_shoulder' | 'r_shoulder') o el punto de la cara 'nose'
  pushup: { toes: ['shoulder', 'elbow', 'wrist', 'hip', 'ankle'], knees: ['shoulder', 'elbow', 'wrist', 'hip', 'knee'] },
  squat: ['shoulder', 'hip', 'knee', 'ankle'],
  plank: ['shoulder', 'elbow', 'hip', 'knee', 'ankle'],
  pullup: ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'nose'],
  dip: ['shoulder', 'elbow', 'wrist', 'hip', 'knee'],
  sideplank: ['shoulder', 'elbow', 'hip', 'knee', 'ankle'],
  bridge: ['shoulder', 'hip', 'knee', 'ankle'],
  hang: ['shoulder', 'elbow', 'wrist', 'hip'],
  wallpush: ['shoulder', 'elbow', 'wrist', 'hip', 'ankle'],
  inclinepush: ['shoulder', 'elbow', 'wrist', 'hip', 'ankle'],
  row: ['shoulder', 'elbow', 'wrist', 'hip', 'ankle'],
  glutebridge: ['shoulder', 'hip', 'knee', 'ankle'],
  benchdip: ['shoulder', 'elbow', 'wrist', 'hip'],
};

/** Los puntos que mira el conteo, en el orden del búfer del núcleo. */
const LADO = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'index', 'pinky'];
const PUNTOS = [...['l_', 'r_'].flatMap((p) => LADO.map((n) => p + n)), 'nose', 'mouth_l', 'mouth_r'];
const NB = 4 + 2 * PUNTOS.length * 5;
const numero = (v) => (typeof v === 'number' ? v : NaN);

/**
 * Crea el analizador de una prueba. Los cuadros llegan como `Joints` (skeleton.mjs#toJoints); los tiempos en ms del reloj de los cuadros.
 *  - `check(joints)` -> `{ ok, msg }`: ¿está bien la posición inicial? (se llama en cada cuadro antes de la prueba)
 *  - `start(t)`: la prueba parte ahora (flexiones/sentadillas: fase 'active' + evento 'start'; plancha: fase 'waiting' hasta
 *    sostener la posición 1 s, luego 'active' con el reloj contado desde el inicio de ese segundo)
 *  - `update(joints)` -> AnalyzerState `{ test, phase, value, invalid, cue, events, metrics, visible, log, endReason, sinVer }`;
 *    `events` son los nuevos desde la llamada anterior. Cuadros con t <= al anterior se ignoran.
 *  - `stop(t, reason='manual')` -> AnalyzerState final (termina la prueba; en la plancha el valor es el reloj en t).
 * @param {'pushup'|'squat'|'plank'|'pullup'|'dip'} test
 * @param {{sex?: 'M'|'F', variant?: 'toes'|'knees'}} [opts] variante de flexiones: 'M' (por defecto) punta de pies, 'F' rodillas (CSEP); `variant` manda
 */
function createAnalyzer(test, opts) {
  opts = opts ?? {};
  const o = crearObjeto('ejercicios.analizador', { test: test ?? null, variant: opts.variant ?? null, sex: opts.sex ?? null });
  const cargar = (op, jn) => {
    const b = o.bufer(NB), j2 = jn && jn.j2, j3 = j2 && jn.j3;
    b[0] = op; b[1] = jn ? numero(jn.t) : NaN; b[2] = j2 ? 1 : 0; b[3] = j3 ? 1 : 0;
    const poner = (capa, base) => {
      for (let i = 0; i < PUNTOS.length; i++) {
        const p = capa[PUNTOS[i]], k = base + i * 5;
        if (!p) { b[k] = 0; continue; }
        b[k] = 1; b[k + 1] = numero(p.x); b[k + 2] = numero(p.y); b[k + 3] = numero(p.z); b[k + 4] = +p.v;
      }
    };
    if (j2) poner(j2, 4);
    if (j3) poner(j3, 4 + PUNTOS.length * 5);
    return o.cuadro(NB);
  };
  return {
    check(jn) {
      const r = cargar(1, jn);
      return { ok: r[0] === 1, msg: TEXTOS[r[1]] };
    },
    start(t) { o.llamar('start', numero(t)); },
    update(jn) { cargar(2, jn); return o.llamar('state'); },
    stop(t, reason = 'manual') { return o.llamar('stop', numero(t), reason ?? null); },
    soltar() { o.soltar(); },
  };
}

/* ------------------------------------------------------------------------
   Huella de las reglas de conteo.

   Si un umbral cambia mientras se está tomando el estudio, las mediciones de
   antes y las de después dejan de ser comparables, y hoy nada lo diría: el
   CSV saldría con 45 filas que parecen una sola tanda. Un número de versión a
   mano no sirve, porque lo que se olvida es justamente subirlo.

   Esto sale de las reglas mismas: cualquier cambio en un umbral cambia la
   huella sin que haya que acordarse de nada. Los textos de los avisos quedan
   fuera a propósito: arreglar una falta de ortografía no vuelve incomparables
   las mediciones de ayer.
   ------------------------------------------------------------------------ */

/**
 * Las claves que NO afectan el conteo y por eso no entran en la huella:
 * textos de los avisos, colores y parámetros de dibujo.
 */
const FUERA_DE_HUELLA = Object.freeze(['msg', 'colors', 'draw2D', 'view3D']);

/** Serializa en orden de claves, para que reordenar el objeto no cambie nada. */
function estable(v) {
  if (Array.isArray(v)) return `[${v.map(estable).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort()
      .filter((k) => !FUERA_DE_HUELLA.includes(k))
      .map((k) => `${k}:${estable(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** FNV-1a de 32 bits en base 36. Corta, legible y suficiente: no es seguridad. */
function huellaDe(reglas) {
  const str = estable(reglas);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).padStart(7, '0');
}

/**
 * Deja el código de una función como algo comparable: sin comentarios y con
 * los espacios colapsados.
 *
 * Es lo mismo que hace `estable` con la configuración. Arreglar una falta de
 * ortografía en un comentario o reindentar un bloque no vuelve incomparables
 * las mediciones de ayer; cambiar una condición sí.
 */
function normalizarCodigo(src) {
  const s = String(src);
  let out = '', i = 0;
  while (i < s.length) {
    const c = s[i], d = s[i + 1];
    if (c === '/' && d === '/') { while (i < s.length && s[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++; i += 2; continue; }
    if (c === '"' || c === "'" || c === '`') {                 // el contenido de un texto va tal cual
      const q = c; out += c; i++;
      while (i < s.length) {
        if (s[i] === '\\') { out += s[i] + (s[i + 1] ?? ''); i += 2; continue; }
        out += s[i];
        if (s[i] === q) { i++; break; }
        i++;
      }
      continue;
    }
    if (/\s/.test(c)) { if (out && !out.endsWith(' ')) out += ' '; i++; continue; }
    out += c; i++;
  }
  return out.trim();
}

/**
 * Huella del código de conteo de esta copia: la calcula el núcleo al compilar, sobre nucleo/src/ejercicios.rs sin
 * comentarios ni espacios repetidos (nucleo/build.rs). Cambiar una condición del conteo cambia la huella tanto
 * como cambiar un umbral; un comentario, no. (Desde el 26-dic-2026, cuando el conteo pasó a Rust: las mediciones
 * de antes quedaron como no comparables, decidido así porque la app todavía no salía a producción.)
 */
function codigoDeConteo() {
  return llamar('ejercicios.codigo');
}

// La huella de esta copia de la app NO se arma acá: tiene que cubrir también
// el suavizado (`SKELETON_CONFIG`), porque cambiar el filtro cambia qué se
// cuenta igual que cambiar un umbral. Se arma en el módulo de la app, que ve
// las dos configuraciones; acá van solo las funciones.

/**
 * Cuánto mira la persona hacia la cámara: separación de los hombros / largo del tronco, en la imagen. Por encima de
 * EX_CONFIG.common.sideViewMax está de frente (o casi) y la rodilla o el codo no se pueden medir. La usa la app para
 * avisar durante la prueba; no cambia qué cuenta como repetición (no está en la huella de las reglas).
 * @param {object} j2 Joints.j2
 * @returns {number|null}
 */
function vistaDeFrente(j2) {
  const ok = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
  const ls = j2?.l_shoulder, rs = j2?.r_shoulder, lh = j2?.l_hip, rh = j2?.r_hip;
  if (!ok(ls) || !ok(rs) || !ok(lh) || !ok(rh)) return null;
  const sx = (ls.x + rs.x) / 2, sy = (ls.y + rs.y) / 2, hx = (lh.x + rh.x) / 2, hy = (lh.y + rh.y) / 2;
  const torso = Math.hypot(sx - hx, sy - hy);
  return torso > 1e-6 ? Math.hypot(ls.x - rs.x, ls.y - rs.y) / torso : null;
}

/**
 * Qué falta para que la app te vea, en palabras: "No veo tus tobillos: aléjate un poco o baja el teléfono".
 * Mira las articulaciones clave de la prueba en el lado que mejor se ve. Solo arma el texto del aviso: no decide
 * nada del conteo (no está en la huella de las reglas). Devuelve null si no falta ninguna.
 * @param {object} jn Joints (skeleton.mjs#toJoints)
 * @param {'pushup'|'squat'|'plank'} test
 * @param {'toes'|'knees'} [variant]
 * @returns {string|null}
 */
function queFalta(jn, test, variant = 'toes') {
  const j2 = jn && jn.j2;
  if (!j2) return null;
  const claves = test === 'pushup' ? KEY_JOINTS.pushup[variant] || KEY_JOINTS.pushup.toes : KEY_JOINTS[test];
  if (!claves) return null;
  const vis = (p, n) => { const q = n === 'nose' ? j2.nose : j2[p + n]; return q && finite(q.v) ? q.v : 0; };   // la nariz no tiene lado
  const lado = ['l_', 'r_'].map((p) => ({ p, s: claves.reduce((a, n) => a + vis(p, n), 0) }))
    .sort((a, b) => b.s - a.s)[0].p;
  const faltan = claves.filter((n) => vis(lado, n) < CM.visMean);
  if (!faltan.length) return null;
  const NOMBRE = { shoulder: 'tus hombros', elbow: 'tus codos', wrist: 'tus muñecas', hip: 'tu cadera', knee: 'tus rodillas', ankle: 'tus tobillos', nose: 'tu cara' };
  const lista = faltan.map((n) => NOMBRE[n]);
  const texto = lista.length === 1 ? lista[0] : `${lista.slice(0, -1).join(', ')} ni ${lista[lista.length - 1]}`;
  const abajo = faltan.some((n) => n === 'knee' || n === 'ankle'), arriba = faltan.some((n) => n === 'shoulder' || n === 'elbow' || n === 'wrist' || n === 'nose');
  const consejo = abajo && arriba ? 'aléjate de la cámara' : abajo ? 'aléjate un poco o baja el teléfono' : arriba ? 'aléjate un poco o sube el teléfono' : 'aléjate un poco de la cámara';
  return `No veo ${texto}: ${consejo}`;
}

export { EX_CONFIG, createAnalyzer, huellaDe, normalizarCodigo, codigoDeConteo, vistaDeFrente, queFalta };
