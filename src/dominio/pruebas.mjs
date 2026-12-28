/* ====================================================================
   FitGram — las pruebas: textos, unidades, orden y motivos de término.
   (separado de app.mjs el 27-nov-2026)
   ==================================================================== */

// Las tres pruebas de la evaluación base (índice, perfil, telaraña, validación).
const ORDER = ['pushup', 'squat', 'plank'];
// Pruebas con barra, opcionales (traídas de la v1 de José, 26-nov-2026): necesitan barra fija o paralelas.
const BARRA = ['pullup', 'dip'];
// Todas las que se pueden guardar en el historial.
const TODAS = [...ORDER, ...BARRA];
const COLORS = { left: '#2f9bd3', right: '#e8613c', axial: '#8a96a3', axis: '#8a96a3' };

const TESTS = {
  pushup: {
    n: '01', name: 'Flexiones de brazos', short: 'Flexiones', measures: 'Resistencia del tren superior',
    unit: 'rep', unitLong: 'flexiones válidas',
    measure: 'Cómo lo mide FitGram: la bajada vale cuando el codo llega a unos 90°, y la repetición cuenta si vuelves a extender los brazos con el cuerpo en línea.',
    landscape: true,
    setup: [
      'Apoya el teléfono en el suelo, en horizontal, contra una botella o una mochila. Si usas la cámara en vivo, activa la rotación de pantalla.',
      'Ponte de lado a la cámara, a unos 2,5 a 3 metros.',
      'Revisa en la imagen que se vea todo tu cuerpo, de las manos a los pies.',
    ],
  },
  squat: {
    n: '02', name: 'Sentadillas', short: 'Sentadillas', measures: 'Resistencia del tren inferior',
    unit: 'rep', unitLong: 'sentadillas válidas',
    measure: 'Cómo lo mide FitGram: la bajada vale cuando la cadera llega a la altura de la rodilla (muslos paralelos), y la repetición cuenta si vuelves a quedar de pie.',
    setup: [
      'Deja el teléfono en vertical, a la altura de tu cadera o en el suelo, inclinado hacia ti.',
      'Ponte de lado a la cámara, a unos 2,5 metros.',
      'Revisa que se vean tu cabeza y tus pies durante toda la bajada.',
    ],
  },
  plank: {
    n: '03', name: 'Plancha en antebrazos', short: 'Plancha', measures: 'Resistencia del core',
    unit: 's', unitLong: 'sostenidos',
    measure: 'Cómo lo mide FitGram: el reloj corre mientras hombro, cadera y tobillo forman una línea recta (unos 160° o más). Si la cadera cae o sube por más de 1 s, te avisa; dos avisos seguidos sin corregir terminan la prueba.',
    landscape: true,
    setup: [
      'Apoya el teléfono en el suelo, en horizontal, contra una botella o una mochila. Si usas la cámara en vivo, activa la rotación de pantalla.',
      'Ponte de lado a la cámara, a unos 2,5 a 3 metros.',
      'El reloj parte solo cuando la app confirma la posición durante 1 segundo.',
    ],
  },
  pullup: {
    n: '04', name: 'Dominadas', short: 'Dominadas', measures: 'Resistencia de espalda y brazos (tracción)',
    unit: 'rep', unitLong: 'dominadas válidas', equipment: 'Barra fija',
    measure: 'Cómo lo mide FitGram: partes colgado con los brazos estirados. La repetición cuenta cuando el mentón sube por sobre tus manos (la barra) y vuelves a estirar los brazos por completo. Si te balanceas o te impulsas con las piernas, no cuenta. Si sueltas la barra o apoyas los pies, la prueba termina.',
    setup: [
      'Deja el teléfono en vertical, apoyado a la altura de la cintura.',
      'Ponte de lado a la cámara, a unos 2,5 a 3 metros de la barra.',
      'Revisa que se vean la barra, tus manos y tus pies durante toda la prueba.',
    ],
  },
  dip: {
    n: '05', name: 'Fondos en paralelas', short: 'Fondos', measures: 'Resistencia de pecho y tríceps (empuje)',
    unit: 'rep', unitLong: 'fondos válidos', equipment: 'Barras paralelas',
    measure: 'Cómo lo mide FitGram: partes con los brazos estirados sobre las paralelas. La repetición cuenta cuando el codo llega a 90° o menos y vuelves a estirar los brazos. Sin ayuda de las piernas. Si apoyas los pies o te bajas de las paralelas, la prueba termina.',
    setup: [
      'Deja el teléfono en vertical, apoyado a la altura de la cintura.',
      'Ponte de lado a la cámara, a unos 2,5 a 3 metros de las paralelas.',
      'Revisa que se vea todo tu cuerpo, de las manos a los pies, también abajo en cada fondo.',
    ],
  },
  // Pruebas del árbol de habilidades (27-dic-2026): no son parte de la evaluación, sirven para demostrar que se domina un ejercicio.
  sideplank: {
    n: '—', name: 'Plancha lateral', short: 'Plancha lateral', measures: 'Resistencia del core lateral',
    unit: 's', unitLong: 'sostenidos', landscape: true, fuente: 'McGill et al. (1999)',
    measure: 'Cómo lo mide FitGram: el reloj corre mientras hombro, cadera y tobillo forman una línea recta (unos 160° o más). Si la cadera cae, te avisa una vez; si no la subes, la prueba termina, como en el protocolo de McGill.',
    protocolo: [
      'De lado, con las piernas estiradas y un pie sobre el otro (o uno delante del otro).',
      'El codo de abajo va directo bajo el hombro; el otro brazo descansa sobre el cuerpo.',
      'Caderas arriba y el cuerpo en línea: cabeza, tronco, caderas y piernas.',
      'Termina cuando la cadera cae o se mueve adelante o atrás para equilibrarse. Se hace de los dos lados.',
    ],
    setup: [
      'Apoya el teléfono en el suelo, en horizontal, contra una botella o una mochila.',
      'Ponte de frente a la cámara (el pecho mirando al teléfono), a unos 2,5 a 3 metros.',
      'Revisa que se vea todo tu cuerpo, del codo a los pies.',
    ],
  },
  bridge: {
    n: '—', name: 'Puente a una pierna', short: 'Puente', measures: 'Resistencia de glúteos e isquiotibiales',
    unit: 's', unitLong: 'sostenidos', landscape: true, fuente: 'Worst y Henderson (2026)',
    measure: 'Cómo lo mide FitGram: el reloj corre mientras sostienes la cadera arriba con una pierna levantada. Si la cadera baja más de 10° desde donde partiste, o apoyas el pie, la prueba termina, como en el protocolo del estudio.',
    protocolo: [
      'De espaldas en el suelo, con las rodillas dobladas y los pies apoyados.',
      'Sube la cadera hasta que hombros, cadera y rodillas queden en línea; luego levanta un pie y estira esa pierna.',
      'El pie de apoyo va bajo la rodilla y la pelvis se mantiene nivelada.',
      'Termina cuando la cadera se desvía más de 10° de la posición inicial o no puedes seguir. Se hace con las dos piernas, con 2 minutos de descanso.',
    ],
    setup: [
      'Apoya el teléfono en el suelo, en horizontal, contra una botella o una mochila.',
      'Ponte de lado a la cámara, a unos 2,5 a 3 metros.',
      'Revisa que se vean tus hombros, tu cadera y los dos pies.',
    ],
  },
  hang: {
    n: '—', name: 'Colgarse en barra', short: 'Colgarse', measures: 'Agarre y hombros', equipment: 'Barra fija',
    unit: 's', unitLong: 'colgado', fuente: 'criterio provisorio de FitGram',
    measure: 'Cómo lo mide FitGram: el reloj corre mientras estás colgado con los brazos estirados. Si doblas los codos, te avisa; si sueltas la barra, la prueba termina.',
    protocolo: [
      'Agarre prono (palmas hacia adelante), un poco más ancho que los hombros.',
      'Brazos completamente estirados y los pies sin tocar el suelo.',
      'Quieto: sin balancearte ni tirar hacia arriba.',
      'No hay un protocolo ni un baremo publicado para colgarse: la meta es de progresión, no una categoría.',
    ],
    setup: [
      'Deja el teléfono en vertical, apoyado a la altura de la cintura.',
      'Ponte de lado a la cámara, a unos 2,5 a 3 metros de la barra.',
      'Revisa que se vean la barra, tus manos y tus pies.',
    ],
  },
  wallpush: {
    n: '—', name: 'Flexión en pared', short: 'Flexión en pared', measures: 'Empuje (nivel inicial)',
    unit: 'rep', unitLong: 'flexiones válidas', fuente: 'reglas de flexiones (CSEP), cuerpo inclinado',
    measure: 'Cómo lo mide FitGram: con las mismas reglas que las flexiones. La bajada vale cuando el codo llega a unos 90°, y la repetición cuenta si vuelves a extender los brazos con el cuerpo en línea.',
    protocolo: [
      'De pie frente a una pared, a un paso largo; manos apoyadas a la altura de los hombros, un poco más abiertas que ellos.',
      'Cuerpo recto de los tobillos a los hombros: sin doblar la cadera.',
      'Baja hasta que los codos lleguen a unos 90° y vuelve a estirar los brazos.',
      'Sin descansar: termina con dos repeticiones seguidas no válidas o una pausa de más de 4 s.',
    ],
    setup: [
      'Deja el teléfono en vertical, apoyado a la altura de la cadera.',
      'Ponte de lado a la cámara, a unos 2,5 metros.',
      'Revisa que se vea todo tu cuerpo, de las manos a los pies.',
    ],
  },
  inclinepush: {
    n: '—', name: 'Flexión inclinada', short: 'Flexión inclinada', measures: 'Empuje (nivel intermedio)',
    unit: 'rep', unitLong: 'flexiones válidas', landscape: true, fuente: 'reglas de flexiones (CSEP), cuerpo inclinado',
    measure: 'Cómo lo mide FitGram: con las mismas reglas que las flexiones. La bajada vale cuando el codo llega a unos 90°, y la repetición cuenta si vuelves a extender los brazos con el cuerpo en línea.',
    protocolo: [
      'Manos en un banco, una silla firme o una mesa baja (unos 45 cm), bajo los hombros.',
      'Cuerpo recto de los tobillos a los hombros, desde la punta de los pies.',
      'Baja hasta que los codos lleguen a unos 90° y vuelve a estirar los brazos.',
      'Sin descansar: termina con dos repeticiones seguidas no válidas o una pausa de más de 4 s.',
    ],
    setup: [
      'Apoya el teléfono en el suelo, en horizontal, contra una botella o una mochila.',
      'Ponte de lado a la cámara, a unos 2,5 a 3 metros.',
      'Revisa que se vea todo tu cuerpo, de las manos a los pies.',
    ],
  },
  row: {
    n: '—', name: 'Dominada australiana', short: 'Dominada australiana', measures: 'Tracción (nivel intermedio)',
    unit: 'rep', unitLong: 'dominadas válidas', landscape: true, equipment: 'Barra baja o mesa firme',
    fuente: 'FitnessGram «modified pull-up» (The Cooper Institute, 2010)',
    measure: 'Cómo lo mide FitGram: partes colgado bajo la barra con los brazos estirados. La repetición cuenta cuando tiras hasta que el codo llega a unos 90° y vuelves a estirar los brazos, con el cuerpo recto de los talones a los hombros.',
    protocolo: [
      'Acostado bajo una barra baja, con los hombros justo debajo de ella; agarre con las palmas hacia adelante.',
      'Solo los talones tocan el suelo, y el cuerpo se mantiene recto todo el tiempo.',
      'Tira hasta llevar el pecho a la barra y vuelve a estirar los brazos. Sin descansar.',
      'FitnessGram termina en la segunda repetición mal hecha; la app, en dos seguidas o una pausa de más de 4 s.',
    ],
    setup: [
      'Apoya el teléfono en el suelo, en horizontal, contra una botella o una mochila.',
      'Ponte de lado a la cámara, a unos 2,5 a 3 metros de la barra.',
      'Revisa que se vean la barra, tus manos y tus pies.',
    ],
  },
  glutebridge: {
    n: '—', name: 'Puente de glúteo', short: 'Puente', measures: 'Glúteos e isquiotibiales (nivel inicial)',
    unit: 's', unitLong: 'sostenidos', landscape: true, fuente: 'adaptado de Worst y Henderson (2026)',
    measure: 'Cómo lo mide FitGram: el reloj corre mientras sostienes la cadera arriba con los dos pies apoyados. Si la cadera baja más de 10° desde donde partiste, la prueba termina.',
    protocolo: [
      'De espaldas en el suelo, con las rodillas dobladas y los dos pies apoyados bajo las rodillas.',
      'Sube la cadera hasta que hombros, cadera y rodillas queden en línea.',
      'Mantén la pelvis nivelada y los brazos descansando en el suelo.',
      'El corte de 10° viene del estudio del puente a una pierna; para el de dos piernas es una adaptación.',
    ],
    setup: [
      'Apoya el teléfono en el suelo, en horizontal, contra una botella o una mochila.',
      'Ponte de lado a la cámara, a unos 2,5 a 3 metros.',
      'Revisa que se vean tus hombros, tu cadera y tus pies.',
    ],
  },
  benchdip: {
    n: '—', name: 'Fondos en banco', short: 'Fondos en banco', measures: 'Tríceps y hombros (nivel inicial)',
    unit: 'rep', unitLong: 'fondos válidos', equipment: 'Banco o silla firme', fuente: 'reglas de fondos, adaptadas al banco',
    measure: 'Cómo lo mide FitGram: con las reglas de los fondos. La repetición cuenta cuando el codo llega a 90° o menos y vuelves a estirar los brazos.',
    protocolo: [
      'Manos en el borde de un banco o una silla firme detrás de ti, a lo ancho de los hombros.',
      'Piernas estiradas al frente, con los talones en el suelo.',
      'Baja hasta que los codos lleguen a 90° y vuelve a estirar los brazos.',
      'Sin descansar: termina con dos repeticiones seguidas no válidas o una pausa de más de 4 s.',
    ],
    setup: [
      'Deja el teléfono en vertical, apoyado a la altura de la cintura.',
      'Ponte de lado a la cámara, a unos 2,5 metros del banco.',
      'Revisa que se vean tus manos, tus hombros y tus pies.',
    ],
  },
};

