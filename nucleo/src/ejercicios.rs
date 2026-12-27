//! Conteo de repeticiones: flexiones (CSEP), sentadillas (ACE), plancha en antebrazos (Strand 2014),
//! dominadas y fondos (traídas de fitgram-v1 de José, 26-nov-2026).
//!
//! Entrada: los Joints de skeleton.mjs#toJoints (j2 en unidades de imagen corregidas por aspecto, y hacia
//! abajo = gravedad; j3 en metros o ausente; t en ms), en binario. Salida: el AnalyzerState de CONTRACT.md.
//! Diseño: un núcleo común (lado, visibilidad, suavizado, eventos, estado) + una máquina por prueba.
//!
//! Este archivo entra entero en la huella de las reglas (build.rs): cambiar una condición cambia la huella;
//! los comentarios y los espacios no. Para que la huella no dependa de cómo se escriben los textos de las
//! comillas simples, aquí no se usan literales de carácter.

use std::collections::VecDeque;

use serde_json::{json, Map, Value};

use crate::js::{hypot, redondear, valor_numero};

/* ------------------------------------------------------------------ umbrales */

/// Umbrales congelados (`EX_CONFIG`). De dónde sale cada número: CONTRACT/protocolo o decisión de ingeniería.
static CONFIG: &[(&str, &[(&str, f64)])] = &[
    ("common", &[
        ("visMean", 0.5),            // CONTRACT: las articulaciones clave deben verse (visibilidad media >= 0,5)
        ("visMinJoint", 0.25),       // ingeniería: una sola articulación clave bajo esto deja el cuadro inservible
        ("invisibleWarnSec", 1.5),   // CONTRACT: invisible más que esto -> visible=false + aviso
        ("invisibleEndSec", 4.0),    // CONTRACT: invisible más que esto -> termina 'not_visible'
        ("sideMargin", 0.1),         // ingeniería: el otro lado debe verse esto más para cambiar (histéresis)
        ("smoothSec", 0.2),          // ingeniería: mediana en ventana de tiempo aplicada a cada señal
        ("smoothMax", 9.0),          // ingeniería: máximo de muestras en esa ventana
        ("gapFreezeSec", 0.5),       // ingeniería: huecos entre cuadros más largos que esto son tiempo congelado ...
        ("nominalFrameSec", 1.0 / 30.0), // ... salvo un cuadro nominal
        ("startAnchorSec", 2.0),     // ingeniería: start(t) puede marcarse a lo más esto antes del primer cuadro
        ("sideViewMax", 0.45),       // ingeniería: separación de hombros / tronco sobre esto = de frente a la cámara
        ("voidCycleSec", 0.5),       // ingeniería: una repetición en curso durante un corte más largo se descarta
        ("goodCueSec", 1.0),         // ingeniería: "¡Bien!" queda en state.cue este tiempo
        ("badCueSec", 2.0),          // ingeniería: un aviso de corrección queda en state.cue este tiempo
    ]),
    ("pushup", &[
        ("topElbow", 145.0),         // CONTRACT / CSEP: brazos extendidos (150°) con 5° de tolerancia por el error del ángulo.
                                     // 29-nov, esqueleto de David del 26-nov: estirado oscila entre 144 y 156°
        ("bottomElbow", 95.0),       // CONTRACT / CSEP: codos a ~90° abajo
        ("descentElbow", 140.0),     // ingeniería: histéresis, la repetición parte cuando el codo baja de esto
        ("partialRise", 30.0),       // ingeniería: una subida de >= 30° después del fondo ...
        ("partialDrop", 12.0),       // ... que vuelve a caer 12° antes de extender ...
        ("partialHoldSec", 0.25),    // ... y se queda abajo este tiempo = repetición incompleta ("Extiende los brazos")
        ("minLine", 163.0),          // CONTRACT ~155; ajustado: 163 = ~9 cm de desvío de la cadera respecto de hombro-tobillo
        ("minLineKnees", 160.0),     // la misma tolerancia en la línea hombro-cadera-rodilla (variante de rodillas)
        ("lineHoldSec", 0.3),        // ingeniería: la línea debe quedar bajo minLine este tiempo en una repetición
        ("startTorsoMax", 50.0),     // ingeniería: inclinación del torso en la posición inicial (rodillas ~35°)
        ("attemptElbow", 125.0),     // ingeniería: una bajada que nunca pasa de esto es un titubeo (se ignora)
        ("startElbowMin", 145.0),    // = topElbow: brazos extendidos antes de empezar
        ("pauseSec", 4.0),           // CONTRACT: ninguna repetición en este tiempo después de la primera -> 'pause'
        ("firstRepSec", 15.0),       // CONTRACT: ninguna repetición este tiempo después del inicio -> 'pause'
        ("maxRepSec", 8.0),          // revisión: una repetición lenta en curso puede durar esto antes de la regla de pausa
        ("maxInvalidInRow", 2.0),    // CONTRACT: repeticiones no válidas seguidas que terminan la prueba ('technique')
    ]),
    ("wallpush", &[  // flexión en pared: las mismas reglas de flexiones, con el cuerpo casi vertical
        ("topElbow", 145.0),         // CONTRACT / CSEP: brazos extendidos (150°) con 5° de tolerancia por el error del ángulo.
                                     // 29-nov, esqueleto de David del 26-nov: estirado oscila entre 144 y 156°
        ("bottomElbow", 95.0),       // CONTRACT / CSEP: codos a ~90° abajo
        ("descentElbow", 140.0),     // ingeniería: histéresis, la repetición parte cuando el codo baja de esto
        ("partialRise", 30.0),       // ingeniería: una subida de >= 30° después del fondo ...
        ("partialDrop", 12.0),       // ... que vuelve a caer 12° antes de extender ...
        ("partialHoldSec", 0.25),    // ... y se queda abajo este tiempo = repetición incompleta ("Extiende los brazos")
        ("minLine", 163.0),          // CONTRACT ~155; ajustado: 163 = ~9 cm de desvío de la cadera respecto de hombro-tobillo
        ("minLineKnees", 160.0),     // la misma tolerancia en la línea hombro-cadera-rodilla (variante de rodillas)
        ("lineHoldSec", 0.3),        // ingeniería: la línea debe quedar bajo minLine este tiempo en una repetición
        ("startTorsoMin", 55.0), ("startTorsoMax", 85.0), // ingeniería ⚖️: inclinación del cuerpo (provisoria)
        ("attemptElbow", 125.0),     // ingeniería: una bajada que nunca pasa de esto es un titubeo (se ignora)
        ("startElbowMin", 145.0),    // = topElbow: brazos extendidos antes de empezar
        ("pauseSec", 4.0),           // CONTRACT: ninguna repetición en este tiempo después de la primera -> 'pause'
        ("firstRepSec", 15.0),       // CONTRACT: ninguna repetición este tiempo después del inicio -> 'pause'
        ("maxRepSec", 8.0),          // revisión: una repetición lenta en curso puede durar esto antes de la regla de pausa
        ("maxInvalidInRow", 2.0),    // CONTRACT: repeticiones no válidas seguidas que terminan la prueba ('technique')
    ]),
    ("inclinepush", &[  // flexión inclinada (manos en un banco): las mismas reglas, cuerpo inclinado
        ("topElbow", 145.0),         // CONTRACT / CSEP: brazos extendidos (150°) con 5° de tolerancia por el error del ángulo.
                                     // 29-nov, esqueleto de David del 26-nov: estirado oscila entre 144 y 156°
        ("bottomElbow", 95.0),       // CONTRACT / CSEP: codos a ~90° abajo
        ("descentElbow", 140.0),     // ingeniería: histéresis, la repetición parte cuando el codo baja de esto
        ("partialRise", 30.0),       // ingeniería: una subida de >= 30° después del fondo ...
        ("partialDrop", 12.0),       // ... que vuelve a caer 12° antes de extender ...
        ("partialHoldSec", 0.25),    // ... y se queda abajo este tiempo = repetición incompleta ("Extiende los brazos")
        ("minLine", 163.0),          // CONTRACT ~155; ajustado: 163 = ~9 cm de desvío de la cadera respecto de hombro-tobillo
        ("minLineKnees", 160.0),     // la misma tolerancia en la línea hombro-cadera-rodilla (variante de rodillas)
        ("lineHoldSec", 0.3),        // ingeniería: la línea debe quedar bajo minLine este tiempo en una repetición
        ("startTorsoMin", 15.0), ("startTorsoMax", 55.0), // ingeniería ⚖️: inclinación del cuerpo (provisoria)
        ("attemptElbow", 125.0),     // ingeniería: una bajada que nunca pasa de esto es un titubeo (se ignora)
        ("startElbowMin", 145.0),    // = topElbow: brazos extendidos antes de empezar
        ("pauseSec", 4.0),           // CONTRACT: ninguna repetición en este tiempo después de la primera -> 'pause'
        ("firstRepSec", 15.0),       // CONTRACT: ninguna repetición este tiempo después del inicio -> 'pause'
        ("maxRepSec", 8.0),          // revisión: una repetición lenta en curso puede durar esto antes de la regla de pausa
        ("maxInvalidInRow", 2.0),    // CONTRACT: repeticiones no válidas seguidas que terminan la prueba ('technique')
    ]),
    ("row", &[  // dominada australiana: FitnessGram «modified pull-up» (Cooper Institute, 2010): cuerpo recto, talones en el suelo
        ("topElbow", 145.0),         // CONTRACT / CSEP: brazos extendidos (150°) con 5° de tolerancia por el error del ángulo.
                                     // 29-nov, esqueleto de David del 26-nov: estirado oscila entre 144 y 156°
        ("bottomElbow", 95.0),       // ⚖️ ingeniería: FitnessGram pide el pecho a la elástica (18–20 cm bajo la barra); codo a ~90°
        ("descentElbow", 140.0),     // ingeniería: histéresis, la repetición parte cuando el codo baja de esto
        ("partialRise", 30.0),       // ingeniería: una subida de >= 30° después del fondo ...
        ("partialDrop", 12.0),       // ... que vuelve a caer 12° antes de extender ...
        ("partialHoldSec", 0.25),    // ... y se queda abajo este tiempo = repetición incompleta ("Extiende los brazos")
        ("minLine", 163.0),          // CONTRACT ~155; ajustado: 163 = ~9 cm de desvío de la cadera respecto de hombro-tobillo
        ("minLineKnees", 160.0),     // la misma tolerancia en la línea hombro-cadera-rodilla (variante de rodillas)
        ("lineHoldSec", 0.3),        // ingeniería: la línea debe quedar bajo minLine este tiempo en una repetición
        ("startTorsoMin", 5.0), ("startTorsoMax", 60.0), // ingeniería ⚖️: cuerpo bajo la barra, inclinado
        ("handAboveMin", 0.5),       // ingeniería: manos >= 0,5 troncos sobre los hombros (colgado de la barra)
        ("attemptElbow", 125.0),     // ingeniería: una bajada que nunca pasa de esto es un titubeo (se ignora)
        ("startElbowMin", 145.0),    // = topElbow: brazos extendidos antes de empezar
        ("pauseSec", 4.0),           // CONTRACT: ninguna repetición en este tiempo después de la primera -> 'pause'
        ("firstRepSec", 15.0),       // CONTRACT: ninguna repetición este tiempo después del inicio -> 'pause'
        ("maxRepSec", 8.0),          // revisión: una repetición lenta en curso puede durar esto antes de la regla de pausa
        ("maxInvalidInRow", 2.0),    // CONTRACT: repeticiones no válidas seguidas que terminan la prueba ('technique')
    ]),
    ("squat", &[
        ("standKnee", 160.0),        // CONTRACT: de pie = rodilla >= 160 ...
        ("standTorso", 60.0),        // ingeniería: ... y torso >= 60° respecto de la horizontal
        ("descentKnee", 150.0),      // ingeniería: histéresis, la repetición parte cuando la rodilla baja de esto
        ("bottomKnee", 70.0),        // revisión: el ángulo de rodilla es solo RESPALDO cuando faltan las alturas de cadera/rodilla
        ("attemptHipDrop", 0.18),    // revisión: la cadera debe bajar >= 0,18 muslos para que cuente como intento
        ("maxRepSec", 8.0),          // revisión: como en flexiones
        ("attemptKnee", 135.0),      // ingeniería: una bajada que nunca pasa de esto es un titubeo (se ignora)
        ("parallelTol", 0.15),       // CONTRACT: cadera a la altura de la rodilla menos 15 % del muslo cuenta como paralelo
        ("partialRise", 30.0), ("partialDrop", 12.0), ("partialHoldSec", 0.25), // la regla de incompleta ("Sube completo")
        ("pauseSec", 4.0), ("firstRepSec", 15.0), ("maxInvalidInRow", 2.0),     // CONTRACT
    ]),
    ("plank", &[
        ("startTorsoMax", 25.0),     // CONTRACT: torso a ~25° o menos de la horizontal
        ("elbowMin", 70.0), ("elbowMax", 110.0), // CONTRACT: codos doblados ~70-110°
        ("armTiltMax", 20.0),        // ingeniería: brazo a 20° o menos de la vertical (codo bajo el hombro)
        ("kneeMin", 150.0),          // ingeniería: rodillas rectas
        ("lineOk", 160.0),           // CONTRACT: línea hombro-cadera-tobillo >= ~160
        ("lineHys", 3.0),            // ingeniería: histéresis para el ruido cerca de 160
        ("holdSec", 1.0),            // CONTRACT: sostener 1 s parte el reloj (contado desde el inicio de ese segundo)
        ("cueAfterSec", 1.0),        // CONTRACT: línea < 160 por > 1 s -> aviso de corrección
        ("cueWindowSec", 5.0),       // CONTRACT: un aviso falla si la postura no se corrige en 5 s
        ("restoreSec", 0.5),         // CONTRACT: corregida = línea >= 160 durante 0,5 s
        ("maxFailedCues", 2.0),      // CONTRACT: avisos fallidos seguidos que terminan la prueba
        ("lostLine", 130.0),         // CONTRACT: línea < ~130 = rodillas/caderas en el suelo
        ("lostLineSec", 0.3),        // ingeniería: filtro de rebote para la regla de la línea
        ("lostTorso", 40.0),         // ingeniería: inclinación del torso sobre esto ...
        ("lostTorsoSec", 1.0),       // CONTRACT: ... por > 1 s = ya no está horizontal
        ("lostArmTilt", 45.0),       // ingeniería (25-nov, video de David): acostado, el brazo pasa a 60-85°:
        ("lostArmSec", 1.0),         // sobre 45° durante 1 s = perdió la posición
        ("startTimeoutSec", 30.0),   // ingeniería: sin sostener la posición en este tiempo -> 'position_lost'
    ]),
    // Plancha lateral (McGill, Childs y Liebenson, 1999; protocolo publicado por ACE, 2020). La cámara la ve DE FRENTE
    // (la persona mira a la cámara, de lado en el suelo). ⚖️ Umbrales de ingeniería provisorios: los revisa José.
    ("sideplank", &[
        ("startTorsoMax", 25.0),     // ingeniería: cuerpo cerca de la horizontal
        ("elbowMin", 60.0), ("elbowMax", 120.0), // protocolo: antebrazo de apoyo en el suelo, codo bajo el hombro
        ("armTiltMax", 25.0),        // protocolo: codo directamente bajo el hombro
        ("kneeMin", 150.0),          // protocolo: piernas extendidas
        ("lineOk", 160.0),           // protocolo: cabeza, tronco, caderas y piernas en línea (mismo corte que la plancha)
        ("lineHys", 3.0),
        ("holdSec", 1.0), ("cueAfterSec", 1.0), ("cueWindowSec", 5.0), ("restoreSec", 0.5),
        ("maxFailedCues", 1.0),      // protocolo: termina cuando la cadera cae; se da UNA oportunidad de corregir
        ("lostLine", 140.0), ("lostLineSec", 0.5), // protocolo: la cadera cae claramente
        ("lostTorso", 40.0), ("lostTorsoSec", 1.0),
        ("lostArmTilt", 45.0), ("lostArmSec", 1.0),
        ("startTimeoutSec", 30.0),
    ]),
    // Puente a una pierna (Worst y Henderson, 2026), visto de lado. La línea es hombro-cadera-rodilla y se mide
    // RELATIVA a la posición inicial: el protocolo termina cuando la cadera se desvía > 10° de donde partió.
    ("bridge", &[
        ("startHip", 160.0),         // ingeniería: hombro, cadera y rodilla casi en línea para partir
        ("startTorsoMax", 50.0),     // ingeniería: hombros en el suelo, tronco inclinado, no sentado
        ("liftMin", 0.5),            // ingeniería: el pie levantado está a >= 0,5 muslos sobre el otro
        ("liftLost", 0.25), ("liftLostSec", 1.0), // ingeniería: bajó el pie -> terminó
        ("cueDrop", 6.0),            // ingeniería: aviso cuando la cadera baja 6° (antes del corte de 10°)
        ("lineHys", 2.0),
        ("holdSec", 1.0), ("cueAfterSec", 1.0), ("cueWindowSec", 5.0), ("restoreSec", 0.5),
        ("maxFailedCues", 1.0),      // protocolo: se permite una corrección verbal
        ("lostDrop", 10.0), ("lostLineSec", 0.5), // protocolo: > 10° de la posición inicial
        ("lostTorso", 70.0), ("lostTorsoSec", 1.0),
        ("lostArmTilt", 999.0), ("lostArmSec", 1.0), // no aplica: los brazos descansan en el suelo
        ("startTimeoutSec", 30.0),
    ]),
    // Colgarse en barra (dead hang), visto de lado. No hay protocolo ni baremo publicado revisado por pares: ⚖️ todas
    // las reglas son de ingeniería y provisorias (las revisa José). Largos en troncos, como en dominadas.
    ("hang", &[
        ("hangMin", 0.5),            // como en dominadas: manos >= 0,5 troncos sobre los hombros = colgado
        ("startElbow", 150.0),       // como en dominadas: brazos estirados para partir
        ("lineOk", 140.0),           // ingeniería: codo bajo 140° = está tirando, no colgando -> aviso
        ("lineHys", 5.0),
        ("holdSec", 1.0), ("cueAfterSec", 1.0), ("cueWindowSec", 5.0), ("restoreSec", 0.5),
        ("maxFailedCues", 2.0),      // como en la plancha
        ("lostLine", 90.0), ("lostLineSec", 1.0), // ingeniería: codo a 90° o menos = se subió (ya es otro ejercicio)
        ("offHand", 0.25), ("offHandSec", 0.5),   // ingeniería: las manos bajan a la altura de los hombros = soltó
        ("lostTorso", 999.0), ("lostTorsoSec", 1.0), ("lostArmTilt", 999.0), ("lostArmSec", 1.0), // no aplican
        ("startTimeoutSec", 30.0),
    ]),
    // Puente de glúteo con las dos piernas: como el puente a una pierna (Worst y Henderson, 2026), sin levantar el pie.
    // ⚖️ El estudio es del puente a una pierna; usar su corte de 10° aquí es una decisión de ingeniería (para José).
    ("glutebridge", &[
        ("startHip", 160.0), ("startTorsoMax", 50.0),
        ("cueDrop", 6.0), ("lineHys", 2.0),
        ("holdSec", 1.0), ("cueAfterSec", 1.0), ("cueWindowSec", 5.0), ("restoreSec", 0.5),
        ("maxFailedCues", 1.0),
        ("lostDrop", 10.0), ("lostLineSec", 0.5),
        ("lostTorso", 70.0), ("lostTorsoSec", 1.0),
        ("lostArmTilt", 999.0), ("lostArmSec", 1.0),
        ("startTimeoutSec", 30.0),
    ]),
    // Fondos en banco: manos en un banco detrás, pies en el suelo. Mismas reglas que los fondos en paralelas (codo a 90°,
    // brazos estirados arriba). ⚖️ Sin protocolo publicado propio: reglas de ingeniería provisorias (para José).
    ("benchdip", &[
        ("topElbow", 150.0), ("descentElbow", 140.0), ("attemptElbow", 120.0),
        ("bottomElbow", 95.0),       // como en fondos: codo a 90° o menos, +5° de tolerancia
        ("startElbowMin", 145.0),
        ("startTorsoMin", 55.0),     // como en fondos: torso a 35° o menos de la vertical
        ("supportMin", 0.6),         // ingeniería: manos >= 0,6 troncos bajo los hombros
        ("partialRise", 30.0), ("partialDrop", 12.0), ("partialHoldSec", 0.25),
        ("pauseSec", 4.0), ("firstRepSec", 15.0), ("maxRepSec", 8.0), ("maxInvalidInRow", 2.0),
    ]),
    // Pruebas con barra. Las unidades de largo son troncos (hombro-cadera).
    ("pullup", &[
        ("topElbow", 150.0),         // protocolo (Thomas 2020 / USMC): brazos extendidos colgado (la v1 usaba 155)
        ("descentElbow", 140.0),     // ingeniería: histéresis
        ("attemptElbow", 130.0),     // ingeniería: un tirón que nunca baja de esto (~10 cm) es un encogimiento
        ("chinExtend", 1.0),         // ingeniería: mentón = boca + 1,0 x (boca - nariz)
        ("noseChin", 0.2),           // ingeniería: sin boca visible -> mentón = nariz + 0,2 troncos
        ("chinTol", 0.04),           // ingeniería: el mentón puede quedar 0,04 troncos (~2 cm) bajo la barra
        ("hangMin", 0.5),            // inicio: manos >= 0,5 troncos sobre los hombros = colgado
        ("stillSec", 1.0),           // protocolo "colgado quieto": check() mira el último segundo ...
        ("stillSwing", 0.2),         // ... y pide menos de 0,2 troncos de recorrido de la cadera respecto de las manos
        ("kipHipRange", 35.0),       // protocolo (sin impulso): rango del ángulo de cadera sobre esto = subir rodillas
        ("kipKneeRange", 45.0),      // protocolo: rango del ángulo de rodilla sobre esto = patada
        ("kipSwing", 0.4),           // protocolo (sin balanceo): recorrido horizontal de la cadera sobre 0,4 troncos
        ("offBar", 0.3),             // perdida (soltó): manos a más de 0,3 troncos de la línea de la barra fijada
        ("handsLow", 0.3),           // perdida (no cuelga): manos más de 0,3 troncos bajo los hombros
        ("lostSec", 0.5),            // ingeniería: filtro de rebote de las reglas de posición perdida
        ("barFollowSec", 1.0),       // ingeniería: en reposo la línea de la barra sigue el desvío lento de las manos
        ("partialRise", 30.0), ("partialDrop", 12.0), ("partialHoldSec", 0.25), // incompleta ("Extiende los brazos abajo")
        ("pauseSec", 4.0), ("firstRepSec", 15.0), ("maxRepSec", 8.0), ("maxInvalidInRow", 2.0), // CONTRACT
    ]),
    ("dip", &[
        ("topElbow", 150.0),         // protocolo (Thomas 2020): codos extendidos arriba; 150 como flexiones (José debe confirmarlo)
        ("descentElbow", 140.0),     // ingeniería: histéresis
        ("attemptElbow", 120.0),     // ingeniería: un fondo que nunca baja de esto no se juzga
        ("bottomElbow", 95.0),       // protocolo: codo a 90° o menos, +5° de tolerancia
        ("shoulderElbowTol", 0.05),  // protocolo alternativo: hombro hasta la altura del codo, dentro de 0,05 troncos
        ("startTorsoMin", 55.0),     // inicio: torso a 35° o menos de la vertical
        ("supportMin", 0.8),         // inicio: manos >= 0,8 troncos bajo los hombros = brazos estirados en las barras
        ("kickKneeRange", 40.0),     // protocolo (sin ayuda de piernas): rango de rodilla sobre esto = patada
        ("offBar", 0.3), ("lostSec", 0.5), ("barFollowSec", 1.0), // como en dominadas
        ("partialRise", 30.0), ("partialDrop", 12.0), ("partialHoldSec", 0.25), // incompleta ("Extiende los brazos arriba")
        ("pauseSec", 4.0), ("firstRepSec", 15.0), ("maxRepSec", 8.0), ("maxInvalidInRow", 2.0), // CONTRACT
    ]),
];

