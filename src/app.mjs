// FitGram v0 — la app: pantallas, cámara, MediaPipe Pose Landmarker, corredor de pruebas, resultados.
// build.mjs junta los módulos en un solo archivo; estos import se reescriben al construir.
import { H36M } from './skeleton.mjs';
import * as Hist from './history.mjs';
import * as Val from './validation.mjs';
import { createTiltEstimator } from './orientation.mjs';
import { Sensors } from './sensors.mjs';
import { esqueletoParaCompartir, visor3dHtml, nombreArchivo } from './compartir.mjs';
import { cameraErrorMessage } from './camara-errores.mjs';
import { URLS, Engine } from './motor.mjs';
import { ORDER, TODAS, TESTS, sostenida } from './pruebas.mjs';
import { $, esc, num } from './utiles.mjs';
import { Voice, Sound, WakeLock } from './sonido.mjs';
import { esTelefono, waitFor, openCameraStream } from './camara.mjs';
import { Game, conectarJuego } from './modo-juego.mjs';
import { Arbol, conectarArbol } from './arbol-pantalla.mjs';
import { Runner, conectarCorredor } from './ui/corredor.mjs';
import { conectarCuenta, bindCuenta, pedirSync, cancelarSync } from './ui/cuenta-pantalla.mjs';
import { conectarValidacion, bindValid, loadValid, saveValid, renderValid, openValid, downloadText, stamp } from './validacion-pantalla.mjs';
import { Est, S, Cuenta, classify } from './ui/contexto.mjs';
import { alMostrar, show } from './ui/navegacion.mjs';
import { demoHistory, hasDemoData } from './ui/demo.mjs';
import { dateLabel } from './ui/avance.mjs';
import { renderOnb } from './ui/bienvenida.mjs';
import { openIntro, probarDominio, opcionesAnalizador } from './ui/intro-pantalla.mjs';
import { resultText, renderHub, renderHoy } from './ui/hoy-pantalla.mjs';
import { grabarRevision, renderResult, guardarArchivo, renderGuardar } from './ui/resultado-pantalla.mjs';
import { renderProfile, describeForCsv } from './ui/perfil-pantalla.mjs';
/* ------------------------------------------------------------------ configuración */



/** Modelo que se usa de verdad: «Automático» elige el rápido en teléfonos y el preciso en tablets y computadores. */
function modeloEfectivo() {
  const m = S.settings.model;
  return m === 'lite' || m === 'full' ? m : esTelefono() || S.settings.autoLento ? 'lite' : 'full';
}

/* ------------------------------------------------------------------ utilidades */

/* ------------------------------------------------------------------ voz y sonido */

/* ------------------------------------------------------------------ motor de pose (MediaPipe Tasks Vision) */

/* ------------------------------------------------------------------ estado */

S.valid = loadValid(); // mediciones del modo validación, en su propia llave

/* ------------------------------------------------------------------ clasificación */


/* ------------------------------------------------------------------ navegación */





/* ------------------------------------------------------------------ bienvenida */


/* ------------------------------------------------------------------ hub */







/* ------------------------------------------------------------------ introducción */









/* ------------------------------------------------------------------ resultado */







/* ------------------------------------------------------------------ avance */








/* --- datos de demostración -------------------------------------------------
   El avance solo se ve con varias mediciones separadas en el tiempo, y nadie
   tiene dos meses para esperar antes de una presentación. Esto siembra tres
   evaluaciones de ejemplo (hace 8 semanas, hace 4, hoy) para poder mirar y
   mostrar la pantalla. Queda marcado en pantalla: no se presenta como dato real.

   Se activa con `index.html?demo=historial`, o desde la consola con
   `FITGRAM.seedDemoHistory()`. Se borra con «Borrar mis datos de este teléfono».
   --------------------------------------------------------------------------- */




function seedDemoHistory(target = 'profile') {
  if (!S.profile.age) S.profile.age = 20;
  if (!S.profile.sex) S.profile.sex = 'M';
  S.history = demoHistory();
  S.results = Hist.latestMap(S.history, ORDER);
  S.last = null;
  Est.guardar();
  if (ORDER.includes(target)) { S.test = target; show('result'); renderResult(target); return; }
  show(target === 'hub' ? 'hub' : 'profile');
}



/* ------------------------------------------------------------------ perfil */





