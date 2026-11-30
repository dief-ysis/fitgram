// FitGram, analizadores de ejercicios: flexiones (CSEP), sentadillas (ACE) y plancha en antebrazos (Strand 2014).
// Autónomo (sin imports, sin DOM). Entrada = Joints de skeleton.mjs#toJoints: j2 en unidades de imagen corregidas por
// aspecto (y HACIA ABAJO = gravedad), j3 en metros (y hacia abajo) o null, t en ms. Salida = AnalyzerState (ver CONTRACT.md).
// Diseño: un núcleo común (elección de lado, visibilidad, suavizado, eventos, estado) + una pequeña máquina de estados por prueba.

/** Umbrales congelados y mensajes. Los comentarios dicen de dónde sale cada número (CONTRACT/protocolo o decisión de ingeniería). */
const EX_CONFIG = Object.freeze({
  common: Object.freeze({
    visMean: 0.5,            // CONTRACT: las articulaciones clave deben verse (visibilidad media de las clave >= 0,5)
    visMinJoint: 0.25,       // ingeniería: una sola articulación clave bajo esto deja el cuadro inservible
    invisibleWarnSec: 1.5,   // CONTRACT: invisible más que esto -> visible=false + aviso
    invisibleEndSec: 4,      // CONTRACT: invisible más que esto -> termina 'not_visible'
    sideMargin: 0.1,         // ingeniería: el otro lado del cuerpo debe verse esto más para cambiar (histéresis)
    smoothSec: 0.2,          // ingeniería: mediana en ventana de tiempo aplicada a cada señal
    smoothMax: 9,            // ingeniería: máximo de muestras en esa ventana
    gapFreezeSec: 0.5,       // ingeniería: huecos entre cuadros más largos que esto son tiempo congelado (no cuenta) ...
    nominalFrameSec: 1 / 30, // ... salvo un cuadro nominal
    startAnchorSec: 2,       // ingeniería: start(t) puede marcarse a lo más esto antes del primer cuadro (protección contra relojes distintos)
    sideViewMax: 0.45,       // ingeniería: separación de hombros / largo del tronco sobre esto = de frente a la cámara
    voidCycleSec: 0.5,       // ingeniería: una repetición en curso durante un corte más largo se descarta (no se juzga)
    goodCueSec: 1.0,         // ingeniería: "¡Bien!" queda en state.cue este tiempo
    badCueSec: 2.0,          // ingeniería: un aviso de corrección queda en state.cue este tiempo
  }),
  pushup: Object.freeze({
    topElbow: 145,           // CONTRACT / CSEP: brazos completamente extendidos (150°) con 5° de tolerancia por el error del ángulo,
                             // como bottomElbow. 29-nov, esqueleto de David del 26-nov: con los brazos estirados el codo medido oscila
                             // entre 144 y 156° y 6 de 24 subidas quedaron bajo 150 (Elías: «no empieza» y «no toma las primeras reps»)
    bottomElbow: 95,         // CONTRACT / CSEP: codos a ~90° abajo
    descentElbow: 140,       // ingeniería: histéresis, la repetición parte cuando el codo baja de esto
    partialRise: 30,         // ingeniería: una subida de >= 30° después del fondo ...
    partialDrop: 12,         // ... que vuelve a caer 12° antes de extender ...
    partialHoldSec: 0.25,    // ... y se queda abajo este tiempo (el ruido no lo imita) = repetición incompleta ("Extiende los brazos")
    minLine: 163,            // CONTRACT dice ~155; ajustado: 163 = ~9 cm de desvío de la cadera respecto de la línea hombro-tobillo, así la
                             // cadera hundida de 12 cm (158,7°) y la alta de 15 cm (153,6°) del generador se detectan con margen
    minLineKnees: 160,       // la misma tolerancia de ~9 cm en la línea más corta hombro-cadera-rodilla (variante de rodillas)
    lineHoldSec: 0.3,        // ingeniería: la línea debe quedar bajo minLine este tiempo en una repetición (una muestra ruidosa no es cadera hundida)
    startTorsoMax: 50,       // ingeniería: inclinación del torso en la posición inicial (la variante de rodillas se inclina ~35°)
    attemptElbow: 125,       // ingeniería: una bajada que nunca pasa de esto es un titubeo, no un intento de repetición (se ignora)
    startElbowMin: 145,      // = topElbow: brazos extendidos antes de empezar
    pauseSec: 4,             // CONTRACT: ninguna repetición completa durante este tiempo después de la primera -> termina 'pause'
    firstRepSec: 15,         // CONTRACT: ninguna repetición este tiempo después del inicio -> termina 'pause'
    maxRepSec: 8,            // arreglo de revisión: una repetición lenta en curso puede durar esto antes de que la regla de no descansar termine la prueba
    maxInvalidInRow: 2,      // CONTRACT: repeticiones no válidas seguidas que terminan la prueba ('technique')
  }),
  squat: Object.freeze({
    standKnee: 160,          // CONTRACT: de pie = rodilla >= 160 ...
    standTorso: 60,          // ingeniería: ... y torso inclinado >= 60 respecto de la horizontal (casi vertical)
    descentKnee: 150,        // ingeniería: histéresis, la repetición parte cuando la rodilla baja de esto
    bottomKnee: 70,          // arreglo de revisión: el ángulo de rodilla es solo RESPALDO cuando faltan las alturas de cadera/rodilla (con la canilla a ~30°, 95° sigue 35° sobre paralelo)
    attemptHipDrop: 0.18,    // arreglo de revisión: la cadera debe bajar >= 0,18 muslos bajo su altura de pie para que cuente como intento (pasos o cambios de peso se ignoran)
    maxRepSec: 8,            // arreglo de revisión: una repetición en curso puede durar esto antes de que la regla de no descansar termine la prueba
    attemptKnee: 135,        // ingeniería: una bajada que nunca pasa de esto es un titubeo, no un intento de repetición (se ignora)
    parallelTol: 0.15,       // CONTRACT: cadera a la altura de la rodilla (o más abajo) menos 15 % del largo del muslo cuenta como paralelo
    partialRise: 30, partialDrop: 12, partialHoldSec: 0.25,   // ingeniería: la misma regla de repetición incompleta que en flexiones ("Sube completo")
    pauseSec: 4, firstRepSec: 15, maxInvalidInRow: 2,   // CONTRACT
  }),
  plank: Object.freeze({
    startTorsoMax: 25,       // CONTRACT: torso a ~25° o menos de la horizontal
    elbowMin: 70, elbowMax: 110,   // CONTRACT: codos doblados ~70-110°
    armTiltMax: 20,          // ingeniería: brazo a 20° o menos de la vertical (codo bajo el hombro)
    kneeMin: 150,            // ingeniería: rodillas rectas (CONTRACT: "rodillas rectas")
    lineOk: 160,             // CONTRACT: línea del cuerpo hombro-cadera-tobillo >= ~160
    lineHys: 3,              // ingeniería: histéresis para que el ruido cerca de 160 no haga saltar el estado
    holdSec: 1.0,            // CONTRACT: sostener la posición 1 s parte el reloj (contado desde el inicio de ese segundo)
    cueAfterSec: 1.0,        // CONTRACT: línea < 160 por > 1 s -> aviso de corrección
    cueWindowSec: 5.0,       // CONTRACT: un aviso falla si la postura no se corrige en 5 s
    restoreSec: 0.5,         // CONTRACT: corregida = línea >= 160 durante 0,5 s
    maxFailedCues: 2,        // CONTRACT: avisos fallidos seguidos que terminan la prueba ('technique')
    lostLine: 130,           // CONTRACT: línea < ~130 = rodillas/caderas en el suelo
    lostLineSec: 0.3,        // ingeniería: filtro de rebote para la regla de la línea
    lostTorso: 40,           // ingeniería: inclinación del torso sobre esto ...
    lostTorsoSec: 1.0,       // CONTRACT: ... por > 1 s = ya no está horizontal
    lostArmTilt: 45,         // ingeniería (25-nov-2026, video de David): acostado en el suelo, la línea y el torso siguen rectos, pero
    lostArmSec: 1.0,         // el brazo pasa de casi vertical (5-30°) a 60-85°: sobre 45° durante 1 s = perdió la posición
    startTimeoutSec: 30,     // ingeniería: si no sostiene la posición en este tiempo después de start() -> termina 'position_lost'
  }),
  // Pruebas con barra, traídas de fitgram-v1 de José (26-nov-2026). Las unidades de largo son troncos (hombro-cadera).
  pullup: Object.freeze({
    topElbow: 150,           // protocolo (Thomas 2020 / USMC): brazos completamente extendidos colgado. La v1 usaba 155 (mitad de la
                             // banda 150-160); se baja a 150, igual que flexiones, por el ruido real del codo (27-nov, ver dip)
    descentElbow: 140,       // ingeniería: histéresis (como en flexiones), la repetición parte cuando el codo baja de esto
    attemptElbow: 130,       // ingeniería: un tirón cuyo codo nunca baja de esto (~10 cm de subida) es un encogimiento, no se juzga
    chinExtend: 1.0,         // ingeniería: mentón = boca + 1,0 x (boca - nariz) (el mentón queda bajo la boca más o menos lo que
                             // la boca queda bajo la punta de la nariz; sigue a la cabeza cuando se inclina hacia atrás)
    noseChin: 0.2,           // ingeniería: sin boca visible -> mentón = nariz + 0,2 troncos (~10 cm) más abajo
    chinTol: 0.04,           // ingeniería: el mentón puede quedar 0,04 troncos (~2 cm) bajo la línea de la barra: error de la
                             // estimación del mentón y de los nudillos como línea de la barra (protocolo: el mentón pasa la barra)
    hangMin: 0.5,            // inicio: manos >= 0,5 troncos (~25 cm) sobre los hombros = colgado de la barra (colgado ~1,2)
    stillSec: 1.0,           // protocolo "colgado quieto": check() mira el último segundo ...
    stillSwing: 0.2,         // ... y pide menos de 0,2 troncos (~10 cm) de recorrido de la cadera respecto de las manos
    kipHipRange: 35,         // protocolo (sin impulso): rango del ángulo de cadera en una repetición sobre esto = subir rodillas
                             // (una repetición estricta flexiona la cadera 10-20° de contrapeso; un kip, 50+)
    kipKneeRange: 45,        // protocolo: rango del ángulo de rodilla sobre esto = patada (piernas dobladas o rectas quedan quietas)
    kipSwing: 0.4,           // protocolo (sin balanceo): recorrido horizontal de la cadera respecto de las manos sobre 0,4 troncos
                             // (~20 cm); una repetición estricta mueve la cadera < 10 cm
    offBar: 0.3,             // posición perdida (soltó): manos a más de 0,3 troncos (~15 cm) de la línea de la barra fijada en
                             // reposo; los nudillos se mueven < 5 cm mientras agarran
    handsLow: 0.3,           // posición perdida (no cuelga): manos más de 0,3 troncos bajo los hombros (arriba con el pecho a la
                             // barra quedan a lo más ~0,2 bajo; de pie con los brazos abajo ~1,1)
    lostSec: 0.5,            // ingeniería: filtro de rebote de las reglas de posición perdida (un error de un punto dura menos)
    barFollowSec: 1.0,       // ingeniería: en reposo la línea de la barra sigue el desvío lento de las manos con esta constante
    partialRise: 30, partialDrop: 12, partialHoldSec: 0.25,   // ingeniería: regla de repetición incompleta ("Extiende los brazos abajo")
    pauseSec: 4, firstRepSec: 15, maxRepSec: 8, maxInvalidInRow: 2,   // reglas del CONTRACT de las pruebas de repeticiones; descansar
                             // colgado más de 4 s rompe el protocolo de "máximo continuo"
  }),
  dip: Object.freeze({
    topElbow: 150,           // protocolo (Thomas 2020): codos completamente extendidos arriba. La v1 usaba 155; en las grabaciones de
                             // David (26-nov) el brazo estirado en el apoyo medía 140-175° (manos tapadas por las barras, cámara
                             // cerca y baja) y la prueba nunca partía con «Extiende los brazos». 150 = el mismo umbral de
                             // flexiones, dentro de la banda 150-160 del protocolo. Pendiente que José lo confirme.
    descentElbow: 140,       // ingeniería: histéresis (como en flexiones)
    attemptElbow: 120,       // ingeniería: un fondo que nunca baja de esto (cuarto de fondo, acomodarse en el apoyo) no se juzga;
                             // 5° bajo flexiones de margen contra el ruido de los ángulos de mundo; los fondos fallidos se quedan
                             // en ~105-110° y sí se juzgan, y los cuartos de fondo repetidos terminan por la regla de pausa de 4 s
    bottomElbow: 95,         // protocolo: codo a 90° o menos; +5° de tolerancia por el error del ángulo (como en flexiones)
    shoulderElbowTol: 0.05,  // protocolo alternativo: hombro hasta la altura del codo, dentro de 0,05 troncos (~2,5 cm, brazo a
                             // ~5° de la horizontal)
    startTorsoMin: 55,       // inicio: torso a 35° o menos de la vertical (derecho en el apoyo; abajo se inclina 20-30°)
    supportMin: 0.8,         // inicio: manos >= 0,8 troncos (~40 cm) bajo los hombros = brazos estirados sobre las barras
    kickKneeRange: 40,       // protocolo (sin ayuda de piernas): rango del ángulo de rodilla sobre esto = patada o impulso del suelo
    offBar: 0.3, lostSec: 0.5, barFollowSec: 1.0,   // como en dominadas: manos fuera de la línea > 0,5 s = se bajó de las barras
    partialRise: 30, partialDrop: 12, partialHoldSec: 0.25,   // ingeniería: regla de repetición incompleta ("Extiende los brazos arriba")
    pauseSec: 4, firstRepSec: 15, maxRepSec: 8, maxInvalidInRow: 2,   // reglas del CONTRACT (descansar en el apoyo > 4 s = pausa)
  }),
  msg: Object.freeze({
    good: '¡Bien!', lower: 'Baja más', extend: 'Extiende los brazos', hipLow: 'Cadera caída', hipHigh: 'Cadera alta',
    depth: 'Baja hasta muslos paralelos', standUp: 'Sube completo', raiseHip: 'Sube la cadera', lowerHip: 'Baja la cadera',
    notVisible: 'No te veo completo', sideOn: 'Ponte de lado a la cámara', hold: 'Mantén la posición',
    pushupPos: 'Ponte en posición de flexiones', standTall: 'Ponte de pie, erguido', kneesStraight: 'Estira las rodillas',
    plankPos: 'Apóyate en antebrazos y puntas de los pies', plankArms: 'Apoya los antebrazos bajo los hombros',
    ready: '¡Bien! Mantén la posición', go: '¡Comienza!',
    pullupPos: 'Cuélgate de la barra con los brazos extendidos', chinOver: 'Pasa el mentón sobre la barra',
    extendDown: 'Extiende los brazos abajo', noSwing: 'Sin balanceo',
    dipPos: 'Apóyate en las paralelas con los brazos extendidos', dipDepth: 'Baja hasta 90° de codo',
    extendUp: 'Extiende los brazos arriba', noKick: 'Sin impulso de piernas',
    end: Object.freeze({ manual: 'Prueba terminada', technique: 'Fin: técnica no válida', pause: 'Fin: pausa muy larga',
      position_lost: 'Fin: perdiste la posición', not_visible: 'Fin: no te veo' }),
    endByTest: Object.freeze({   // textos de término propios de cada prueba (mandan sobre `end`)
      pullup: Object.freeze({ position_lost: 'Fin: soltaste la barra' }),
      dip: Object.freeze({ position_lost: 'Fin: bajaste de las paralelas' }),
    }),
  }),
});