/// Textos de los avisos (no entran en la huella: arreglar una falta de ortografía no cambia lo que se cuenta).
pub static MENSAJES: &[(&str, &str)] = &[
    ("good", "¡Bien!"), ("lower", "Baja más"), ("extend", "Extiende los brazos"), ("hipLow", "Cadera caída"),
    ("hipHigh", "Cadera alta"), ("depth", "Baja hasta muslos paralelos"), ("standUp", "Sube completo"),
    ("raiseHip", "Sube la cadera"), ("lowerHip", "Baja la cadera"), ("notVisible", "No te veo completo"),
    ("sideOn", "Ponte de lado a la cámara"), ("hold", "Mantén la posición"), ("pushupPos", "Ponte en posición de flexiones"),
    ("standTall", "Ponte de pie, erguido"), ("kneesStraight", "Estira las rodillas"),
    ("plankPos", "Apóyate en antebrazos y puntas de los pies"), ("plankArms", "Apoya los antebrazos bajo los hombros"),
    ("ready", "¡Bien! Mantén la posición"), ("go", "¡Comienza!"),
    ("pullupPos", "Cuélgate de la barra con los brazos extendidos"), ("chinOver", "Pasa el mentón sobre la barra"),
    ("extendDown", "Extiende los brazos abajo"), ("noSwing", "Sin balanceo"),
    ("dipPos", "Apóyate en las paralelas con los brazos extendidos"), ("dipDepth", "Baja hasta 90° de codo"),
    ("extendUp", "Extiende los brazos arriba"), ("noKick", "Sin impulso de piernas"),
    ("faceCamera", "Ponte de frente a la cámara"), ("sidePlankPos", "Apóyate de lado en el antebrazo, piernas estiradas"),
    ("bridgePos", "Acuéstate de espaldas con los hombros en el suelo"), ("liftLeg", "Levanta una pierna estirada"),
    ("hangPos", "Cuélgate de la barra con los brazos estirados"),
    ("wallPos", "Apoya las manos en la pared con el cuerpo inclinado"),
    ("benchDipPos", "Apoya las manos en el banco detrás de ti, brazos estirados"), ("inclinePos", "Apoya las manos en un banco o una mesa"), ("hangStraight", "Estira los brazos, solo cuélgate"),
    ("rowPos", "Acuéstate bajo la barra, talones en el suelo y brazos estirados"), ("rowHigh", "Sube el pecho hasta la barra"),
];
static FIN: &[(&str, &str)] = &[
    ("manual", "Prueba terminada"), ("technique", "Fin: técnica no válida"), ("pause", "Fin: pausa muy larga"),
    ("position_lost", "Fin: perdiste la posición"), ("not_visible", "Fin: no te veo"),
];