/* ------------------------------------------------------------------ sin conexión */

/* El service worker (sw.js) guarda la app en el teléfono. Acá va solo la parte
   de la página: registrarlo, mostrar el avance y avisar cuando hay una versión
   nueva, en vez de cambiarla por debajo mientras alguien está en una prueba. */

let swReg = null;

const offlineInfo = (msg) => { $('offline-info').textContent = msg; };

function swMsg(type) {
  (navigator.serviceWorker?.controller || swReg?.active)?.postMessage({ type });
}

function registrarSW() {
  if (!('serviceWorker' in navigator)) {
    offlineInfo('Este navegador no permite guardar la app para usarla sin conexión.');
    $('btn-offline').disabled = true;
    return;
  }

  navigator.serviceWorker.addEventListener('message', (e) => {
    const d = e.data;
    if (d?.type !== 'offline') return;
    if (d.estado === 'avance') offlineInfo(`Descargando… ${d.hechos} de ${d.total}`);
    else if (d.estado === 'listo') offlineInfo('Listo: la app abre y mide sin conexión, incluso en modo avión.');
    else if (d.estado === 'parcial') offlineInfo(d.hechos ? `Guardados ${d.hechos} de ${d.total} archivos pesados.` : 'Todavía no está guardada para usarla sin conexión.');
    else if (d.estado === 'error') offlineInfo(`No se pudo preparar: ${d.detalle}`);
    if (d.estado !== 'avance') $('btn-offline').disabled = false;
  });

  // Si ya había un worker al cargar, un cambio de control significa versión nueva activada.
  const teniaControl = !!navigator.serviceWorker.controller;
  let recargando = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!teniaControl || recargando) return;
    recargando = true;
    location.reload();
  });

  navigator.serviceWorker.register('./sw.js').then((reg) => {
    swReg = reg;
    if (reg.waiting) $('update-bar').hidden = false;
    reg.addEventListener('updatefound', () => {
      const nuevo = reg.installing;
      nuevo?.addEventListener('statechange', () => {
        if (nuevo.state === 'installed' && navigator.serviceWorker.controller) $('update-bar').hidden = false;
      });
    });
    return navigator.serviceWorker.ready;
  }).then((reg) => {
    reg.active?.postMessage({ type: 'estadoOffline' });
  }).catch((e) => {
    offlineInfo(`No se pudo activar: ${e?.message || e}`);
  });
}

/* ------------------------------------------------------------------ ensayo antes de presentar */

/* Una lista de chequeo para correr en el equipo del pitch (la Lenovo Tab P12) antes de presentar. Cada punto dice
   ok / ojo / falla y qué hacer. No guarda nada. */