const CM = EX_CONFIG.common, MSG = EX_CONFIG.msg;
const DEG = 180 / Math.PI;
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const r1 = (v) => (finite(v) ? Math.round(v * 10) / 10 : null);

/** Ángulo interior en b (grados) para puntos {x, y[, z]}; usa z solo si los tres puntos la tienen. */
function angleAt(a, b, c) {
  const has3 = finite(a.z) && finite(b.z) && finite(c.z);
  const u = [a.x - b.x, a.y - b.y, has3 ? a.z - b.z : 0], w = [c.x - b.x, c.y - b.y, has3 ? c.z - b.z : 0];
  const n = Math.hypot(...u) * Math.hypot(...w);
  if (!(n > 1e-9)) return null;
  return Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / n))) * DEG;
}

/** Suavizador de mediana en ventana de tiempo por señal; resiste t irregulares y saltos. */
function makeSmoother() {
  const buf = {};
  const get = (key) => {
    const b = buf[key];
    if (!b || !b.length) return null;
    const s = b.map((x) => x[1]).sort((p, q) => p - q), m = s.length >> 1;
    return s.length & 1 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  return {
    push(key, t, v) {
      const b = (buf[key] ??= []);
      if (finite(v)) b.push([t, v]);
      while (b.length && (t - b[0][0] > CM.smoothSec || b.length > CM.smoothMax)) b.shift();
      return get(key);
    },
    get,
    reset() { for (const k of Object.keys(buf)) delete buf[k]; },
  };
}

// ---- Medición: señales de cada cuadro para el lado del cuerpo elegido ------------------------------------------
const PARTS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];
const SIGNALS = ['elbow', 'knee', 'hip', 'line', 'torso', 'tilt', 'dev', 'hipKnee', 'hipH', 'sideView'];
// Las pruebas con barra agregan: handY (línea de apoyo en la barra), chinY (unidades de j2), tl (largo del tronco) y
// handSh / hipBar / shEl (en troncos).
const BAR_SIGNALS = [...SIGNALS, 'handY', 'chinY', 'tl', 'handSh', 'hipBar', 'shEl'];
const BAR_TESTS = new Set(['pullup', 'dip']);
const KEY_JOINTS = {   // partes de un lado ('shoulder' -> 'l_shoulder' | 'r_shoulder') o el punto de la cara 'nose'
  pushup: { toes: ['shoulder', 'elbow', 'wrist', 'hip', 'ankle'], knees: ['shoulder', 'elbow', 'wrist', 'hip', 'knee'] },
  squat: ['shoulder', 'hip', 'knee', 'ankle'],
  plank: ['shoulder', 'elbow', 'hip', 'knee', 'ankle'],
  pullup: ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'nose'],   // la cara da el mentón
  dip: ['shoulder', 'elbow', 'wrist', 'hip', 'knee'],
};