fn c(prueba: &str, k: &str) -> f64 {
    CONFIG.iter().find(|(n, _)| *n == prueba).and_then(|(_, v)| v.iter().find(|(kk, _)| *kk == k)).map_or(f64::NAN, |x| x.1)
}
fn cm(k: &str) -> f64 {
    c("common", k)
}
/// Índice de un texto en MENSAJES (lo que devuelve check() en binario).
fn indice(k: &str) -> usize {
    MENSAJES.iter().position(|(n, _)| *n == k).unwrap_or(0)
}
fn texto(k: &str) -> &'static str {
    MENSAJES[indice(k)].1
}

pub fn config() -> Value {
    let mut o = Map::new();
    for (prueba, claves) in CONFIG {
        o.insert(prueba.to_string(), Value::Object(claves.iter().map(|(k, v)| (k.to_string(), valor_numero(*v))).collect()));
    }
    let mut msg: Map<String, Value> = MENSAJES.iter().map(|(k, v)| (k.to_string(), json!(v))).collect();
    msg.insert("end".into(), Value::Object(FIN.iter().map(|(k, v)| (k.to_string(), json!(v))).collect()));
    msg.insert("endByTest".into(), json!({
        "pullup": { "position_lost": "Fin: soltaste la barra" },
        "dip": { "position_lost": "Fin: bajaste de las paralelas" },
    }));
    o.insert("msg".into(), Value::Object(msg));
    Value::Object(o)
}

/* ------------------------------------------------------------------ utilidades */

const DEG: f64 = 180.0 / std::f64::consts::PI;

fn fin(v: f64) -> bool {
    v.is_finite()
}
/// Math.max / Math.min de JS: NaN gana.
fn jmax(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else { a.max(b) }
}
fn jmin(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else { a.min(b) }
}
/// Redondeo a una décima; NaN (null en JS) si no es finito.
fn r1(v: f64) -> f64 {
    if fin(v) { redondear(v * 10.0) / 10.0 } else { f64::NAN }
}
fn num_o_nulo(v: f64) -> Value {
    if fin(v) { valor_numero(v) } else { Value::Null }
}

#[derive(Clone, Copy, Default)]
struct P {
    pres: bool,
    x: f64,
    y: f64,
    z: f64,
    v: f64,
}

/// Ángulo interior en b (grados); usa z solo si los tres puntos la tienen. NaN si un segmento es degenerado.
fn angulo(a: &P, b: &P, cc: &P) -> f64 {
    let tres = fin(a.z) && fin(b.z) && fin(cc.z);
    let u = [a.x - b.x, a.y - b.y, if tres { a.z - b.z } else { 0.0 }];
    let w = [cc.x - b.x, cc.y - b.y, if tres { cc.z - b.z } else { 0.0 }];
    let n = hypot(&u) * hypot(&w);
    if !(n > 1e-9) {
        return f64::NAN;
    }
    jmax(-1.0, jmin(1.0, (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / n)).acos() * DEG
}

/// Señales de cada cuadro (NaN = null en JS).
const ELBOW: usize = 0;
const KNEE: usize = 1;
const HIP: usize = 2;
const LINE: usize = 3;
const TORSO: usize = 4;
const TILT: usize = 5;
const DEV: usize = 6;
const HIPKNEE: usize = 7;
const HIPH: usize = 8;
const SIDEVIEW: usize = 9;
const HANDY: usize = 10;
const CHINY: usize = 11;
const TL: usize = 12;
const HANDSH: usize = 13;
const HIPBAR: usize = 14;
const SHEL: usize = 15;
const LIFT: usize = 16;
const NSIG: usize = 17;
type Sig = [f64; NSIG];

/// Mediana en ventana de tiempo por señal; resiste t irregulares y saltos.
#[derive(Default)]
struct Suavizador {
    b: Vec<VecDeque<(f64, f64)>>,
}

impl Suavizador {
    fn nuevo() -> Self {
        Suavizador { b: (0..NSIG).map(|_| VecDeque::new()).collect() }
    }
    fn push(&mut self, k: usize, t: f64, v: f64) {
        let (seg, max) = (cm("smoothSec"), cm("smoothMax"));
        let b = &mut self.b[k];
        if fin(v) {
            b.push_back((t, v));
        }
        while let Some(&(t0, _)) = b.front() {
            if t - t0 > seg || b.len() as f64 > max {
                b.pop_front();
            } else {
                break;
            }
        }
    }
    fn get(&self, k: usize) -> f64 {
        let b = &self.b[k];
        if b.is_empty() {
            return f64::NAN;
        }
        let mut s: Vec<f64> = b.iter().map(|x| x.1).collect();
        s.sort_by(|p, q| p.partial_cmp(q).unwrap_or(std::cmp::Ordering::Equal));
        let m = s.len() >> 1;
        if s.len() & 1 == 1 { s[m] } else { (s[m - 1] + s[m]) / 2.0 }
    }
    fn reset(&mut self) {
        for b in &mut self.b {
            b.clear();
        }
    }
}

/* ------------------------------------------------------------------ medición */

// Puntos del búfer: 9 partes por lado (l_ y r_) y la cara.
const SHOULDER: usize = 0;
const ELBOWJ: usize = 1;
const WRIST: usize = 2;
const HIPJ: usize = 3;
const KNEEJ: usize = 4;
const ANKLE: usize = 5;
const HEEL: usize = 6;
const INDEX: usize = 7;
const PINKY: usize = 8;
const NOSE: usize = 18;
const MOUTH_L: usize = 19;
const MOUTH_R: usize = 20;
pub const NPUNTOS: usize = 21;
const PARTES: [usize; 6] = [SHOULDER, ELBOWJ, WRIST, HIPJ, KNEEJ, ANKLE];

#[derive(Clone, Copy, PartialEq, Default)]
enum Prueba {
    Pushup,
    Squat,
    #[default]
    Plank,
    Pullup,
    Dip,
    SidePlank,
    Bridge,
    Hang,
    WallPush,
    InclinePush,
    GluteBridge,
    BenchDip,
    Row,
}

impl Prueba {
    fn nombre(self) -> &'static str {
        match self {
            Prueba::Pushup => "pushup",
            Prueba::Squat => "squat",
            Prueba::Plank => "plank",
            Prueba::Pullup => "pullup",
            Prueba::Dip => "dip",
            Prueba::SidePlank => "sideplank",
            Prueba::Bridge => "bridge",
            Prueba::Hang => "hang",
            Prueba::WallPush => "wallpush",
            Prueba::InclinePush => "inclinepush",
            Prueba::GluteBridge => "glutebridge",
            Prueba::BenchDip => "benchdip",
            Prueba::Row => "row",
        }
    }
    fn barra(self) -> bool {
        matches!(self, Prueba::Pullup | Prueba::Dip | Prueba::Hang)
    }
    /// Flexiones de brazos y sus variantes más fáciles (mismas reglas, otro ángulo del cuerpo).
    fn flexion(self) -> bool {
        matches!(self, Prueba::Pushup | Prueba::WallPush | Prueba::InclinePush | Prueba::Row)
    }
    /// Pruebas de tiempo sostenido (máquina Plancha).
    fn sostenida(self) -> bool {
        matches!(self, Prueba::Plank | Prueba::SidePlank | Prueba::Bridge | Prueba::Hang | Prueba::GluteBridge)
    }
    /// Cuántas señales se suavizan.
    fn nsig(self) -> usize {
        if self.barra() || matches!(self, Prueba::Bridge | Prueba::BenchDip | Prueba::Row) { NSIG } else { 10 }
    }
}