const Ensayo = {
  corriendo: false,
  async run() {
    if (this.corriendo) return;
    this.corriendo = true;
    const ul = $('ensayo-out'), btn = $('btn-ensayo');
    btn.disabled = true; ul.innerHTML = '';
    const poner = (nivel, titulo, detalle) => {
      const li = document.createElement('li');
      li.className = nivel;
      li.innerHTML = `<span class="i" aria-hidden="true">${nivel === 'ok' ? '✓' : nivel === 'warn' ? '!' : '✕'}</span><span><b>${esc(titulo)}</b> · ${esc(detalle)}</span>`;
      li.setAttribute('aria-label', `${nivel === 'ok' ? 'Bien' : nivel === 'warn' ? 'Ojo' : 'Falla'}: ${titulo}. ${detalle}`);
      ul.appendChild(li);
    };
    let stream = null;
    try {
      // 1. Sitio seguro (sin HTTPS no hay cámara ni sensores)
      if (window.isSecureContext === false) poner('bad', 'Conexión', 'El sitio no es seguro (HTTPS): la cámara no va a funcionar. Abre la app desde dief-ysis.github.io/fitgram.');
      else poner('ok', 'Conexión', 'Sitio seguro.');
      // 2. Cámara
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true;
      try {
        stream = await openCameraStream(S.settings.facing);
        v.srcObject = stream; await v.play().catch(() => {});
        await waitFor(() => v.videoWidth > 0, 4000);
        const s = stream.getVideoTracks()[0]?.getSettings?.() || {};
        poner(v.videoWidth >= 640 ? 'ok' : 'warn', 'Cámara', `${v.videoWidth}×${v.videoHeight}${s.frameRate ? `, ${Math.round(s.frameRate)} cuadros/s` : ''} (${S.settings.facing === 'user' ? 'frontal' : 'trasera'}).`);
      } catch (e) {
        const m = cameraErrorMessage(e, { secure: window.isSecureContext !== false });
        poner('bad', 'Cámara', `${m.title}. ${m.detail}`);
      }
      // 3. Detector y velocidad
      try {
        await Engine.load(modeloEfectivo(), () => {});
        if (v.videoWidth) {
          const ms = [];
          for (let i = 0; i < 25; i++) {
            const t0 = performance.now();
            Engine.detect(v, performance.now(), v.videoWidth / v.videoHeight);
            ms.push(performance.now() - t0);
            await new Promise((r) => requestAnimationFrame(r));
          }
          const prom = ms.slice(5).reduce((a, b) => a + b, 0) / (ms.length - 5);
          const fps = Math.min(30, 1000 / Math.max(prom, 1));
          poner('ok', 'Detector', Engine.info());
          poner(fps >= 15 ? 'ok' : 'warn', 'Velocidad', `unos ${Math.round(fps)} cuadros por segundo (${Math.round(prom)} ms por cuadro).${fps < 15 ? (modeloEfectivo() === 'lite' ? ' Está bajo 15: cierra otras apps y vuelve a probar.' : ' Está bajo 15: prueba el modelo «Rápido».') : ''}`);
        } else poner('warn', 'Detector', `${Engine.info()}. Sin cámara no se pudo medir la velocidad.`);
      } catch (e) { poner('bad', 'Detector', `No cargó: ${e?.message || e}`); }
      // 4. Sensores
      try {
        await Sensors.requestPermission();
        const est = createTiltEstimator({ facing: S.settings.facing });
        Sensors.start(est, { facing: S.settings.facing });
        await new Promise((r) => setTimeout(r, 1500));
        const st = est.state(performance.now()); Sensors.stop();
        const ok = st.sensors.orientation || st.sensors.accelerometer;
        const t = st.lastStill || st.tilt;
        poner(ok ? 'ok' : 'warn', 'Sensores', ok ? `responden${t && Number.isFinite(t.roll) ? `; inclinación ahora: ${Math.round(Math.abs(t.roll))}°` : ''}.` : (Sensors.permission === 'denied' ? 'permiso rechazado: la inclinación se estimará con la postura.' : 'no responden: la inclinación se estimará con la postura.'));
      } catch { poner('warn', 'Sensores', 'no se pudieron leer: la inclinación se estimará con la postura.'); }
      // 5. Voz
      const hayVoz = 'speechSynthesis' in window;
      poner(hayVoz && Voice.voice ? 'ok' : hayVoz ? 'warn' : 'bad', 'Voz',
        !hayVoz ? 'este navegador no habla: los avisos serán solo en pantalla.'
          : Voice.voice ? `voz en español (${Voice.voice.lang}).${S.settings.voice ? ' Sube el volumen del equipo.' : ' Está apagada en Ajustes.'}`
            : 'no hay voz en español instalada; puede hablar con acento o en otro idioma.');
      // 6. Sin conexión
      try {
        const keys = (await caches.keys()).filter((k) => k.endsWith('-heavy'));
        let n = 0;
        for (const k of keys) n += (await (await caches.open(k)).keys()).length;
        poner(n >= 3 ? 'ok' : 'warn', 'Sin conexión', n >= 3 ? 'el detector y los modelos están guardados: funciona en modo avión.' : 'todavía no está preparada: toca «Preparar para usar sin conexión» abajo, con wifi.');
      } catch { poner('warn', 'Sin conexión', 'no se pudo revisar.'); }
      // 7. Batería y pantalla
      try {
        const b = await navigator.getBattery?.();
        if (b) poner(b.level >= 0.5 || b.charging ? 'ok' : 'warn', 'Batería', `${Math.round(b.level * 100)} %${b.charging ? ', cargando' : ''}.${b.level < 0.5 && !b.charging ? ' Cárgala antes de presentar.' : ''}`);
      } catch { /* sin dato de batería */ }
      poner('wakeLock' in navigator ? 'ok' : 'warn', 'Pantalla', 'wakeLock' in navigator ? 'la app mantiene la pantalla encendida durante la prueba.' : 'este navegador puede apagar la pantalla: súbele el tiempo de apagado.');
    } finally {
      try { for (const tr of stream?.getTracks() || []) tr.stop(); } catch { /* ignore */ }
      $('engine-info').textContent = Engine.info();
      btn.disabled = false; this.corriendo = false;
    }
  },
};