/** Visibilidad media de hombro/codo/muñeca/cadera/rodilla/tobillo de un lado ('l_' | 'r_'). */
function sideScore(j2, p) {
  let s = 0;
  for (const n of PARTS) s += j2[p + n] ? j2[p + n].v : 0;
  return s / PARTS.length;
}

/** Lado del cuerpo con mayor visibilidad media; cambia solo si el otro lado gana por más de sideMargin. */
function pickSide(j2, prev) {
  const ml = sideScore(j2, 'l_'), mr = sideScore(j2, 'r_');
  if (prev == null) return ml >= mr ? 'l_' : 'r_';
  const cand = ml > mr ? 'l_' : 'r_';
  return cand !== prev && Math.abs(ml - mr) > CM.sideMargin ? cand : prev;
}

/**
 * Señales crudas del lado p. Los ángulos de flexión usan j3 cuando las tres articulaciones se ven ahí; si no, j2 (corregido
 * por aspecto). Las señales ligadas a la gravedad usan solo j2 (y hacia abajo): torso/tilt son inclinaciones respecto de la
 * horizontal/vertical, dev es la distancia con signo de la cadera a la línea hombro-tobillo (rodillas: hombro-rodilla) como
 * fracción de esa línea (+ = cadera abajo = hundida), hipKnee es (cadera.y - rodilla.y) / largo del muslo (+ = cadera bajo la rodilla).
 */