const END_TEXT = {
  manual: 'terminaste la prueba',
  technique: { pushup: 'dos repeticiones seguidas no válidas', squat: 'dos repeticiones seguidas no válidas', plank: 'dos avisos seguidos sin corregir la postura',
    sideplank: 'la cadera cayó y no se corrigió', bridge: 'la cadera bajó y no se corrigió', hang: 'doblaste los codos y no los estiraste',
    wallpush: 'dos repeticiones seguidas no válidas', inclinepush: 'dos repeticiones seguidas no válidas',
    benchdip: 'dos repeticiones seguidas no válidas', glutebridge: 'la cadera bajó y no se corrigió', row: 'dos repeticiones seguidas no válidas',
    pullup: 'dos repeticiones seguidas no válidas', dip: 'dos repeticiones seguidas no válidas' },
  pause: 'pausa de más de 4 s; el protocolo no permite descansar',
  position_lost: { pushup: 'se perdió la posición', squat: 'se perdió la posición', plank: 'se perdió la posición',
    sideplank: 'la cadera cayó', bridge: 'la cadera bajó más de 10° o apoyaste el pie', hang: 'soltaste la barra o te subiste',
    wallpush: 'se perdió la posición', inclinepush: 'se perdió la posición',
    benchdip: 'se perdió la posición', glutebridge: 'la cadera bajó más de 10°', row: 'se perdió la posición',
    pullup: 'soltaste la barra o apoyaste los pies', dip: 'dejaste las paralelas o apoyaste los pies' },
  not_visible: 'la cámara dejó de verte',
  video_end: 'terminó el video',
};

/** Pruebas de tiempo sostenido (reloj en vez de repeticiones). */
function sostenida(test) {
  return TESTS[test]?.unit === 's';
}

export { ORDER, BARRA, TODAS, COLORS, TESTS, END_TEXT, sostenida };