/* ------------------------------------------------------------------ modo stand */

/* Para una feria: cualquiera toma el teléfono, prueba y se lo pasa al siguiente.
   Tres problemas que resuelve:
     1. Las tablas son de 18 a 30 (antes 18 a 21), y mucha gente de un jurado queda fuera. Sin
        esto no se puede ni pasar de la primera pantalla.
     2. Los resultados de una persona quedaban guardados y la siguiente veía un
        "avance" que no era suyo.
     3. El detector pesa varios MB y nadie quiere esperarlo con gente mirando.
   En modo stand no se escribe nada en el teléfono: saveStore y saveValid salen
   antes de tocar localStorage. */

const STAND_IDLE_MS = 4 * 60 * 1000;
let standIdleTimer = null;

const standStatus = (msg) => { $('stand-status').textContent = msg; };

/** Borra lo de la persona anterior. Solo en memoria: en modo stand nunca se guardó. */
function nextPerson() {
  S.profile = { age: null, sex: null };
  S.history = Hist.emptyHistory(TODAS);
  S.results = {};
  S.last = null;
  S.test = null;
  renderOnb();
  show('onb');
}

function touchStandIdle() {
  clearTimeout(standIdleTimer);
  if (!S.stand) return;
  standIdleTimer = setTimeout(() => {
    if (S.stand && !['run', 'onb'].includes(S.screen)) nextPerson();
  }, STAND_IDLE_MS);
}

function enterStand() {
  S.stand = true;
  nextPerson();
  touchStandIdle();
  standStatus('Cargando el detector…');
  Engine.load(modeloEfectivo(), (stage, l, t) => {
    standStatus(stage === 'model'
      ? `Cargando el detector… ${num(l / 1e6, 0)} de ${t ? num(t / 1e6, 0) : '?'} MB`
      : 'Iniciando el motor…');
  }).then(() => standStatus('Detector listo. Nada se guarda en este teléfono.'))
    .catch((e) => standStatus(`No se pudo cargar el detector: ${e?.message || e}`));
}

/** Salir recarga, para volver a leer los datos reales que había guardados. */
function exitStand() {
  S.stand = false;
  clearTimeout(standIdleTimer);
  location.replace(location.pathname);
}

/* ------------------------------------------------------------------ ajustes */

function renderSettings() {
  $('set-voice').checked = !!S.settings.voice;
  $('set-angles').checked = !!S.settings.angles;
  $('set-calidad').checked = !!S.settings.calidad;
  $('set-grabar').checked = !!S.settings.grabarVideo;
  $('set-juego').checked = S.settings.mostrarJuego !== false;
  $('set-silueta').checked = S.settings.silueta !== false;
  $('set-tilt').checked = !!S.settings.tiltCorrection;
  $('set-stand').checked = !!S.stand;
  $('set-valid').checked = !!S.settings.valid;
  $('btn-open-valid').hidden = !S.settings.valid;
  const box = $('model-pills');
  box.innerHTML = '';
  for (const [k, l] of [['auto', esTelefono() || S.settings.autoLento ? 'Automático (rápido)' : 'Automático (preciso)'], ['full', 'Preciso'], ['lite', 'Rápido']]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pill'; b.textContent = l;
    b.setAttribute('aria-pressed', String(S.settings.model === k));
    b.addEventListener('click', () => { S.settings.model = k; S.settings.modeloElegido = true; S.settings.autoLento = false; Est.guardar(); renderSettings(); });   // elegir de nuevo vuelve a medir
    box.appendChild(b);
  }
  $('engine-info').textContent = Engine.info();
}

/* ------------------------------------------------------------------ arranque */