function measure(jn, p, test, variant) {
  const j2 = jn.j2, j3 = jn.j3 || null, g = (n) => j2[p + n] || null;
  const vs = (test === 'pushup' ? KEY_JOINTS.pushup[variant] : KEY_JOINTS[test]).map((n) => {
    const q = n === 'nose' ? j2.nose : g(n);
    return q ? q.v : 0;
  });
  const good = vs.reduce((a, b) => a + b, 0) / vs.length >= CM.visMean && Math.min(...vs) >= CM.visMinJoint;
  const use3 = (...ns) => j3 && ns.every((n) => j3[p + n] && j3[p + n].v >= CM.visMean);
  const ang = (a, b, c) => {
    if (use3(a, b, c)) return angleAt(j3[p + a], j3[p + b], j3[p + c]);
    return g(a) && g(b) && g(c) ? angleAt(g(a), g(b), g(c)) : null;
  };
  const S = g('shoulder'), H = g('hip'), K = g('knee'), E = g('elbow'), L = g(variant === 'knees' ? 'knee' : 'ankle');
  const sig = { elbow: ang('shoulder', 'elbow', 'wrist'), knee: ang('hip', 'knee', 'ankle'), hip: ang('shoulder', 'hip', 'knee'),
    line: ang('shoulder', 'hip', variant === 'knees' ? 'knee' : 'ankle'),
    torso: S && H ? Math.atan2(Math.abs(S.y - H.y), Math.abs(S.x - H.x)) * DEG : null,
    tilt: S && E ? Math.atan2(Math.abs(E.x - S.x), Math.abs(E.y - S.y)) * DEG : null,
    dev: null, hipKnee: null, hipH: null, sideView: null };
  if (S && H && L && Math.abs(L.x - S.x) > 1e-6) {
    const dx = L.x - S.x, dy = L.y - S.y, len = Math.hypot(dx, dy);
    sig.dev = (-((H.x - S.x) * dy - (H.y - S.y) * dx) / len * Math.sign(dx)) / len;
  }
  if (H && K && Math.hypot(H.x - K.x, H.y - K.y) > 1e-6) sig.hipKnee = (H.y - K.y) / Math.hypot(H.x - K.x, H.y - K.y);
  // hipH: altura de la cadera sobre el suelo (tobillo/talón visible más bajo), en muslos; distingue una sentadilla de un paso.
  const floorY = Math.max(...['l_ankle', 'r_ankle', 'l_heel', 'r_heel'].map((n) => (j2[n] && j2[n].v >= CM.visMinJoint ? j2[n].y : -Infinity)));
  if (H && K && Number.isFinite(floorY) && Math.hypot(H.x - K.x, H.y - K.y) > 1e-6) sig.hipH = (floorY - H.y) / Math.hypot(H.x - K.x, H.y - K.y);
  if (j2.l_shoulder && j2.r_shoulder && S && H && Math.hypot(S.x - H.x, S.y - H.y) > 1e-6) {
    sig.sideView = Math.hypot(j2.l_shoulder.x - j2.r_shoulder.x, j2.l_shoulder.y - j2.r_shoulder.y) / Math.hypot(S.x - H.x, S.y - H.y);
  }
  if (BAR_TESTS.has(test)) Object.assign(sig, barSignals(j2, S, H, E, test));
  return { good, sig };
}

/**
 * Señales de las pruebas con barra (solo j2, y hacia abajo = gravedad). La barra no se detecta: su línea es el punto de
 * apoyo de las manos (promedio de los nudillos del índice y del meñique, si no la muñeca) promediado entre AMBAS manos,
 * porque la mano cercana está más cerca de la cámara y una cámara bajo la barra la muestra más arriba que la lejana; su
 * promedio queda en el plano medio, como la cara. chinY = boca + chinExtend x (boca - nariz) (solo nariz: + noseChin
 * troncos). tl = largo del tronco (escala). handSh = (hombro - manos) / tl, + = manos sobre los hombros;
 * hipBar = (cadera - manos).x / tl (balanceo); shEl = (hombro - codo).y / tl, + = hombro bajo el codo.
 */
function barSignals(j2, S, H, E, test) {
  const ok = (q) => q && q.v >= CM.visMinJoint && finite(q.x) && finite(q.y);
  const mean = (qs) => (qs.length ? { x: qs.reduce((a, q) => a + q.x, 0) / qs.length, y: qs.reduce((a, q) => a + q.y, 0) / qs.length } : null);
  const handOf = (s) => mean([j2[s + 'index'], j2[s + 'pinky']].filter(ok)) ?? (ok(j2[s + 'wrist']) ? j2[s + 'wrist'] : null);
  const hand = mean([handOf('l_'), handOf('r_')].filter(Boolean));
  const tl = S && H && Math.hypot(S.x - H.x, S.y - H.y) > 1e-6 ? Math.hypot(S.x - H.x, S.y - H.y) : null;
  const nose = ok(j2.nose) ? j2.nose : null, mouth = mean([j2.mouth_l, j2.mouth_r].filter(ok));
  const c = EX_CONFIG.pullup;
  let chinY = null;
  if (test === 'pullup' && nose && mouth) chinY = mouth.y + c.chinExtend * (mouth.y - nose.y);
  else if (test === 'pullup' && nose && tl) chinY = nose.y + c.noseChin * tl;
  return { handY: hand ? hand.y : null, chinY, tl,
    handSh: hand && S && tl ? (S.y - hand.y) / tl : null,
    hipBar: hand && H && tl ? (H.x - hand.x) / tl : null,
    shEl: S && E && tl ? (S.y - E.y) / tl : null };
}

// ---- Revisión de la posición inicial (la usan check() y la espera de la plancha) ------------------------------
const needs = (sm, ...ks) => ks.every((k) => finite(sm[k]));
const hipMsg = (sm) => (finite(sm.dev) && sm.dev > 0 ? MSG.raiseHip : MSG.lowerHip);   // hundida -> subir, alta -> bajar

/** Primer problema de la posición inicial de flexiones, o null. */
function pushupIssue(sm, variant) {
  const c = EX_CONFIG.pushup;
  if (!needs(sm, 'torso', 'elbow', 'line')) return MSG.notVisible;
  if (finite(sm.sideView) && sm.sideView > CM.sideViewMax) return MSG.sideOn;
  if (sm.torso > c.startTorsoMax) return MSG.pushupPos;
  if (sm.elbow < c.startElbowMin) return MSG.extend;
  return sm.line < (variant === 'knees' ? c.minLineKnees : c.minLine) ? hipMsg(sm) : null;
}

/** Primer problema de la posición inicial de sentadillas, o null. */
function squatIssue(sm) {
  const c = EX_CONFIG.squat;
  if (!needs(sm, 'torso', 'knee')) return MSG.notVisible;
  if (finite(sm.sideView) && sm.sideView > CM.sideViewMax) return MSG.sideOn;
  if (sm.torso < c.standTorso) return MSG.standTall;
  return sm.knee < c.standKnee ? MSG.kneesStraight : null;
}