struct Joints {
    j2: [P; NPUNTOS],
    j3: Option<[P; NPUNTOS]>,
}

fn puntaje_lado(j2: &[P], lado: usize) -> f64 {
    let mut s = 0.0;
    for n in PARTES {
        let q = &j2[lado * 9 + n];
        s += if q.pres { q.v } else { 0.0 };
    }
    s / PARTES.len() as f64
}

/// Lado con mayor visibilidad media; cambia solo si el otro gana por más de sideMargin.
fn elegir_lado(j2: &[P], prev: Option<usize>) -> usize {
    let (ml, mr) = (puntaje_lado(j2, 0), puntaje_lado(j2, 1));
    match prev {
        None => if ml >= mr { 0 } else { 1 },
        Some(p) => {
            let cand = if ml > mr { 0 } else { 1 };
            if cand != p && (ml - mr).abs() > cm("sideMargin") { cand } else { p }
        }
    }
}

fn claves(prueba: Prueba, rodillas: bool) -> &'static [usize] {
    match prueba {
        Prueba::Pushup if rodillas => &[SHOULDER, ELBOWJ, WRIST, HIPJ, KNEEJ],
        Prueba::Pushup | Prueba::WallPush | Prueba::InclinePush | Prueba::Row => &[SHOULDER, ELBOWJ, WRIST, HIPJ, ANKLE],
        Prueba::Squat => &[SHOULDER, HIPJ, KNEEJ, ANKLE],
        Prueba::Plank => &[SHOULDER, ELBOWJ, HIPJ, KNEEJ, ANKLE],
        Prueba::Pullup => &[SHOULDER, ELBOWJ, WRIST, HIPJ, KNEEJ, NOSE],
        Prueba::Dip => &[SHOULDER, ELBOWJ, WRIST, HIPJ, KNEEJ],
        Prueba::SidePlank => &[SHOULDER, ELBOWJ, HIPJ, KNEEJ, ANKLE],
        Prueba::Bridge => &[SHOULDER, HIPJ, KNEEJ, ANKLE],
        Prueba::Hang => &[SHOULDER, ELBOWJ, WRIST, HIPJ],
        Prueba::GluteBridge => &[SHOULDER, HIPJ, KNEEJ, ANKLE],
        Prueba::BenchDip => &[SHOULDER, ELBOWJ, WRIST, HIPJ],
    }
}

/// Señales crudas del lado elegido (ver la explicación de cada una en exercises.mjs).
fn medir(jn: &Joints, lado: usize, prueba: Prueba, rodillas: bool) -> (bool, Sig) {
    let j2 = &jn.j2;
    // Plancha lateral, vista de frente: se mide el lado de ABAJO (el brazo de apoyo), que es el hombro más bajo en la imagen.
    let lado = if prueba == Prueba::SidePlank && j2[SHOULDER].pres && j2[9 + SHOULDER].pres {
        if j2[SHOULDER].y >= j2[9 + SHOULDER].y { 0 } else { 1 }
    } else {
        lado
    };
    let idx = |n: usize| if n >= NOSE { n } else { lado * 9 + n };
    let g = |n: usize| -> Option<&P> { let q = &j2[idx(n)]; q.pres.then_some(q) };
    let vs: Vec<f64> = claves(prueba, rodillas).iter().map(|&n| g(n).map_or(0.0, |q| q.v)).collect();
    let media = vs.iter().sum::<f64>() / vs.len() as f64;
    let bueno = media >= cm("visMean") && vs.iter().all(|&v| v >= cm("visMinJoint"));
    let usa3 = |ns: [usize; 3]| -> Option<[&P; 3]> {
        let j3 = jn.j3.as_ref()?;
        let q = ns.map(|n| &j3[idx(n)]);
        q.iter().all(|p| p.pres && p.v >= cm("visMean")).then_some(q)
    };
    let ang = |a: usize, b: usize, cc: usize| -> f64 {
        if let Some([p, q, r]) = usa3([a, b, cc]) {
            return angulo(p, q, r);
        }
        match (g(a), g(b), g(cc)) {
            (Some(p), Some(q), Some(r)) => angulo(p, q, r),
            _ => f64::NAN,
        }
    };
    let pie = if rodillas { KNEEJ } else { ANKLE };
    let (s, h, k, e, l) = (g(SHOULDER), g(HIPJ), g(KNEEJ), g(ELBOWJ), g(pie));
    let mut sig: Sig = [f64::NAN; NSIG];
    sig[ELBOW] = ang(SHOULDER, ELBOWJ, WRIST);
    sig[KNEE] = ang(HIPJ, KNEEJ, ANKLE);
    sig[HIP] = ang(SHOULDER, HIPJ, KNEEJ);
    sig[LINE] = ang(SHOULDER, HIPJ, pie);
    if let (Some(s), Some(h)) = (s, h) {
        sig[TORSO] = (s.y - h.y).abs().atan2((s.x - h.x).abs()) * DEG;
    }
    if let (Some(s), Some(e)) = (s, e) {
        sig[TILT] = (e.x - s.x).abs().atan2((e.y - s.y).abs()) * DEG;
    }
    if let (Some(s), Some(h), Some(l)) = (s, h, l) {
        if (l.x - s.x).abs() > 1e-6 {
            let (dx, dy) = (l.x - s.x, l.y - s.y);
            let len = hypot(&[dx, dy]);
            let signo = if dx > 0.0 { 1.0 } else { -1.0 };
            sig[DEV] = (-((h.x - s.x) * dy - (h.y - s.y) * dx) / len * signo) / len;
        }
    }
    if let (Some(h), Some(k)) = (h, k) {
        let muslo = hypot(&[h.x - k.x, h.y - k.y]);
        if muslo > 1e-6 {
            sig[HIPKNEE] = (h.y - k.y) / muslo;
        }
        // lift: cuánto más arriba está un tobillo que el otro, en muslos (puente a una pierna).
        let (al, ar) = (&j2[ANKLE], &j2[9 + ANKLE]);
        if al.pres && ar.pres && al.v >= cm("visMinJoint") && ar.v >= cm("visMinJoint") && muslo > 1e-6 {
            sig[LIFT] = (al.y - ar.y).abs() / muslo;
        }
        // hipH: altura de la cadera sobre el suelo (tobillo/talón visible más bajo), en muslos.
        let mut suelo = f64::NEG_INFINITY;
        for n in [ANKLE, 9 + ANKLE, HEEL, 9 + HEEL] {
            let q = &j2[n];
            suelo = jmax(suelo, if q.pres && q.v >= cm("visMinJoint") { q.y } else { f64::NEG_INFINITY });
        }
        if fin(suelo) && muslo > 1e-6 {
            sig[HIPH] = (suelo - h.y) / muslo;
        }
    }
    let (ls, rs) = (&j2[SHOULDER], &j2[9 + SHOULDER]);
    if let (true, true, Some(s), Some(h)) = (ls.pres, rs.pres, s, h) {
        let tronco = hypot(&[s.x - h.x, s.y - h.y]);
        if tronco > 1e-6 {
            sig[SIDEVIEW] = hypot(&[ls.x - rs.x, ls.y - rs.y]) / tronco;
        }
    }
    if prueba.barra() || matches!(prueba, Prueba::BenchDip | Prueba::Row) {
        senales_barra(j2, s, h, e, prueba, &mut sig);
    }
    (bueno, sig)
}

/// Señales de las pruebas con barra (solo j2). La barra no se detecta: su línea es el apoyo de las manos
/// promediado entre ambas manos (ver exercises.mjs).
fn senales_barra(j2: &[P], s: Option<&P>, h: Option<&P>, e: Option<&P>, prueba: Prueba, sig: &mut Sig) {
    let ok = |q: &P| q.pres && q.v >= cm("visMinJoint") && fin(q.x) && fin(q.y);
    let media = |qs: &[(f64, f64)]| -> Option<(f64, f64)> {
        if qs.is_empty() {
            return None;
        }
        let n = qs.len() as f64;
        Some((qs.iter().fold(0.0, |a, q| a + q.0) / n, qs.iter().fold(0.0, |a, q| a + q.1) / n))
    };
    let mano_de = |lado: usize| -> Option<(f64, f64)> {
        let dedos: Vec<(f64, f64)> = [INDEX, PINKY].iter().map(|&n| &j2[lado * 9 + n]).filter(|q| ok(q)).map(|q| (q.x, q.y)).collect();
        media(&dedos).or_else(|| {
            let w = &j2[lado * 9 + WRIST];
            ok(w).then_some((w.x, w.y))
        })
    };
    let manos: Vec<(f64, f64)> = [mano_de(0), mano_de(1)].into_iter().flatten().collect();
    let mano = media(&manos);
    let tl = match (s, h) {
        (Some(s), Some(h)) if hypot(&[s.x - h.x, s.y - h.y]) > 1e-6 => Some(hypot(&[s.x - h.x, s.y - h.y])),
        _ => None,
    };
    let nariz = ok(&j2[NOSE]).then_some(&j2[NOSE]);
    let bocas: Vec<(f64, f64)> = [MOUTH_L, MOUTH_R].iter().map(|&n| &j2[n]).filter(|q| ok(q)).map(|q| (q.x, q.y)).collect();
    let boca = media(&bocas);
    if prueba == Prueba::Pullup {
        if let (Some(n), Some(b)) = (nariz, boca) {
            sig[CHINY] = b.1 + c("pullup", "chinExtend") * (b.1 - n.y);
        } else if let (Some(n), Some(tl)) = (nariz, tl) {
            sig[CHINY] = n.y + c("pullup", "noseChin") * tl;
        }
    }
    sig[HANDY] = mano.map_or(f64::NAN, |m| m.1);
    sig[TL] = tl.unwrap_or(f64::NAN);
    if let (Some(m), Some(tl)) = (mano, tl) {
        if let Some(s) = s {
            sig[HANDSH] = (s.y - m.1) / tl;
        }
        if let Some(h) = h {
            sig[HIPBAR] = (h.x - m.0) / tl;
        }
    }
    if let (Some(s), Some(e), Some(tl)) = (s, e, tl) {
        sig[SHEL] = (s.y - e.y) / tl;
    }
}