function bind() {
  $('brand').addEventListener('click', () => (S.profile.age && S.profile.sex ? show('hoy') : show('onb')));
  $('btn-onb').addEventListener('click', () => { S.settings.welcomed = true; Est.guardar(); show('hoy'); });
  for (const b of $('tabs').querySelectorAll('button')) b.addEventListener('click', () => show(b.dataset.tab));
  $('btn-intro-back').addEventListener('click', () => show(S.dominio ? 'arbol' : 'hub'));
  $('btn-live').addEventListener('click', () => { Sensors.requestPermission(); Voice.unlock(); Sound.unlock(); Runner.open(S.test, 'live'); });
  $('btn-demo').addEventListener('click', () => { Voice.unlock(); Sound.unlock(); Runner.open(S.test, 'demo'); });
  for (const id of ['file-record', 'file-pick']) {
    $(id).addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      e.target.value = '';
      if (f) Runner.open(S.test, 'video', f);
    });
  }
  $('btn-start').addEventListener('click', () => Runner.start());
  $('btn-stop').addEventListener('click', () => Runner.stopByUser());
  $('btn-cancel').addEventListener('click', () => { Runner.teardown(); openIntro(S.test); });
  $('btn-close').addEventListener('click', () => { Runner.teardown(); openIntro(S.test); });
  $('btn-flip').addEventListener('click', async () => {
    S.settings.facing = S.settings.facing === 'user' ? 'environment' : 'user'; Est.guardar();
    try { await Runner.startCamera(); Runner.veil(null); } catch (e) { Runner.fail(e); }
  });
  $('btn-3d').addEventListener('click', () => { S.settings.show3d = !S.settings.show3d; Est.guardar(); Runner.setup3D(); Runner.resize(); });
  $('btn-settings').addEventListener('click', () => { renderSettings(); $('sheet').hidden = false; $('sheet-close').focus(); });
  $('sheet-close').addEventListener('click', () => { $('sheet').hidden = true; });
  $('sheet').addEventListener('click', (e) => { if (e.target === $('sheet')) $('sheet').hidden = true; });
  $('set-voice').addEventListener('change', (e) => { S.settings.voice = e.target.checked; Est.guardar(); });
  $('set-angles').addEventListener('change', (e) => { S.settings.angles = e.target.checked; Est.guardar(); });
  $('set-calidad').addEventListener('change', (e) => { S.settings.calidad = e.target.checked; Est.guardar(); });
  $('set-grabar').addEventListener('change', (e) => { S.settings.grabarVideo = e.target.checked; Est.guardar(); });
  $('btn-ensayo').addEventListener('click', () => Ensayo.run());
  $('set-silueta').addEventListener('change', (e) => { S.settings.silueta = e.target.checked; Est.guardar(); });
  $('set-juego').addEventListener('change', (e) => { S.settings.mostrarJuego = e.target.checked; Est.guardar(); if (S.screen === 'hub') renderHub(); if (S.screen === 'hoy') renderHoy(); $('btn-entrenar-juego').hidden = !S.settings.mostrarJuego; });
  const guardarMsg = (t) => { $('res-guardar-msg').textContent = t; };
  $('btn-save-video').addEventListener('click', async () => {
    const v = S.last?.video;
    if (!v) return;
    const ok = await guardarArchivo(nombreArchivo(TESTS[S.last.test].name, 'video con esqueleto', v.ext), v.blob);
    guardarMsg(ok ? 'Listo: el video quedó en tu teléfono.' : '');
  });
  $('btn-save-3d').addEventListener('click', async () => {
    const b = $('btn-save-3d');
    b.disabled = true; guardarMsg('Grabando la animación 3D… espera a que termine.');
    const v = await grabarRevision();
    b.disabled = false;
    if (!v) { guardarMsg('Este navegador no puede grabar la animación.'); return; }
    const ok = await guardarArchivo(nombreArchivo(TESTS[S.last.test].name, 'animacion 3d', v.ext), v.blob);
    guardarMsg(ok ? 'Listo: la animación quedó en tu teléfono.' : '');
  });
  // Animación 3D que se puede girar: un .html con el esqueleto adentro, se abre sin internet.
  $('btn-save-3dhtml').addEventListener('click', async () => {
    const L = S.last;
    if (!L?.rec?.length) return;
    const r = L.result, nombre = TESTS[L.test].name;
    const datos = esqueletoParaCompartir(L.rec, { test: L.test, value: r.value, invalid: r.invalid, date: r.date, reglas: r.reglas, nombres: [...H36M.names] });
    const html = visor3dHtml(datos, { titulo: `${nombre} · ${num(r.value, sostenida(L.test) ? 1 : 0)} ${TESTS[L.test].unitLong}`, huesos: H36M.bones, izq: H36M.left, der: H36M.right });
    const ok = await guardarArchivo(nombreArchivo(nombre, 'animacion 3d', 'html'), new Blob([html], { type: 'text/html' }));
    guardarMsg(ok ? 'Listo: ábrelo en el navegador y gíralo con el dedo.' : '');
  });
  $('btn-share-skel').addEventListener('click', async () => {
    const L = S.last;
    if (!L?.rec?.length) return;
    if (!window.confirm('Vas a compartir solo los puntos de tu cuerpo (sin imagen ni video), tu edad, tu sexo y tu resultado. No va tu nombre ni la fecha exacta. Sirve para que el equipo de FitGram afine las reglas de conteo. ¿Seguir?')) return;
    const r = L.result;
    const datos = esqueletoParaCompartir(L.rec, { test: L.test, value: r.value, invalid: r.invalid, date: r.date,
      age: r.profile?.age, sex: r.profile?.sex, reglas: r.reglas, nombres: [...H36M.names] });
    const ok = await guardarArchivo(nombreArchivo(TESTS[L.test].name, 'esqueleto', 'json'), new Blob([JSON.stringify(datos)], { type: 'application/json' }));
    guardarMsg(ok ? 'Listo. Mándaselo al equipo por el medio que prefieras.' : '');
  });
  $('set-tilt').addEventListener('change', (e) => { S.settings.tiltCorrection = e.target.checked; Est.guardar(); });
  $('btn-probe').addEventListener('click', async () => {
    const out = $('probe-out');
    out.textContent = 'Escuchando los sensores 1,5 s… deja el teléfono quieto.';
    await Sensors.requestPermission();
    // Igual que Sensors.probe, pero además lee la inclinación medida (HU-17).
    const est = createTiltEstimator({ facing: S.settings.facing });
    Sensors.start(est, { facing: S.settings.facing });
    await new Promise((res) => setTimeout(res, 1500));
    const st = est.state(performance.now());
    Sensors.stop();
    const r = st.sensors, si = (b) => (b ? 'sí' : 'no');
    const t = st.lastStill || st.tilt;
    const incl = t && Number.isFinite(t.roll)
      ? ` Inclinación: ${Math.round(t.roll)}° de lado${Number.isFinite(t.pitch) ? `, ${Math.round(t.pitch)}° hacia ${t.pitch >= 0 ? 'arriba' : 'abajo'}` : ''}${st.still === false ? ' (el teléfono se estaba moviendo)' : ''}.`
      : '';
    out.textContent = `Orientación: ${si(r.orientation)} · Acelerómetro: ${si(r.accelerometer)} · Giroscopio: ${si(r.gyroscope)}.`
      + (Sensors.permission === 'denied' ? ' Permiso rechazado.' : '')
      + (!r.orientation && !r.accelerometer ? ' Sin sensores: la inclinación se estima con tu postura.' : incl);
  });
  $('btn-edit-profile').addEventListener('click', () => { $('sheet').hidden = true; renderOnb(); show('onb'); });
  $('set-stand').addEventListener('change', (e) => { $('sheet').hidden = true; if (e.target.checked) enterStand(); else exitStand(); });
  $('btn-next-person').addEventListener('click', nextPerson);
  $('btn-open-game').addEventListener('click', () => Game.open());
  // Instalar como app (la pregunta de la feria: «¿dónde la descargo?»).
  let pedidoInstalar = null;
  const yaInstalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pedidoInstalar = e; $('btn-instalar').hidden = false; });
  window.addEventListener('appinstalled', () => { $('btn-instalar').hidden = true; });
  $('btn-instalar').addEventListener('click', async () => {
    if (!pedidoInstalar) return;
    pedidoInstalar.prompt();
    await pedidoInstalar.userChoice.catch(() => null);
    pedidoInstalar = null; $('btn-instalar').hidden = true;
  });
  if (!yaInstalada && /iphone|ipad|ipod/i.test(navigator.userAgent)) $('instalar-ios').hidden = false;
  $('btn-open-arbol').addEventListener('click', () => Arbol.open());
  $('btn-hoy-eval').addEventListener('click', () => show('hub'));
  $('btn-entrenar-juego').addEventListener('click', () => Game.open());
  $('btn-game-start').addEventListener('click', () => Game.start());
  $('btn-game-stop').addEventListener('click', () => { if (Game.state) Game.finish(); else { Game.teardown(); Game.open(); } });
  $('btn-game-back').addEventListener('click', () => show(S.volverA || 'hoy'));
  window.addEventListener('resize', () => { if (S.screen === 'game') Game.resize(); });
  $('btn-offline').addEventListener('click', () => {
    $('btn-offline').disabled = true;
    offlineInfo('Descargando…');
    swMsg('prepararOffline');
  });
  $('btn-update').addEventListener('click', () => {
    $('update-bar').hidden = true;
    swReg?.waiting?.postMessage({ type: 'activarAhora' });
  });
  $('onb-age-num').addEventListener('input', (e) => {
    const v = parseInt(e.target.value, 10);
    S.profile.age = Number.isInteger(v) && v >= 10 && v <= 99 ? v : null;
    renderOnb();
  });
  for (const ev of ['pointerdown', 'keydown']) document.addEventListener(ev, touchStandIdle, { passive: true });
  $('set-valid').addEventListener('change', (e) => { S.settings.valid = e.target.checked; Est.guardar(); renderSettings(); });
  $('btn-open-valid').addEventListener('click', () => { $('sheet').hidden = true; show('valid'); });
  bindValid();
  $('btn-engine-test').addEventListener('click', async () => {
    const info = $('engine-info'), btn = $('btn-engine-test');
    btn.disabled = true;
    info.textContent = 'Cargando…';
    try {
      await Engine.load(modeloEfectivo(), (stage, l, t) => {
        info.textContent = stage === 'model' ? `Descargando el modelo: ${num(l / 1e6, 1)} de ${t ? num(t / 1e6, 1) : '?'} MB` : stage === 'wasm' ? 'Iniciando el motor…' : 'Cargando la librería…';
      });
      info.textContent = `Listo. ${Engine.info()}`;
    } catch (e) {
      info.textContent = `No se pudo cargar: ${e?.message || e}`;
    } finally { btn.disabled = false; }
  });
  $('prof-hist-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del-test]');
    if (!b) return;
    const t = b.dataset.delTest, d = b.dataset.delDate;
    if (!window.confirm(`¿Borrar ${TESTS[t].short.toLowerCase()} del ${dateLabel(d)}? No se puede deshacer.`)) return;
    S.history = Hist.removeResult(S.history, t, d);
    S.results = Hist.latestMap(S.history, TODAS);
    S.borrados = [...S.borrados, `${t}|${d}`];
    Est.guardar();
    renderProfile();
    pedirSync();
  });
  $('btn-exp-csv').addEventListener('click', () => downloadText(`fitgram-mis-resultados-${stamp()}.csv`, '\ufeff' + Hist.toCSV(S.history, TODAS, describeForCsv), 'text/csv'));
  $('btn-exp-json').addEventListener('click', () => downloadText(`fitgram-mis-resultados-${stamp()}.json`,
    JSON.stringify({ schema: 1, app: 'fitgram', exportado: new Date().toISOString(), profile: S.profile, history: S.history }, null, 2), 'application/json'));
  $('btn-reset').addEventListener('click', () => { $('reset-confirm').hidden = false; });
  $('btn-reset-no').addEventListener('click', () => { $('reset-confirm').hidden = true; });
  $('btn-reset-yes').addEventListener('click', () => {
    // También el árbol y la sesión de la cuenta: si no, la sincronización lo traería todo de vuelta.
    cancelarSync();
    Cuenta.salir();
    Est.borrarTodo(ORDER); // incluye los ajustes (HU-38): vuelven a los de fábrica
    $('reset-confirm').hidden = true;
    renderOnb(); show('onb');
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('sheet').hidden) $('sheet').hidden = true; });
  // Al volver a la app durante una prueba en vivo: retoma la vista de la cámara y el bloqueo de pantalla encendida.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || S.screen !== 'run' || Runner.mode !== 'live') return;
    $('video').play().catch(() => {});
    if (['countdown', 'arming', 'active'].includes(Runner.phase)) WakeLock.on();
    // Los temporizadores se frenan con la app en segundo plano, así que el
    // vigilante puede no haber alcanzado a correr: se revisa al volver.
    Runner.revisarCuadros();
  });
}