/** Primer problema de la posición inicial de la plancha, o null. */
function plankIssue(sm) {
  const c = EX_CONFIG.plank;
  if (!needs(sm, 'torso', 'elbow', 'tilt', 'knee', 'line')) return MSG.notVisible;
  if (finite(sm.sideView) && sm.sideView > CM.sideViewMax) return MSG.sideOn;
  if (sm.torso > c.startTorsoMax) return MSG.plankPos;
  if (sm.tilt > c.armTiltMax || sm.elbow < c.elbowMin || sm.elbow > c.elbowMax) return MSG.plankArms;
  if (sm.knee < c.kneeMin) return MSG.kneesStraight;
  return sm.line < c.lineOk ? hipMsg(sm) : null;
}

/** Primer problema del inicio de dominadas (colgado quieto, de lado), o null; swing = recorrido de la cadera en el último stillSec. */
function pullupIssue(sm, variant, swing) {
  const c = EX_CONFIG.pullup;
  if (!needs(sm, 'elbow', 'handSh')) return MSG.notVisible;
  if (finite(sm.sideView) && sm.sideView > CM.sideViewMax) return MSG.sideOn;
  if (sm.handSh < c.hangMin) return MSG.pullupPos;
  if (sm.elbow < c.topElbow) return MSG.extend;
  return finite(swing) && swing > c.stillSwing ? MSG.noSwing : null;
}

/** Primer problema del inicio de fondos (derecho en el apoyo de las paralelas, brazos estirados, de lado), o null. */
function dipIssue(sm) {
  const c = EX_CONFIG.dip;
  if (!needs(sm, 'elbow', 'handSh', 'torso')) return MSG.notVisible;
  if (finite(sm.sideView) && sm.sideView > CM.sideViewMax) return MSG.sideOn;
  if (sm.torso < c.startTorsoMin || sm.handSh > -c.supportMin * 0.5) return MSG.dipPos;   // no está derecho / manos no bajo los hombros
  if (sm.elbow < c.topElbow || sm.handSh > -c.supportMin) return MSG.extend;
  return null;
}

const ISSUE = { pushup: pushupIssue, squat: squatIssue, plank: plankIssue, pullup: pullupIssue, dip: dipIssue };

// ---- Núcleo: estado común, eventos, avisos --------------------------------------------------------------------
function createCore(test, variant) {
  const S = { test, variant, started: false, phase: 'waiting', value: 0, invalid: 0, log: [], events: [], timed: null, sticky: null,
    visible: true, endReason: null, lastT: null, frozen: 0, startEff: 0, eff: 0, badStart: null, side: null, cur: {}, sm: makeSmoother() };
  S.emit = (type, t, msg) => S.events.push({ type, t, msg });
  S.timedCue = (level, msg, sec) => { S.timed = { level, msg, until: S.eff + sec }; };
  S.end = (reason, t) => {
    if (S.phase === 'ended') return;
    S.phase = 'ended'; S.endReason = reason; S.sticky = null; S.timed = null;
    S.emit('end', t, MSG.end[reason] ?? MSG.end.manual);
  };
  return S;
}

function stateOf(S) {
  const live = S.phase !== 'ended', m = S.cur;
  const timed = S.timed && S.timed.until > S.eff ? { level: S.timed.level, msg: S.timed.msg } : null;
  const cue = !live ? null : !S.visible ? { level: 'bad', msg: MSG.notVisible } : S.sticky ? { ...S.sticky } : timed;
  return { test: S.test, phase: S.phase, value: S.value, invalid: S.invalid, cue, events: S.events.splice(0),
    metrics: { elbow: r1(m.elbow), knee: r1(m.knee), hip: r1(m.hip), line: r1(m.line), torso: r1(m.torso),
      hipKnee: finite(m.hipKnee) ? Math.round(m.hipKnee * 100) / 100 : null },
    visible: S.visible, log: S.log.map((e) => ({ ...e })), endReason: S.endReason,
    // Segundos en que la app NO estuvo mirando: detector sin encontrar a nadie
    // o cuadros que llegaron tarde. Las repeticiones que pasen ahí no se
    // cuentan, y sin este número el resultado sale bajo sin decir por qué.
    sinVer: r1(S.frozen) };
}

// ---- Flexiones / sentadillas: una máquina de ciclos (listo -> arriba -> abajo -> arriba ...) ------------------------------------
const REP_SPECS = {
  pushup: { sig: 'elbow', descent: 'descentElbow', attempt: 'attemptElbow', msgDepth: MSG.lower, msgPartial: MSG.extend,
    isTop: (sm, c) => finite(sm.elbow) && sm.elbow >= c.topElbow,
    depth: (sm, c) => finite(sm.elbow) && sm.elbow <= c.bottomElbow,
    line: true,
    quality: (cyc) => (cyc.lineBad ? (cyc.dev > 0 ? MSG.hipLow : MSG.hipHigh) : null) },
  squat: { sig: 'knee', descent: 'descentKnee', attempt: 'attemptKnee', msgDepth: MSG.depth, msgPartial: MSG.standUp,
    isTop: (sm, c) => finite(sm.knee) && sm.knee >= c.standKnee && (!finite(sm.torso) || sm.torso >= c.standTorso),
    depth: (sm, c) => (finite(sm.hipKnee) ? sm.hipKnee >= -c.parallelTol : finite(sm.knee) && sm.knee <= c.bottomKnee),
    hipDrop: true,
    quality: () => null },
  // Pruebas con barra (v1 de José): el reposo ("arriba" de la máquina) es el brazo extendido (colgado / apoyo); la
  // repetición sale de ahí.
  pullup: { sig: 'elbow', descent: 'descentElbow', attempt: 'attemptElbow', msgDepth: MSG.chinOver, msgPartial: MSG.extendDown,
    isTop: (sm, c) => finite(sm.elbow) && sm.elbow >= c.topElbow,
    depth: (sm, c, ctx) => finite(sm.chinY) && finite(sm.tl) && finite(ctx.bar) && (ctx.bar - sm.chinY) / sm.tl >= -c.chinTol,
    ranges: ['hip', 'knee', 'hipBar'],
    quality: (cyc, c) => (span(cyc, 'hip') > c.kipHipRange || span(cyc, 'knee') > c.kipKneeRange || span(cyc, 'hipBar') > c.kipSwing
      ? MSG.noSwing : null) },
  dip: { sig: 'elbow', descent: 'descentElbow', attempt: 'attemptElbow', msgDepth: MSG.dipDepth, msgPartial: MSG.extendUp,
    isTop: (sm, c) => finite(sm.elbow) && sm.elbow >= c.topElbow,
    depth: (sm, c) => (finite(sm.elbow) && sm.elbow <= c.bottomElbow) || (finite(sm.shEl) && sm.shEl >= -c.shoulderElbowTol),
    ranges: ['knee'],
    quality: (cyc, c) => (span(cyc, 'knee') > c.kickKneeRange ? MSG.noKick : null) },
};
/** Rango (máx - mín) de la señal k durante un ciclo; 0 si nunca se vio. */
const span = (cyc, k) => (cyc.rng[k] ? cyc.rng[k][1] - cyc.rng[k][0] : 0);