/* ------------------------------------------------------------------ posición inicial */

fn msg_cadera(sm: &Sig) -> &'static str {
    if fin(sm[DEV]) && sm[DEV] > 0.0 { "raiseHip" } else { "lowerHip" }
}
fn necesita(sm: &Sig, ks: &[usize]) -> bool {
    ks.iter().all(|&k| fin(sm[k]))
}
fn de_frente(sm: &Sig) -> bool {
    fin(sm[SIDEVIEW]) && sm[SIDEVIEW] > cm("sideViewMax")
}

/// Primer problema de la posición inicial (clave de MENSAJES), o None.
fn problema(prueba: Prueba, sm: &Sig, rodillas: bool, vaiven: f64) -> Option<&'static str> {
    match prueba {
        Prueba::Pushup => {
            if !necesita(sm, &[TORSO, ELBOW, LINE]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] > c("pushup", "startTorsoMax") { return Some("pushupPos"); }
            if sm[ELBOW] < c("pushup", "startElbowMin") { return Some("extend"); }
            let min = if rodillas { c("pushup", "minLineKnees") } else { c("pushup", "minLine") };
            (sm[LINE] < min).then(|| msg_cadera(sm))
        }
        Prueba::WallPush | Prueba::InclinePush => {
            let n = prueba.nombre();
            if !necesita(sm, &[TORSO, ELBOW, LINE]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] < c(n, "startTorsoMin") || sm[TORSO] > c(n, "startTorsoMax") {
                return Some(if prueba == Prueba::WallPush { "wallPos" } else { "inclinePos" });
            }
            if sm[ELBOW] < c(n, "startElbowMin") { return Some("extend"); }
            (sm[LINE] < c(n, "minLine")).then(|| msg_cadera(sm))
        }
        Prueba::Row => {
            let k = |n: &str| c("row", n);
            if !necesita(sm, &[TORSO, ELBOW, LINE, HANDSH]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] < k("startTorsoMin") || sm[TORSO] > k("startTorsoMax") || sm[HANDSH] < k("handAboveMin") { return Some("rowPos"); }
            if sm[ELBOW] < k("startElbowMin") { return Some("extend"); }
            (sm[LINE] < k("minLine")).then(|| msg_cadera(sm))
        }
        Prueba::Squat => {
            if !necesita(sm, &[TORSO, KNEE]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] < c("squat", "standTorso") { return Some("standTall"); }
            (sm[KNEE] < c("squat", "standKnee")).then_some("kneesStraight")
        }
        Prueba::Plank => {
            if !necesita(sm, &[TORSO, ELBOW, TILT, KNEE, LINE]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] > c("plank", "startTorsoMax") { return Some("plankPos"); }
            if sm[TILT] > c("plank", "armTiltMax") || sm[ELBOW] < c("plank", "elbowMin") || sm[ELBOW] > c("plank", "elbowMax") {
                return Some("plankArms");
            }
            if sm[KNEE] < c("plank", "kneeMin") { return Some("kneesStraight"); }
            (sm[LINE] < c("plank", "lineOk")).then(|| msg_cadera(sm))
        }
        Prueba::SidePlank => {
            let k = |n: &str| c("sideplank", n);
            if !necesita(sm, &[TORSO, ELBOW, TILT, KNEE, LINE, SIDEVIEW]) { return Some("notVisible"); }
            if !de_frente(sm) { return Some("faceCamera"); }
            if sm[TORSO] > k("startTorsoMax") { return Some("sidePlankPos"); }
            if sm[TILT] > k("armTiltMax") || sm[ELBOW] < k("elbowMin") || sm[ELBOW] > k("elbowMax") {
                return Some("plankArms");
            }
            if sm[KNEE] < k("kneeMin") { return Some("kneesStraight"); }
            (sm[LINE] < k("lineOk")).then(|| msg_cadera(sm))
        }
        Prueba::Bridge => {
            let k = |n: &str| c("bridge", n);
            if !necesita(sm, &[HIP, TORSO]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] > k("startTorsoMax") { return Some("bridgePos"); }
            if !fin(sm[LIFT]) || sm[LIFT] < k("liftMin") { return Some("liftLeg"); }
            (sm[HIP] < k("startHip")).then_some("raiseHip")
        }
        Prueba::GluteBridge => {
            let k = |n: &str| c("glutebridge", n);
            if !necesita(sm, &[HIP, TORSO]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] > k("startTorsoMax") { return Some("bridgePos"); }
            (sm[HIP] < k("startHip")).then_some("raiseHip")
        }
        Prueba::BenchDip => {
            let k = |n: &str| c("benchdip", n);
            if !necesita(sm, &[ELBOW, TORSO, HANDSH]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] < k("startTorsoMin") || sm[HANDSH] > -k("supportMin") { return Some("benchDipPos"); }
            (sm[ELBOW] < k("startElbowMin")).then_some("extend")
        }
        Prueba::Hang => {
            if !necesita(sm, &[ELBOW, HANDSH]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[HANDSH] < c("hang", "hangMin") { return Some("hangPos"); }
            if sm[ELBOW] < c("hang", "startElbow") { return Some("hangStraight"); }
            (fin(vaiven) && vaiven > c("pullup", "stillSwing")).then_some("noSwing")
        }
        Prueba::Pullup => {
            if !necesita(sm, &[ELBOW, HANDSH]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[HANDSH] < c("pullup", "hangMin") { return Some("pullupPos"); }
            if sm[ELBOW] < c("pullup", "topElbow") { return Some("extend"); }
            (fin(vaiven) && vaiven > c("pullup", "stillSwing")).then_some("noSwing")
        }
        Prueba::Dip => {
            if !necesita(sm, &[ELBOW, HANDSH, TORSO]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            let apoyo = c("dip", "supportMin");
            if sm[TORSO] < c("dip", "startTorsoMin") || sm[HANDSH] > -apoyo * 0.5 { return Some("dipPos"); }
            if sm[ELBOW] < c("dip", "topElbow") || sm[HANDSH] > -apoyo { return Some("extend"); }
            None
        }
    }
}

/* ------------------------------------------------------------------ núcleo común */

#[derive(Clone, Copy, PartialEq)]
enum Fase {
    Waiting,
    Active,
    Ended,
}

struct Nucleo {
    prueba: Prueba,
    rodillas: bool,
    started: bool,
    fase: Fase,
    value: f64,
    invalid: f64,
    log: Vec<(f64, bool, Option<&'static str>)>,
    eventos: Vec<(&'static str, f64, &'static str)>,
    timed: Option<(&'static str, &'static str, f64)>,
    sticky: Option<(&'static str, &'static str)>,
    visible: bool,
    end_reason: Value,
    last_t: Option<f64>,
    frozen: f64,
    start_eff: f64,
    eff: f64,
    bad_start: Option<f64>,
    lado: Option<usize>,
    cur: Sig,
    sm: Suavizador,
}

impl Nucleo {
    fn nuevo(prueba: Prueba, rodillas: bool) -> Self {
        Nucleo { prueba, rodillas, started: false, fase: Fase::Waiting, value: 0.0, invalid: 0.0, log: vec![], eventos: vec![],
            timed: None, sticky: None, visible: true, end_reason: Value::Null, last_t: None, frozen: 0.0, start_eff: 0.0, eff: 0.0,
            bad_start: None, lado: None, cur: [f64::NAN; NSIG], sm: Suavizador::nuevo() }
    }
    fn emit(&mut self, tipo: &'static str, t: f64, msg: &'static str) {
        self.eventos.push((tipo, t, msg));
    }
    fn aviso(&mut self, nivel: &'static str, msg: &'static str, seg: f64) {
        self.timed = Some((nivel, msg, self.eff + seg));
    }
    fn terminar(&mut self, razon: Value, t: f64) {
        if self.fase == Fase::Ended {
            return;
        }
        self.fase = Fase::Ended;
        let txt = razon.as_str().and_then(|r| FIN.iter().find(|(k, _)| *k == r)).map_or(FIN[0].1, |x| x.1);
        self.end_reason = razon;
        self.sticky = None;
        self.timed = None;
        self.emit("end", t, txt);
    }
    fn fin_por(&mut self, razon: &str, t: f64) {
        self.terminar(json!(razon), t);
    }

    fn estado(&mut self) -> Value {
        let vivo = self.fase != Fase::Ended;
        let timed = self.timed.filter(|x| x.2 > self.eff).map(|(n, m, _)| json!({ "level": n, "msg": m }));
        let cue = if !vivo {
            Value::Null
        } else if !self.visible {
            json!({ "level": "bad", "msg": texto("notVisible") })
        } else if let Some((n, m)) = self.sticky {
            json!({ "level": n, "msg": m })
        } else {
            timed.unwrap_or(Value::Null)
        };
        let eventos: Vec<Value> = self.eventos.drain(..).map(|(tipo, t, m)| json!({ "type": tipo, "t": num_o_nulo(t), "msg": m })).collect();
        let m = &self.cur;
        let hk = if fin(m[HIPKNEE]) { num_o_nulo(redondear(m[HIPKNEE] * 100.0) / 100.0) } else { Value::Null };
        json!({
            "test": self.prueba.nombre(),
            "phase": match self.fase { Fase::Waiting => "waiting", Fase::Active => "active", Fase::Ended => "ended" },
            "value": num_o_nulo(self.value), "invalid": num_o_nulo(self.invalid), "cue": cue, "events": eventos,
            "metrics": { "elbow": num_o_nulo(r1(m[ELBOW])), "knee": num_o_nulo(r1(m[KNEE])), "hip": num_o_nulo(r1(m[HIP])),
                "line": num_o_nulo(r1(m[LINE])), "torso": num_o_nulo(r1(m[TORSO])), "hipKnee": hk },
            "visible": self.visible,
            "log": self.log.iter().map(|(t, v, r)| json!({ "t": num_o_nulo(*t), "valid": v, "reason": r.map(texto) })).collect::<Vec<_>>(),
            "endReason": self.end_reason,
            // Segundos en que la app NO estuvo mirando: sin esto el resultado sale bajo sin decir por qué.
            "sinVer": num_o_nulo(r1(self.frozen)),
        })
    }
}

/* ------------------------------------------------------------------ máquina de repeticiones */

#[derive(Clone, Copy, PartialEq)]
enum Etapa {
    Ready,
    Top,
    Down,
}

struct Ciclo {
    min: f64,
    peak: f64,
    depth_ok: bool,
    line_since: Option<f64>,
    line_bad: bool,
    dev: f64,
    start_eff: f64,
    hip0: Option<f64>,
    hip_min: Option<f64>,
    rng: [Option<(f64, f64)>; NSIG],
}

struct Repeticiones {
    p: &'static str,
    prueba: Prueba,
    st: Etapa,
    cyc: Option<Ciclo>,
    last_eff: Option<f64>,
    streak: f64,
    drop_since: Option<f64>,
    top_hip_h: Option<f64>,
    started: bool,
    /// Línea de la barra (la mueve la máquina de barra; la usa la regla de profundidad de dominadas).
    bar: Option<f64>,
}

impl Repeticiones {
    fn nueva(prueba: Prueba) -> Self {
        Repeticiones { p: prueba.nombre(), prueba, st: Etapa::Ready, cyc: None, last_eff: None, streak: 0.0, drop_since: None,
            top_hip_h: None, started: false, bar: None }
    }
    fn k(&self, clave: &str) -> f64 {
        c(self.p, clave)
    }
    fn senal(&self) -> usize {
        if self.prueba == Prueba::Squat { KNEE } else { ELBOW }
    }
    fn arriba(&self, sm: &Sig) -> bool {
        match self.prueba {
            Prueba::Squat => fin(sm[KNEE]) && sm[KNEE] >= self.k("standKnee") && (!fin(sm[TORSO]) || sm[TORSO] >= self.k("standTorso")),
            _ => fin(sm[ELBOW]) && sm[ELBOW] >= self.k("topElbow"),
        }
    }
    fn hondo(&self, sm: &Sig) -> bool {
        match self.prueba {
            Prueba::Pushup | Prueba::WallPush | Prueba::InclinePush | Prueba::BenchDip | Prueba::Row => fin(sm[ELBOW]) && sm[ELBOW] <= self.k("bottomElbow"),
            Prueba::Squat => {
                if fin(sm[HIPKNEE]) { sm[HIPKNEE] >= -self.k("parallelTol") } else { fin(sm[KNEE]) && sm[KNEE] <= self.k("bottomKnee") }
            }
            Prueba::Pullup => match self.bar {
                Some(b) => fin(sm[CHINY]) && fin(sm[TL]) && fin(b) && (b - sm[CHINY]) / sm[TL] >= -self.k("chinTol"),
                None => false,
            },
            Prueba::Dip => (fin(sm[ELBOW]) && sm[ELBOW] <= self.k("bottomElbow")) || (fin(sm[SHEL]) && sm[SHEL] >= -self.k("shoulderElbowTol")),
            Prueba::Plank | Prueba::SidePlank | Prueba::Bridge | Prueba::Hang | Prueba::GluteBridge => false,
        }
    }
    fn rangos(&self) -> &'static [usize] {
        match self.prueba {
            Prueba::Pullup => &[HIP, KNEE, HIPBAR],
            Prueba::Dip => &[KNEE],
            _ => &[],
        }
    }
    fn clave_bajada(&self) -> &'static str {
        if self.prueba == Prueba::Squat { "descentKnee" } else { "descentElbow" }
    }
    fn clave_intento(&self) -> &'static str {
        if self.prueba == Prueba::Squat { "attemptKnee" } else { "attemptElbow" }
    }
    fn msg_hondo(&self) -> &'static str {
        match self.prueba {
            Prueba::Squat => "depth",
            Prueba::Pullup => "chinOver",
            Prueba::Dip => "dipDepth",
            Prueba::Row => "rowHigh",
            _ => "lower",
        }
    }
    fn msg_parcial(&self) -> &'static str {
        match self.prueba {
            Prueba::Squat => "standUp",
            Prueba::Pullup => "extendDown",
            Prueba::Dip => "extendUp",
            _ => "extend",
        }
    }
    fn calidad(&self, cyc: &Ciclo) -> Option<&'static str> {
        let span = |k: usize| cyc.rng[k].map_or(0.0, |r| r.1 - r.0);
        match self.prueba {
            Prueba::Pushup | Prueba::WallPush | Prueba::InclinePush | Prueba::Row => cyc.line_bad.then(|| if cyc.dev > 0.0 { "hipLow" } else { "hipHigh" }),
            Prueba::Pullup => (span(HIP) > self.k("kipHipRange") || span(KNEE) > self.k("kipKneeRange") || span(HIPBAR) > self.k("kipSwing"))
                .then_some("noSwing"),
            Prueba::Dip => (span(KNEE) > self.k("kickKneeRange")).then_some("noKick"),
            _ => None,
        }
    }

    fn ciclo_nuevo(&self, s: &Nucleo, sm: &Sig) -> Ciclo {
        let v = sm[self.senal()];
        Ciclo { min: v, peak: v, depth_ok: false, line_since: None, line_bad: false, dev: 0.0, start_eff: s.eff, hip0: self.top_hip_h,
            hip_min: fin(sm[HIPH]).then_some(sm[HIPH]), rng: [None; NSIG] }
    }

    fn seguir(&mut self, s: &Nucleo, sm: &Sig) {
        let v = sm[self.senal()];
        let hondo = self.hondo(sm);
        let rangos = self.rangos();
        let min_linea = if s.rodillas { self.k("minLineKnees") } else { self.k("minLine") };
        let espera = self.k("lineHoldSec");
        let linea = self.prueba.flexion();
        let Some(cyc) = self.cyc.as_mut() else { return };
        if fin(sm[HIPH]) {
            cyc.hip_min = Some(cyc.hip_min.map_or(sm[HIPH], |m| m.min(sm[HIPH])));
        }
        if v < cyc.min {
            cyc.min = v;
            cyc.peak = v;
        } else {
            cyc.peak = jmax(cyc.peak, v);
        }
        if hondo {
            cyc.depth_ok = true;
        }
        for &k in rangos {
            if !fin(sm[k]) {
                continue;
            }
            cyc.rng[k] = Some(match cyc.rng[k] {
                Some((lo, hi)) => (lo.min(sm[k]), hi.max(sm[k])),
                None => (sm[k], sm[k]),
            });
        }
        if linea && fin(sm[LINE]) {
            // sostenido, no una sola muestra ruidosa
            if sm[LINE] >= min_linea {
                cyc.line_since = None;
            } else {
                let desde = *cyc.line_since.get_or_insert(s.eff);
                if s.eff - desde >= espera {
                    cyc.line_bad = true;
                    cyc.dev = if fin(sm[DEV]) { sm[DEV] } else { cyc.dev };
                }
            }
        }
    }

    fn cerrar(&mut self, s: &mut Nucleo, parcial: bool, t: f64) {
        let Some(cyc) = self.cyc.as_ref() else { return };
        if cyc.min > self.k(self.clave_intento()) {
            return; // titubeo: nunca dejó arriba de verdad
        }
        // Un paso o un cambio de peso dobla la rodilla sin bajar la cadera: no es intento de sentadilla.
        if self.prueba == Prueba::Squat {
            if let (Some(h0), Some(hm)) = (cyc.hip0, cyc.hip_min) {
                if fin(h0) && fin(hm) && h0 - hm < self.k("attemptHipDrop") {
                    return;
                }
            }
        }
        let razon = if !cyc.depth_ok { Some(self.msg_hondo()) } else if parcial { Some(self.msg_parcial()) } else { self.calidad(cyc) };
        let valida = razon.is_none();
        if valida { s.value += 1.0 } else { s.invalid += 1.0 }
        s.log.push((t, valida, razon));
        let m = texto(razon.unwrap_or("good"));
        s.emit(if valida { "rep" } else { "invalid" }, t, m);
        s.aviso(if valida { "good" } else { "bad" }, m, if valida { cm("goodCueSec") } else { cm("badCueSec") });
        self.last_eff = Some(s.eff);
        self.streak = if valida { 0.0 } else { self.streak + 1.0 };
        if self.streak >= self.k("maxInvalidInRow") {
            s.fin_por("technique", t);
        }
    }

    /// Hubo movimiento sin ver: espera el próximo arriba completo y reinicia la ventana de pausa.
    fn anular(&mut self, s: &Nucleo) {
        if self.st != Etapa::Down {
            return;
        }
        self.st = Etapa::Ready;
        self.cyc = None;
        self.drop_since = None;
        if self.last_eff.is_some() {
            self.last_eff = Some(s.eff);
        }
    }

    fn ciclo(&mut self, s: &mut Nucleo, sm: &Sig, t: f64) {
        let v = sm[self.senal()];
        if !fin(v) {
            return;
        }
        match self.st {
            Etapa::Ready => {
                if self.arriba(sm) {
                    self.st = Etapa::Top;
                    if fin(sm[HIPH]) { self.top_hip_h = Some(sm[HIPH]); }
                }
            }
            Etapa::Top => {
                if v < self.k(self.clave_bajada()) {
                    self.st = Etapa::Down;
                    self.started = true;
                    self.cyc = Some(self.ciclo_nuevo(s, sm));
                    self.seguir(s, sm);
                } else if fin(sm[HIPH]) && self.arriba(sm) {
                    self.top_hip_h = Some(sm[HIPH]);
                }
            }
            Etapa::Down => {
                self.seguir(s, sm);
                let (min, peak) = self.cyc.as_ref().map_or((f64::NAN, f64::NAN), |c| (c.min, c.peak));
                if self.arriba(sm) {
                    self.cerrar(s, false, t);
                    self.st = Etapa::Top;
                    self.drop_since = None;
                    if fin(sm[HIPH]) { self.top_hip_h = Some(sm[HIPH]); }
                } else if peak - min >= self.k("partialRise") && v <= peak - self.k("partialDrop") {
                    let desde = *self.drop_since.get_or_insert(s.eff);
                    if s.eff - desde >= self.k("partialHoldSec") {
                        self.cerrar(s, true, t);
                        self.cyc = Some(self.ciclo_nuevo(s, sm)); // la recaída es el inicio de la próxima bajada
                        self.seguir(s, sm);
                        self.drop_since = None;
                    }
                } else {
                    self.drop_since = None;
                }
            }
        }
    }

    fn relojes(&mut self, s: &mut Nucleo, t: f64) {
        let desde = self.last_eff.unwrap_or(s.start_eff);
        let limite = if self.last_eff.is_none() { self.k("firstRepSec") } else { self.k("pauseSec") };
        // No se permite descansar, pero una repetición lenta que sigue moviéndose no es pausa (hasta maxRepSec).
        let a_medias = self.st == Etapa::Down && self.cyc.as_ref().is_some_and(|c| s.eff - c.start_eff <= self.k("maxRepSec"));
        if s.eff - desde > limite && !a_medias {
            s.fin_por("pause", t);
        }
    }

    fn paso(&mut self, s: &mut Nucleo, sm: &Sig, t: f64) {
        self.ciclo(s, sm, t);
        if s.fase != Fase::Ended {
            self.relojes(s, t);
        }
    }
}