/**
 * Red de seguridad: un error que nadie atrapó.
 *
 * Sin esto, una excepción en cualquier parte deja la pantalla tal como estaba
 * y a la persona mirando algo que ya no responde. Decirlo no arregla el error,
 * pero evita que una medición se dé por buena cuando en realidad se cayó.
 *
 * Solo informa: no toca el estado de la app. El error pudo venir de cualquier
 * parte, incluida una extensión del navegador, y cerrar una prueba buena por
 * algo ajeno sería peor que el aviso.
 */
let erroresSueltos = 0;
function avisarErrorSuelto(origen, e) {
  erroresSueltos++;
  if (erroresSueltos <= 3) console.warn(origen, e);
  const bar = $('error-bar');
  if (!bar || erroresSueltos > 1) {
    // Ya hay un aviso puesto: no se pisa, solo se cuenta.
    if (bar && !bar.hidden) $('error-bar-msg').textContent += ` (y ${erroresSueltos - 1} más)`;
    return;
  }
  const msg = String(e?.message || e || 'error desconocido').slice(0, 160);
  bar.hidden = false;
  $('error-bar-msg').textContent = S.screen === 'run'
    ? `${msg} — si estabas midiendo, repite la prueba: ese resultado no es confiable.`
    : msg;
}

function boot() {
  alMostrar('hoy', renderHoy);
  alMostrar('hub', renderHub);
  alMostrar('arbol', () => Arbol.render());
  alMostrar('profile', renderProfile);
  alMostrar('valid', renderValid);
  Voice.habilitada = () => !!S.settings.voice;
  conectarJuego({ show, modeloEfectivo });
  conectarArbol({ show, probarDominio, arbol: Est.arbol, abrirJuego: (ej) => { Game.ejercicio = ej; Game.open(); }, alCambiar: () => pedirSync() });
  conectarValidacion({ S, saveStore: Est.guardar, arbolGuardado: Est.arbol, show, hasDemoData, resultText });
  conectarCorredor({ S, Est, show, renderResult, renderGuardar, modeloEfectivo, opcionesAnalizador });
  conectarCuenta({ estado: Est, cuenta: Cuenta, pruebas: TODAS, alSincronizar: () => {
    if (S.screen === 'hoy') renderHoy();
    if (S.screen === 'hub') renderHub();
    if (S.screen === 'profile') renderProfile();
  } });
  Voice.init();
  bind();
  bindCuenta();
  $('btn-error-close').addEventListener('click', () => { $('error-bar').hidden = true; erroresSueltos = 0; });
  window.addEventListener('error', (e) => avisarErrorSuelto('error', e.error || e.message));
  window.addEventListener('unhandledrejection', (e) => avisarErrorSuelto('rejection', e.reason));
  registrarSW();
  // Sin WebAssembly no hay detector de pose: avisar de entrada (HU-47).
  if (typeof WebAssembly === 'undefined') {
    $('error-bar').hidden = false;
    $('error-bar-msg').textContent = 'Este navegador no puede correr el detector de pose. Usa Chrome (Android o computador) o Safari 16.4 o superior (iPhone).';
  }
  // «Preciso» era el valor por defecto: quien nunca lo cambió pasa a «Automático» (rápido en teléfonos). Quien eligió un
  // modelo a mano lo conserva.
  if (!S.settings.modeloElegido && S.settings.model === 'full') S.settings.model = 'auto';
  renderOnb();
  window.FITGRAM = { S, Runner, Engine, classify, URLS, Hist, Val, seedDemoHistory, openValid, renderResult, show }; // útil para depurar y para las pruebas automáticas
  // ?demo=historial abre el perfil; ?demo=pushup|squat|plank abre esa pantalla de resultado.
  let seed = null;
  try { seed = new URLSearchParams(location.search).get('demo'); } catch { /* ignore */ }
  if (seed) { seedDemoHistory(seed === 'historial' ? 'profile' : seed); return; }
  let modo = null;
  try { modo = new URLSearchParams(location.search).get('modo'); } catch { /* ignore */ }
  if (modo === 'stand') { enterStand(); return; }
  if (modo === 'validacion') { openValid(); return; }
  if (S.profile.age && S.profile.sex) show('hoy'); else show('onb');
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
}

export { URLS, TESTS, Engine, classify, Runner };