/**
 * Una repetición = dejar arriba (señal < descent), pasar por el fondo, volver arriba. Un ciclo completo es válido si llegó
 * a la profundidad y (flexiones) mantuvo la línea del cuerpo / (barra) no hubo balanceo ni ayuda de piernas; una subida
 * que vuelve a caer antes de arriba es incompleta. `ctx` lleva el contexto de la prueba para la regla de profundidad
 * (barra: ctx.bar, la línea de la barra). Devuelve { voidCycle, cycle, timers, step (= cycle + timers), started, atRest }.
 */
function repMachine(S, test, ctx = {}) {
  const spec = REP_SPECS[test], c = EX_CONFIG[test];
  const m = { st: 'ready', cyc: null, lastEff: null, streak: 0, dropSince: null, topHipH: null, started: false };
  const newCycle = (sm) => ({ min: sm[spec.sig], peak: sm[spec.sig], depthOk: false, lineSince: null, lineBad: false, dev: 0,
    startEff: S.eff, hip0: m.topHipH, hipMin: finite(sm.hipH) ? sm.hipH : null, rng: {} });
  const track = (cyc, sm) => {
    const v = sm[spec.sig];
    if (finite(sm.hipH)) cyc.hipMin = cyc.hipMin == null ? sm.hipH : Math.min(cyc.hipMin, sm.hipH);
    if (v < cyc.min) { cyc.min = v; cyc.peak = v; } else cyc.peak = Math.max(cyc.peak, v);
    if (spec.depth(sm, c, ctx)) cyc.depthOk = true;
    for (const k of spec.ranges || []) {
      if (!finite(sm[k])) continue;
      const r = cyc.rng[k];
      if (r) { r[0] = Math.min(r[0], sm[k]); r[1] = Math.max(r[1], sm[k]); } else cyc.rng[k] = [sm[k], sm[k]];
    }
    if (spec.line && finite(sm.line)) {          // sostenido, no una sola muestra ruidosa
      if (sm.line >= (S.variant === 'knees' ? c.minLineKnees : c.minLine)) cyc.lineSince = null;
      else {
        cyc.lineSince ??= S.eff;
        if (S.eff - cyc.lineSince >= c.lineHoldSec) { cyc.lineBad = true; cyc.dev = finite(sm.dev) ? sm.dev : cyc.dev; }
      }
    }
  };
  const finish = (cyc, partial, t) => {
    if (cyc.min > c[spec.attempt]) return;          // titubeo: nunca dejó arriba de verdad, nada que juzgar
    // Un paso o un cambio de peso dobla la rodilla sin bajar la cadera: no es intento de sentadilla, nada que juzgar.
    if (spec.hipDrop && finite(cyc.hip0) && finite(cyc.hipMin) && cyc.hip0 - cyc.hipMin < c.attemptHipDrop) return;
    const reason = !cyc.depthOk ? spec.msgDepth : partial ? spec.msgPartial : spec.quality(cyc, c);
    const valid = reason == null;
    if (valid) S.value++; else S.invalid++;
    S.log.push({ t, valid, reason });
    S.emit(valid ? 'rep' : 'invalid', t, valid ? MSG.good : reason);
    S.timedCue(valid ? 'good' : 'bad', valid ? MSG.good : reason, valid ? CM.goodCueSec : CM.badCueSec);
    m.lastEff = S.eff;
    m.streak = valid ? 0 : m.streak + 1;
    if (m.streak >= c.maxInvalidInRow) S.end('technique', t);
  };
  return {
    voidCycle() {                      // hubo movimiento sin ver: espera el próximo arriba completo y reinicia la ventana de pausa
      if (m.st !== 'down') return;
      m.st = 'ready'; m.cyc = null; m.dropSince = null;
      if (m.lastEff != null) m.lastEff = S.eff;
    },
    cycle(sm, t) {
      const v = sm[spec.sig];
      if (!finite(v)) return;
      if (m.st === 'ready') { if (spec.isTop(sm, c)) { m.st = 'top'; if (finite(sm.hipH)) m.topHipH = sm.hipH; } }
      else if (m.st === 'top') {
        if (v < c[spec.descent]) { m.st = 'down'; m.started = true; m.cyc = newCycle(sm); track(m.cyc, sm); }
        else if (finite(sm.hipH) && spec.isTop(sm, c)) m.topHipH = sm.hipH;
      }
      else {
        track(m.cyc, sm);
        if (spec.isTop(sm, c)) { finish(m.cyc, false, t); m.st = 'top'; m.dropSince = null; if (finite(sm.hipH)) m.topHipH = sm.hipH; }
        else if (m.cyc.peak - m.cyc.min >= c.partialRise && v <= m.cyc.peak - c.partialDrop) {
          m.dropSince ??= S.eff;
          if (S.eff - m.dropSince >= c.partialHoldSec) {
            finish(m.cyc, true, t);
            m.cyc = newCycle(sm); track(m.cyc, sm); m.dropSince = null;      // la recaída es el inicio de la próxima bajada
          }
        } else m.dropSince = null;
      }
    },
    timers(t) {
      const since = m.lastEff ?? S.startEff, limit = m.lastEff == null ? c.firstRepSec : c.pauseSec;
      // No se permite descansar, pero una repetición lenta que sigue moviéndose no es pausa (hasta maxRepSec).
      const midRep = m.st === 'down' && m.cyc && S.eff - m.cyc.startEff <= c.maxRepSec;
      if (S.eff - since > limit && !midRep) S.end('pause', t);
    },
    step(sm, t) {
      this.cycle(sm, t);
      if (S.phase !== 'ended') this.timers(t);
    },
    started: () => m.started,          // ya partió al menos una repetición
    atRest: () => m.st === 'top',      // en la posición de reposo entre repeticiones
  };
}

// ---- Pruebas con barra (dominadas, fondos): máquina de ciclos + línea de la barra + "soltó la barra" ---------------
/**
 * La barra está fija en la imagen (corregida por inclinación), así que su línea es la altura de las manos en reposo: se
 * fija en los primeros cuadros, se vuelve a fijar en cada cuadro de reposo hasta que parte la primera repetición (subirse,
 * cambiar el agarre) y después solo puede desviarse despacio en reposo. Manos fuera de esa línea (o, en dominadas, bajo
 * los hombros) durante lostSec = soltó / se bajó -> 'position_lost'; mientras tanto la repetición en curso queda
 * congelada, así que soltar nunca completa una repetición. (Traída de fitgram-v1 de José, 26-nov-2026.)
 */