/* ------------------------------------------------------------------ pruebas con barra */

/// La línea de la barra es la altura de las manos en reposo: se fija al principio, se vuelve a fijar en cada
/// reposo hasta la primera repetición y después solo se desvía despacio. Manos fuera de la línea (o, en
/// dominadas, bajo los hombros) durante lostSec = soltó / se bajó -> 'position_lost'.
struct Barra {
    rep: Repeticiones,
    off_since: Option<f64>,
    last_eff: Option<f64>,
}

impl Barra {
    fn reposo(&self, sm: &Sig) -> bool {
        let k = |x: &str| self.rep.k(x);
        fin(sm[ELBOW]) && sm[ELBOW] >= k("topElbow") && fin(sm[HANDSH]) && if self.rep.prueba == Prueba::Pullup {
            sm[HANDSH] >= k("hangMin")
        } else {
            sm[HANDSH] <= -k("supportMin") && fin(sm[TORSO]) && sm[TORSO] >= k("startTorsoMin")
        }
    }

    fn paso(&mut self, s: &mut Nucleo, sm: &Sig, t: f64) {
        let dt = self.last_eff.map_or(0.0, |l| s.eff - l);
        let (hy, tl) = (sm[HANDY], sm[TL]);
        self.last_eff = Some(s.eff);
        let escala = fin(hy) && fin(tl) && tl > 1e-6;
        let off_bar = self.rep.k("offBar");
        if escala {
            if self.rep.bar.is_none() || (!self.rep.started && self.reposo(sm)) {
                self.rep.bar = Some(hy);
            } else if let Some(b) = self.rep.bar {
                if self.rep.st == Etapa::Top && self.reposo(sm) && (hy - b).abs() < off_bar * tl {
                    self.rep.bar = Some(b + (hy - b) * (dt / self.rep.k("barFollowSec")).min(1.0));
                }
            }
        }
        let b = self.rep.bar.unwrap_or(f64::NAN);
        let fuera = escala
            && ((self.rep.started && (hy - b).abs() > off_bar * tl)
                || (self.rep.prueba == Prueba::Pullup && fin(sm[HANDSH]) && sm[HANDSH] < -self.rep.k("handsLow")));
        if fuera {
            let desde = *self.off_since.get_or_insert(s.eff);
            if s.eff - desde >= self.rep.k("lostSec") {
                s.fin_por("position_lost", t);
                return;
            }
        } else {
            self.off_since = None;
            self.rep.ciclo(s, sm, t);
        }
        if s.fase != Fase::Ended {
            self.rep.relojes(s, t);
        }
    }
}

