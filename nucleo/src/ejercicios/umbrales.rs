use super::*;

/* ------------------------------------------------------------------ umbrales */

/// Umbrales congelados (`EX_CONFIG`). De dónde sale cada número: CONTRACT/protocolo o decisión de ingeniería.
pub(super) static CONFIG: &[(&str, &[(&str, f64)])] = &[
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
pub(super) static FIN: &[(&str, &str)] = &[
    ("manual", "Prueba terminada"), ("technique", "Fin: técnica no válida"), ("pause", "Fin: pausa muy larga"),
    ("position_lost", "Fin: perdiste la posición"), ("not_visible", "Fin: no te veo"),
];

pub(super) fn c(prueba: &str, k: &str) -> f64 {
    CONFIG.iter().find(|(n, _)| *n == prueba).and_then(|(_, v)| v.iter().find(|(kk, _)| *kk == k)).map_or(f64::NAN, |x| x.1)
}
pub(super) fn cm(k: &str) -> f64 {
    c("common", k)
}
/// Índice de un texto en MENSAJES (lo que devuelve check() en binario).
pub(super) fn indice(k: &str) -> usize {
    MENSAJES.iter().position(|(n, _)| *n == k).unwrap_or(0)
}
pub(super) fn texto(k: &str) -> &'static str {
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