function barMachine(S, test) {
  const c = EX_CONFIG[test], ctx = { bar: null }, rep = repMachine(S, test, ctx), m = { offSince: null, lastEff: null };
  const rest = (sm) => finite(sm.elbow) && sm.elbow >= c.topElbow && finite(sm.handSh) && (test === 'pullup'
    ? sm.handSh >= c.hangMin
    : sm.handSh <= -c.supportMin && finite(sm.torso) && sm.torso >= c.startTorsoMin);
  return {
    voidCycle: rep.voidCycle,
    step(sm, t) {
      const dt = m.lastEff == null ? 0 : S.eff - m.lastEff, hy = sm.handY, tl = sm.tl;
      m.lastEff = S.eff;
      const scaled = finite(hy) && finite(tl) && tl > 1e-6;
      if (scaled) {
        if (ctx.bar == null || (!rep.started() && rest(sm))) ctx.bar = hy;
        else if (rep.atRest() && rest(sm) && Math.abs(hy - ctx.bar) < c.offBar * tl) ctx.bar += (hy - ctx.bar) * Math.min(1, dt / c.barFollowSec);
      }
      const off = scaled && ((rep.started() && Math.abs(hy - ctx.bar) > c.offBar * tl) ||
        (test === 'pullup' && finite(sm.handSh) && sm.handSh < -c.handsLow));
      if (off) {
        m.offSince ??= S.eff;
        if (S.eff - m.offSince >= c.lostSec) { S.end('position_lost', t); return; }
      } else {
        m.offSince = null;
        rep.cycle(sm, t);
      }
      if (S.phase !== 'ended') rep.timers(t);
    },
  };
}

// ---- Plancha: espera (sostener 1 s) -> activa (reloj + avisos de corrección) -> terminada -----------------------
function plankMachine(S) {
  const c = EX_CONFIG.plank;
  const m = { active: false, holdStart: null, holdStartT: 0, bad: false, badSince: null, okSince: null,
    pend: null, fails: 0, lostLine: null, lostTorso: null, lostLineT: null, lostTorsoT: null, lostArm: null, lostArmT: null };
  const settle = (ok, t) => {              // resuelve el aviso de corrección pendiente
    const p = m.pend;
    m.pend = null; S.sticky = null;
    S.log.push({ t: p.t, valid: ok, reason: p.msg });
    if (ok) { m.fails = 0; S.timedCue('good', MSG.good, CM.goodCueSec); }
    else { S.invalid++; m.fails++; if (m.fails >= c.maxFailedCues) S.end('technique', t); }
  };
  return {
    // El reloj de la plancha usa el tiempo real de los cuadros (un corte corto del seguimiento no lo pausa); los avisos usan S.eff.
    stopValue(tMs) { if (m.active) S.value = Math.max(S.value, r1((tMs - m.holdStartT) / 1000)); },
    step(sm, t) {
      const eff = S.eff;
      if (!m.active) {
        const issue = plankIssue(sm);
        if (issue == null) {
          if (m.holdStart == null) { m.holdStart = eff; m.holdStartT = t; }
          S.sticky = { level: 'good', msg: MSG.hold };
          if (eff - m.holdStart >= c.holdSec - 1e-6) {          // el reloj parte al inicio del segundo sostenido
            m.active = true; S.phase = 'active'; S.sticky = null;
            S.value = r1((t - m.holdStartT) / 1000);
            S.emit('start', m.holdStartT, MSG.hold);
          }
        } else { m.holdStart = null; S.sticky = { level: 'warn', msg: issue }; }
        if (!m.active && eff - S.startEff > c.startTimeoutSec) S.end('position_lost', t);
        return;
      }
      S.value = r1((t - m.holdStartT) / 1000);
      m.lostLine = finite(sm.line) && sm.line < c.lostLine ? (m.lostLine ?? eff) : null;
      m.lostTorso = finite(sm.torso) && sm.torso > c.lostTorso ? (m.lostTorso ?? eff) : null;
      m.lostLineT = m.lostLine == null ? null : (m.lostLineT ?? t);
      m.lostTorsoT = m.lostTorso == null ? null : (m.lostTorsoT ?? t);
      m.lostArm = finite(sm.tilt) && sm.tilt > c.lostArmTilt ? (m.lostArm ?? eff) : null;
      m.lostArmT = m.lostArm == null ? null : (m.lostArmT ?? t);
      if ((m.lostLine != null && eff - m.lostLine >= c.lostLineSec) || (m.lostTorso != null && eff - m.lostTorso >= c.lostTorsoSec)
        || (m.lostArm != null && eff - m.lostArm >= c.lostArmSec)) {
        // La plancha terminó cuando la posición empezó a perderse, no cuando se confirmó.
        const lossT = Math.min(...[m.lostLineT, m.lostTorsoT, m.lostArmT].filter((x) => x != null));
        S.value = r1(Math.max(0, (lossT - m.holdStartT) / 1000));
        S.end('position_lost', t);
        return;
      }
      if (finite(sm.line)) { if (sm.line < c.lineOk) m.bad = true; else if (sm.line >= c.lineOk + c.lineHys) m.bad = false; }
      if (m.bad) { m.badSince ??= eff; m.okSince = null; } else { m.badSince = null; m.okSince ??= eff; }
      if (m.pend) {
        if (m.okSince != null && eff - m.okSince >= c.restoreSec) settle(true, t);
        else if (eff - m.pend.eff >= c.cueWindowSec) settle(false, t);
      }
      if (S.phase !== 'ended' && !m.pend && m.badSince != null && eff - m.badSince >= c.cueAfterSec) {
        const msg = hipMsg(sm);                 // sale de nuevo al tiro si el primer aviso falló y la cadera sigue fuera de la línea
        m.pend = { eff, t, msg };
        S.sticky = { level: 'warn', msg };
        S.emit('cue', t, msg);
      }
    },
  };
}

// ---- API pública -----------------------------------------------------------------------------------------------
/**
 * Crea el analizador de una prueba. Los cuadros llegan como `Joints` (skeleton.mjs#toJoints); los tiempos en ms del reloj de los cuadros.
 *  - `check(joints)` -> `{ ok, msg }`: ¿está bien la posición inicial? (se llama en cada cuadro antes de la prueba)
 *  - `start(t)`: la prueba parte ahora (flexiones/sentadillas: fase 'active' + evento 'start'; plancha: fase 'waiting' hasta
 *    sostener la posición 1 s, luego 'active' con el reloj contado desde el inicio de ese segundo)
 *  - `update(joints)` -> AnalyzerState `{ test, phase, value, invalid, cue, events, metrics, visible, log, endReason }`;
 *    `events` son los nuevos desde la llamada anterior ('rep'|'invalid'|'cue'|'start'|'end'; una repetición no válida llega por
 *    su evento 'invalid', cuyo msg es el motivo, y por `cue`, sin un evento 'cue' aparte). Cuadros con t <= al anterior se ignoran.
 *  - `stop(t, reason='manual')` -> AnalyzerState final (termina la prueba; en la plancha el valor es el reloj en t).
 * @param {'pushup'|'squat'|'plank'} test
 * @param {{sex?: 'M'|'F', variant?: 'toes'|'knees'}} [opts] variante de flexiones: 'M' (por defecto) punta de pies, 'F' rodillas (CSEP); `variant` manda
 * @returns {{check: (joints: object) => {ok: boolean, msg: string}, start: (t: number) => void,
 *   update: (joints: object) => object, stop: (t: number, reason?: string) => object}}
 */