/* ------------------------------------------------------------------ plancha */

#[derive(Default)]
struct Plancha {
    prueba: Prueba,
    /// Puente: la línea al partir (los cortes son relativos a ella).
    ref_line: f64,
    lift_lost: Option<f64>,
    lift_lost_t: Option<f64>,
    active: bool,
    hold_start: Option<f64>,
    hold_start_t: f64,
    bad: bool,
    bad_since: Option<f64>,
    ok_since: Option<f64>,
    pend: Option<(f64, f64, &'static str)>,
    fails: f64,
    lost_line: Option<f64>,
    lost_torso: Option<f64>,
    lost_line_t: Option<f64>,
    lost_torso_t: Option<f64>,
    lost_arm: Option<f64>,
    lost_arm_t: Option<f64>,
}


/// Marca el momento en que una condición empezó a cumplirse (o lo borra si dejó de cumplirse).
fn desde(cond: bool, previo: Option<f64>, ahora: f64) -> Option<f64> {
    if cond { Some(previo.unwrap_or(ahora)) } else { None }
}

impl Plancha {
    fn nueva(prueba: Prueba) -> Self {
        Plancha { prueba, ref_line: f64::NAN, ..Default::default() }
    }
    fn k(&self, n: &str) -> f64 {
        c(self.prueba.nombre(), n)
    }
    /// La señal de la línea del cuerpo: hombro-cadera-tobillo, o hombro-cadera-rodilla en el puente.
    fn linea(&self, sm: &Sig) -> f64 {
        match self.prueba {
            Prueba::Bridge | Prueba::GluteBridge => sm[HIP],
            Prueba::Hang => sm[ELBOW],
            _ => sm[LINE],
        }
    }
    /// (corte del aviso, corte de pérdida).
    fn cortes(&self) -> (f64, f64) {
        if matches!(self.prueba, Prueba::Bridge | Prueba::GluteBridge) {
            (self.ref_line - self.k("cueDrop"), self.ref_line - self.k("lostDrop"))
        } else {
            (self.k("lineOk"), self.k("lostLine"))
        }
    }
    fn msg(&self, sm: &Sig) -> &'static str {
        match self.prueba {
            Prueba::Bridge | Prueba::GluteBridge => "raiseHip",
            Prueba::Hang => "hangStraight",
            _ => msg_cadera(sm),
        }
    }
    /// Resuelve el aviso de corrección pendiente.
    fn resolver(&mut self, s: &mut Nucleo, ok: bool, t: f64) {
        let Some((_, pt, msg)) = self.pend.take() else { return };
        s.sticky = None;
        s.log.push((pt, ok, Some(msg)));
        if ok {
            self.fails = 0.0;
            s.aviso("good", texto("good"), cm("goodCueSec"));
        } else {
            s.invalid += 1.0;
            self.fails += 1.0;
            if self.fails >= self.k("maxFailedCues") {
                s.fin_por("technique", t);
            }
        }
    }

    /// El reloj de la plancha usa el tiempo real de los cuadros; los avisos usan el tiempo efectivo.
    fn valor_al_parar(&mut self, s: &mut Nucleo, t_ms: f64) {
        if self.active {
            let v = r1((t_ms - self.hold_start_t) / 1000.0);
            s.value = jmax(s.value, if v.is_nan() { 0.0 } else { v });
        }
    }

    fn paso(&mut self, s: &mut Nucleo, sm: &Sig, t: f64) {
        let eff = s.eff;
        if !self.active {
            match problema(self.prueba, sm, false, f64::NAN) {
                None => {
                    if self.hold_start.is_none() {
                        self.hold_start = Some(eff);
                        self.hold_start_t = t;
                    }
                    s.sticky = Some(("good", texto("hold")));
                    if eff - self.hold_start.unwrap_or(eff) >= self.k("holdSec") - 1e-6 {
                        // el reloj parte al inicio del segundo sostenido
                        self.active = true;
                        self.ref_line = self.linea(sm);
                        s.fase = Fase::Active;
                        s.sticky = None;
                        s.value = r1((t - self.hold_start_t) / 1000.0);
                        s.emit("start", self.hold_start_t, texto("hold"));
                    }
                }
                Some(p) => {
                    self.hold_start = None;
                    s.sticky = Some(("warn", texto(p)));
                }
            }
            if !self.active && eff - s.start_eff > self.k("startTimeoutSec") {
                s.fin_por("position_lost", t);
            }
            return;
        }
        s.value = r1((t - self.hold_start_t) / 1000.0);
        let (corte_ok, corte_lost) = self.cortes();
        let linea = self.linea(sm);
        self.lost_line = desde(fin(linea) && linea < corte_lost, self.lost_line, eff);
        self.lost_torso = desde(fin(sm[TORSO]) && sm[TORSO] > self.k("lostTorso"), self.lost_torso, eff);
        self.lost_line_t = desde(self.lost_line.is_some(), self.lost_line_t, t);
        self.lost_torso_t = desde(self.lost_torso.is_some(), self.lost_torso_t, t);
        self.lost_arm = desde(fin(sm[TILT]) && sm[TILT] > self.k("lostArmTilt"), self.lost_arm, eff);
        self.lost_arm_t = desde(self.lost_arm.is_some(), self.lost_arm_t, t);
        // Pérdida propia de cada prueba: en el puente baja el pie; colgado, suelta la barra.
        let (suelta, seg) = match self.prueba {
            Prueba::Bridge => (!fin(sm[LIFT]) || sm[LIFT] < self.k("liftLost"), self.k("liftLostSec")),
            Prueba::Hang => (!fin(sm[HANDSH]) || sm[HANDSH] < self.k("offHand"), self.k("offHandSec")),
            _ => (false, 1.0),
        };
        self.lift_lost = desde(suelta, self.lift_lost, eff);
        self.lift_lost_t = desde(self.lift_lost.is_some(), self.lift_lost_t, t);
        let paso = |m: Option<f64>, seg: f64| m.is_some_and(|m| eff - m >= seg);
        if paso(self.lost_line, self.k("lostLineSec")) || paso(self.lost_torso, self.k("lostTorsoSec")) || paso(self.lost_arm, self.k("lostArmSec"))
            || paso(self.lift_lost, seg) {
            // La plancha terminó cuando la posición empezó a perderse, no cuando se confirmó.
            let perdida = [self.lost_line_t, self.lost_torso_t, self.lost_arm_t, self.lift_lost_t].into_iter().flatten().fold(f64::INFINITY, jmin);
            s.value = r1(jmax(0.0, (perdida - self.hold_start_t) / 1000.0));
            s.fin_por("position_lost", t);
            return;
        }
        if fin(linea) {
            if linea < corte_ok {
                self.bad = true;
            } else if linea >= corte_ok + self.k("lineHys") {
                self.bad = false;
            }
        }
        if self.bad {
            self.bad_since.get_or_insert(eff);
            self.ok_since = None;
        } else {
            self.bad_since = None;
            self.ok_since.get_or_insert(eff);
        }
        if let Some((pe, _, _)) = self.pend {
            if self.ok_since.is_some_and(|o| eff - o >= self.k("restoreSec")) {
                self.resolver(s, true, t);
            } else if eff - pe >= self.k("cueWindowSec") {
                self.resolver(s, false, t);
            }
        }
        if s.fase != Fase::Ended && self.pend.is_none() && self.bad_since.is_some_and(|b| eff - b >= self.k("cueAfterSec")) {
            // sale de nuevo al tiro si el primer aviso falló y la cadera sigue fuera de la línea
            let clave = self.msg(sm);
            self.pend = Some((eff, t, clave));
            s.sticky = Some(("warn", texto(clave)));
            s.emit("cue", t, texto(clave));
        }
    }
}

/* ------------------------------------------------------------------ analizador */

enum Maquina {
    Rep(Repeticiones),
    Barra(Barra),
    Plancha(Plancha),
}

impl Maquina {
    fn nueva(p: Prueba) -> Self {
        match p {
            p if p.sostenida() => Maquina::Plancha(Plancha::nueva(p)),
            Prueba::Pullup | Prueba::Dip => Maquina::Barra(Barra { rep: Repeticiones::nueva(p), off_since: None, last_eff: None }),
            _ => Maquina::Rep(Repeticiones::nueva(p)),
        }
    }
}

pub struct Analizador {
    prueba: Prueba,
    rodillas: bool,
    s: Nucleo,
    maq: Maquina,
    pre: Suavizador,
    pre_lado: Option<usize>,
    pre_t: f64,
    pre_vaiven: VecDeque<(f64, f64)>,
}

impl Analizador {
    pub fn nuevo(op: &Value) -> Result<Self, String> {
        let nombre = op.get("test").and_then(Value::as_str).unwrap_or("");
        let prueba = match nombre {
            "pushup" => Prueba::Pushup,
            "squat" => Prueba::Squat,
            "plank" => Prueba::Plank,
            "pullup" => Prueba::Pullup,
            "dip" => Prueba::Dip,
            "sideplank" => Prueba::SidePlank,
            "bridge" => Prueba::Bridge,
            "hang" => Prueba::Hang,
            "wallpush" => Prueba::WallPush,
            "inclinepush" => Prueba::InclinePush,
            "glutebridge" => Prueba::GluteBridge,
            "benchdip" => Prueba::BenchDip,
            "row" => Prueba::Row,
            _ => return Err(format!("createAnalyzer: unknown test \"{}\"", crate::js::texto(op.get("test").unwrap_or(&Value::Null)))),
        };
        let variante = match op.get("variant") {
            Some(v) if !v.is_null() => v.as_str() == Some("knees"),
            _ => op.get("sex").and_then(Value::as_str) == Some("F"),
        };
        let rodillas = prueba == Prueba::Pushup && variante;
        Ok(Analizador { prueba, rodillas, s: Nucleo::nuevo(prueba, rodillas), maq: Maquina::nueva(prueba), pre: Suavizador::nuevo(),
            pre_lado: None, pre_t: f64::NEG_INFINITY, pre_vaiven: VecDeque::new() })
    }

    fn claves(&self) -> usize {
        self.prueba.nsig()
    }

    /// Recorrido de la cadera respecto de las manos en el último stillSec (inicio de dominadas).
    fn vaiven(&mut self, ts: f64, sm: &Sig) -> f64 {
        if !matches!(self.prueba, Prueba::Pullup | Prueba::Hang) {
            return f64::NAN;
        }
        if fin(sm[HIPBAR]) {
            self.pre_vaiven.push_back((ts, sm[HIPBAR]));
        }
        while self.pre_vaiven.front().is_some_and(|f| ts - f.0 > c("pullup", "stillSec")) {
            self.pre_vaiven.pop_front();
        }
        if self.pre_vaiven.is_empty() {
            return f64::NAN;
        }
        let (lo, hi) = self.pre_vaiven.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), e| (lo.min(e.1), hi.max(e.1)));
        hi - lo
    }

    /// check(): ¿está bien la posición inicial? Devuelve la clave del texto, o None si está lista.
    fn revisar(&mut self, jn: Option<&Joints>, t: f64) -> Option<&'static str> {
        let jn = jn?;
        let ts = t / 1000.0;
        if !fin(ts) {
            return Some("notVisible");
        }
        if ts < self.pre_t {
            self.pre.reset();
            self.pre_lado = None;
            self.pre_vaiven.clear();
        }
        self.pre_t = ts;
        let lado = elegir_lado(&jn.j2, self.pre_lado);
        self.pre_lado = Some(lado);
        let (bueno, sig) = medir(jn, lado, self.prueba, self.rodillas);
        if !bueno {
            return Some("notVisible");
        }
        for k in 0..self.claves() {
            self.pre.push(k, ts, sig[k]);
        }
        let mut sm = [f64::NAN; NSIG];
        for (k, v) in sm.iter_mut().enumerate().take(self.claves()) {
            *v = self.pre.get(k);
        }
        let vaiven = self.vaiven(ts, &sm);
        problema(self.prueba, &sm, self.rodillas, vaiven)
    }

    fn reiniciar(&mut self) {
        self.s = Nucleo::nuevo(self.prueba, self.rodillas);
        self.maq = Maquina::nueva(self.prueba);
    }

    fn empezar(&mut self, t: f64) {
        self.reiniciar();
        let s = &mut self.s;
        s.started = true;
        s.start_eff = t / 1000.0;
        s.eff = s.start_eff;
        if self.prueba.sostenida() {
            s.fase = Fase::Waiting;
        } else {
            s.fase = Fase::Active;
            s.emit("start", t, texto("go"));
        }
    }

    fn actualizar(&mut self, jn: Option<&Joints>, t: f64) {
        let Some(jn) = jn else { return };
        if self.s.fase == Fase::Ended {
            return;
        }
        let ts = t / 1000.0;
        if !fin(ts) || self.s.last_t.is_some_and(|l| ts <= l) {
            return; // cuadro malo / que retrocede / repetido
        }
        let s = &mut self.s;
        if s.last_t.is_none() {
            s.start_eff = jmax(s.start_eff, ts - cm("startAnchorSec")); // start(t) marcado mucho antes del primer cuadro
        }
        let lado = elegir_lado(&jn.j2, s.lado);
        s.lado = Some(lado);
        let (bueno, sig) = medir(jn, lado, self.prueba, self.rodillas);
        let dt = s.last_t.map_or(0.0, |l| ts - l);
        let paso_dt = if dt > cm("gapFreezeSec") { cm("nominalFrameSec") } else { dt };
        s.last_t = Some(ts);
        s.frozen += dt - paso_dt; // un hueco largo cuenta como un cuadro nominal
        if !bueno {
            s.frozen += paso_dt; // los temporizadores y la máquina se congelan mientras no se ve
            let inicio = *s.bad_start.get_or_insert(ts);
            if s.started {
                if ts - inicio > cm("invisibleWarnSec") && s.visible {
                    s.visible = false;
                    s.emit("cue", t, texto("notVisible"));
                }
                if ts - inicio > cm("invisibleEndSec") {
                    s.fin_por("not_visible", t); // el reloj de la plancha queda en el último cuadro bueno
                }
            }
            return;
        }
        if s.bad_start.is_some_and(|b| ts - b > cm("voidCycleSec")) {
            match &mut self.maq {
                Maquina::Rep(r) => r.anular(s),
                Maquina::Barra(b) => b.rep.anular(s),
                Maquina::Plancha(_) => {}
            }
        }
        s.bad_start = None;
        s.visible = true;
        s.eff = ts - s.frozen;
        let n = self.prueba.nsig();
        for (k, &v) in sig.iter().enumerate().take(n) {
            s.sm.push(k, ts, v);
        }
        for k in 0..n {
            s.cur[k] = s.sm.get(k);
        }
        if s.started {
            let cur = s.cur;
            match &mut self.maq {
                Maquina::Rep(r) => r.paso(s, &cur, t),
                Maquina::Barra(b) => b.paso(s, &cur, t),
                Maquina::Plancha(p) => p.paso(s, &cur, t),
            }
        }
    }

    fn parar(&mut self, t: f64, mut razon: Value) -> Value {
        let s = &mut self.s;
        if s.fase != Fase::Ended {
            // Cuánto rato lleva sin llegar un cuadro: si la cámara se queda pegada, update() no se entera, y la
            // plancha se llevaría de regalo todo el rato que la app no vio. Se trata igual que no verla.
            let ts = t / 1000.0;
            let hueco = match s.last_t {
                Some(l) if fin(ts) => jmax(0.0, ts - l),
                _ => 0.0,
            };
            if hueco > cm("gapFreezeSec") {
                s.frozen += hueco - cm("nominalFrameSec"); // el hueco cuenta como un cuadro nominal, igual que en update()
                if hueco > cm("invisibleEndSec") {
                    s.visible = false;
                    razon = json!("not_visible");
                }
            }
            // El reloj no puede pasar del último cuadro. Si ahora no se ve a nadie, queda en el último valor bueno.
            if let Maquina::Plancha(p) = &mut self.maq {
                if s.started && s.bad_start.is_none() {
                    let tt = if hueco > cm("gapFreezeSec") { (s.last_t.unwrap_or(f64::NAN) + cm("nominalFrameSec")) * 1000.0 } else { t };
                    p.valor_al_parar(s, tt);
                }
            }
            s.terminar(razon, t);
        }
        s.estado()
    }
}

/// Lee los Joints del búfer: [op, t, hayJ2, hayJ3, 21 × (presente, x, y, z, v) de j2, 21 × lo mismo de j3].
fn leer(buf: &[f64]) -> Option<Joints> {
    if buf[2] == 0.0 {
        return None;
    }
    let punto = |base: usize, i: usize| {
        let b = &buf[base + i * 5..base + i * 5 + 5];
        P { pres: b[0] != 0.0, x: b[1], y: b[2], z: b[3], v: b[4] }
    };
    let j2 = std::array::from_fn(|i| punto(4, i));
    let j3 = (buf[3] != 0.0).then(|| std::array::from_fn(|i| punto(4 + NPUNTOS * 5, i)));
    Some(Joints { j2, j3 })
}

impl crate::objetos::Objeto for Analizador {
    fn metodo(&mut self, m: &str, a: &[Value]) -> Result<Value, String> {
        let t = a.first().and_then(Value::as_f64).unwrap_or(f64::NAN);
        match m {
            "start" => {
                self.empezar(t);
                Ok(Value::Null)
            }
            "state" => Ok(self.s.estado()),
            "stop" => Ok(self.parar(t, a.get(1).cloned().unwrap_or(json!("manual")))),
            _ => Err(format!("método desconocido: {m}")),
        }
    }

    /// buf[0] = 1: check() -> responde [ok, índice del texto]; 2: update() (el estado se pide aparte con "state").
    fn cuadro(&mut self, buf: &mut [f64]) -> Result<(), String> {
        let jn = leer(buf);
        let t = buf[1];
        if buf[0] == 1.0 {
            let r = if jn.is_none() { Some("notVisible") } else { self.revisar(jn.as_ref(), t) };
            buf[0] = if r.is_none() { 1.0 } else { 0.0 };
            buf[1] = indice(r.unwrap_or("ready")) as f64;
        } else {
            self.actualizar(jn.as_ref(), t);
        }
        Ok(())
    }
}

pub fn despachar(f: &str, _a: &dyn Fn(usize) -> Value) -> Option<Result<Value, String>> {
    Some(Ok(match f {
        "config" => config(),
        "mensajes" => Value::Array(MENSAJES.iter().map(|(_, v)| json!(v)).collect()),
        "codigo" => json!(include_str!(concat!(env!("OUT_DIR"), "/codigo_conteo.txt"))),
        _ => return None,
    }))
}