function createAnalyzer(test, opts) {
  opts = opts ?? {};
  if (!REP_SPECS[test] && test !== 'plank') throw new Error(`createAnalyzer: unknown test "${test}"`);
  const variant = test === 'pushup' && (opts.variant ?? (opts.sex === 'F' ? 'knees' : 'toes')) === 'knees' ? 'knees' : 'toes';
  const bar = BAR_TESTS.has(test), keys = bar ? BAR_SIGNALS : SIGNALS;
  let S, machine;
  const reset = () => {
    S = createCore(test, variant);
    machine = test === 'plank' ? plankMachine(S) : bar ? barMachine(S, test) : repMachine(S, test);
  };
  reset();
  const pre = makeSmoother();
  let preSide = null, preT = -Infinity, preSwing = [];
  const feed = (sm, ts, sig) => { for (const k of keys) sm.push(k, ts, sig[k]); };
  const read = (sm) => { const o = {}; for (const k of keys) o[k] = sm.get(k); return o; };
  /** Inicio de dominadas: recorrido de la cadera respecto de las manos en el último stillSec (null mientras no hay dato). */
  const swingOf = (ts, sm) => {
    if (test !== 'pullup') return null;
    if (finite(sm.hipBar)) preSwing.push([ts, sm.hipBar]);
    while (preSwing.length && ts - preSwing[0][0] > EX_CONFIG.pullup.stillSec) preSwing.shift();
    if (!preSwing.length) return null;
    const v = preSwing.map((e) => e[1]);
    return Math.max(...v) - Math.min(...v);
  };
  return {
    check(jn) {
      if (!jn || !jn.j2) return { ok: false, msg: MSG.notVisible };
      const ts = jn.t / 1000;
      if (!finite(ts)) return { ok: false, msg: MSG.notVisible };
      if (ts < preT) { pre.reset(); preSide = null; preSwing = []; }
      preT = ts;
      preSide = pickSide(jn.j2, preSide);
      const { good, sig } = measure(jn, preSide, test, variant);
      if (!good) return { ok: false, msg: MSG.notVisible };
      feed(pre, ts, sig);
      const sm = read(pre), issue = ISSUE[test](sm, variant, swingOf(ts, sm));
      return issue ? { ok: false, msg: issue } : { ok: true, msg: MSG.ready };
    },
    start(t) {
      reset();
      S.started = true; S.startEff = S.eff = t / 1000;
      S.phase = test === 'plank' ? 'waiting' : 'active';
      if (test !== 'plank') S.emit('start', t, MSG.go);
    },
    update(jn) {
      if (S.phase === 'ended' || !jn || !jn.j2) return stateOf(S);
      const ts = jn.t / 1000;
      if (!finite(ts) || (S.lastT != null && ts <= S.lastT)) return stateOf(S);   // cuadro malo / que retrocede / repetido
      if (S.lastT == null) S.startEff = Math.max(S.startEff, ts - CM.startAnchorSec);              // start(t) marcado mucho antes del primer cuadro
      S.side = pickSide(jn.j2, S.side);
      const { good, sig } = measure(jn, S.side, test, variant);
      const dt = S.lastT == null ? 0 : ts - S.lastT, stepDt = dt > CM.gapFreezeSec ? CM.nominalFrameSec : dt;
      S.lastT = ts;
      S.frozen += dt - stepDt;                                          // un hueco largo cuenta como un cuadro nominal
      if (!good) {
        S.frozen += stepDt;                                             // los temporizadores y la máquina se congelan mientras no se ve
        if (S.badStart == null) S.badStart = ts;
        if (S.started) {
          if (ts - S.badStart > CM.invisibleWarnSec && S.visible) { S.visible = false; S.emit('cue', jn.t, MSG.notVisible); }
          if (ts - S.badStart > CM.invisibleEndSec) S.end('not_visible', jn.t);   // el reloj de la plancha queda en el último cuadro bueno
        }
        return stateOf(S);
      }
      if (S.badStart != null && ts - S.badStart > CM.voidCycleSec && machine.voidCycle) machine.voidCycle();
      S.badStart = null; S.visible = true; S.eff = ts - S.frozen;
      feed(S.sm, ts, sig);
      S.cur = read(S.sm);
      if (S.started) machine.step(S.cur, jn.t);
      return stateOf(S);
    },
    stop(t, reason = 'manual') {
      if (S.phase !== 'ended') {
        /* Cuánto rato lleva sin llegar un cuadro. update() solo sabe contar el
           tiempo de los cuadros que llegan: si la cámara se queda pegada no
           pasa nada por ahí, y sin esta cuenta la plancha se lleva de regalo
           todo el rato que la app no vio, con sinVer en cero. Para la persona
           que hizo la prueba es el mismo problema que no verla, visto desde el
           otro lado, así que se trata igual. */
        const ts = t / 1000;
        const hueco = S.lastT == null || !finite(ts) ? 0 : Math.max(0, ts - S.lastT);
        if (hueco > CM.gapFreezeSec) {
          S.frozen += hueco - CM.nominalFrameSec;        // el hueco cuenta como un cuadro nominal, igual que en update()
          if (hueco > CM.invisibleEndSec) { S.visible = false; reason = 'not_visible'; }
        }
        // El reloj no puede pasar del último cuadro que llegó. Si ahora mismo no se ve a nadie, se queda en el último valor bueno.
        if (S.started && machine.stopValue && S.badStart == null) {
          machine.stopValue(hueco > CM.gapFreezeSec ? (S.lastT + CM.nominalFrameSec) * 1000 : t);
        }
        S.end(reason, t);
      }
      return stateOf(S);
    },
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
 * Las funciones que deciden qué se cuenta.
 *
 * Entran en la huella porque cambiar una de ellas cambia el resultado tanto
 * como cambiar un umbral. Pasó de verdad: arreglar cómo se cierra una prueba
 * cuando la cámara se queda pegada cambió lo que mide la plancha, y una huella
 * que solo mirara la configuración habría dicho que las mediciones de antes y
 * las de después son comparables.
 *
 * Lo que queda fuera es lo que no cuenta nada: los textos, el dibujo, la
 * pantalla de validación, la huella misma.
 */
const CODIGO_DE_CONTEO = Object.freeze([angleAt, makeSmoother, sideScore, pickSide, measure, barSignals,
  pushupIssue, squatIssue, plankIssue, pullupIssue, dipIssue, createCore, stateOf, repMachine, barMachine, plankMachine,
  createAnalyzer]);

/** Huella del código de conteo de esta copia. */
function codigoDeConteo() {
  return huellaDe(CODIGO_DE_CONTEO.map((f) => normalizarCodigo(f.toString())));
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
