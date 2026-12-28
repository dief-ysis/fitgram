/* ====================================================================
   FitGram — el corredor de pruebas: cámara o video, detección de pose cuadro
   a cuadro, conteo, avisos de posición y fin de la prueba.

   Capa ui. Lo propio de la app (el estado, cambiar de pantalla, dibujar el
   resultado) lo recibe con conectarCorredor; el resto lo importa.
   ==================================================================== */
import { createAnalyzer, huellaDe, codigoDeConteo, EX_CONFIG, vistaDeFrente, queFalta } from '../dominio/ejercicios.mjs';
import { siluetaPara, opacidadSilueta } from '../dominio/silueta.mjs';
import { progreso, crearMarca, dibujarRecorrido } from '../dominio/recorrido.mjs';
import { crearEstabilizador, crearLargosFijos } from '../dominio/estabilizar.mjs';
import { synthSession } from '../dominio/sintetico.mjs';
import { SKELETON_CONFIG, toJoints, PoseSmoother, completarLadoOculto, ZONAS, zonaDeAviso } from '../dominio/esqueleto.mjs';
import { drawSkeleton2D } from './esqueleto-2d.mjs';
import { View3D } from './vista-3d.mjs';
import { createLifter } from '../infra/lifter.mjs';
import { ORIENT_CONFIG, createPoseLevelEstimator, createTiltEstimator, fuseTilt, correctFrame, describeTilt, isCorrectable, quarterTurn } from '../dominio/orientacion.mjs';
import { Sensors } from '../infra/sensores.mjs';
import { elegirFormatoVideo } from '../infra/compartir.mjs';
import { esErrorDeCamara, cameraErrorMessage } from '../dominio/camara-errores.mjs';
import { Engine, pausaEntreDetecciones } from '../infra/motor.mjs';
import { TODAS, COLORS, TESTS, sostenida } from '../dominio/pruebas.mjs';
import { $, esc, num, mmss, deg, clamp } from './utiles.mjs';
import { Voice, Sound, WakeLock } from '../infra/sonido.mjs';
import { waitFor, openCameraStream } from '../infra/camara.mjs';
import { pedirSync } from './cuenta-pantalla.mjs';
import * as Hist from '../dominio/historial.mjs';
import * as Cal from '../dominio/calidad.mjs';
import * as Ar from '../dominio/arbol.mjs';

const ARM_HOLD_MS = 300;
/** Un cuadro malo suelto durante la espera de la posición se tolera si dura a lo más esto. */
const ARM_GAP_MS = 250; // cuánto hay que estar en la posición de partida para que empiece la prueba
/** Sobre este promedio de ms por cuadro (≈ 14 cuadros/s) el modelo preciso es demasiado lento para «Automático». */
const LENTO_MS = 70;

/**
 * Con qué reglas cuenta esta copia de la app: los umbrales, el suavizado y el
 * código que decide qué cuenta. Va sellada en cada resultado, para que el
 * estudio no mezcle dos versiones sin que nadie se entere.
 *
 * Los tres hacen falta. Un umbral distinto cambia el conteo; el filtro cambia
 * la señal con que se mide; y una corrección en la máquina de estados cambia
 * el resultado sin tocar ni una constante.
 */
const REGLAS = huellaDe({ ex: EX_CONFIG, sk: SKELETON_CONFIG, cod: codigoDeConteo() });

let S = null, Est = null, show = () => {}, renderResult = () => {}, renderGuardar = () => {}, modeloEfectivo = () => 'lite',
  opcionesAnalizador = () => ({});
/** S y Est: aplicacion/estado.mjs; el resto, funciones de app.mjs. */
function conectarCorredor(a) { ({ S, Est, show, renderResult, renderGuardar, modeloEfectivo, opcionesAnalizador } = a); }

const Runner = {
  mode: null, test: null, stream: null, videoUrl: null, raf: 0, vfc: 0, running: false,
  phase: 'idle', analyzer: null, smoother: null, lifter: null, view: null,
  st: null, frame: null, rec: [], lastRecT: -1e9, countdownEnd: 0, armOkSince: null, startT: 0,
  demo: null, demoT0: 0, videoOffset: 0, detectMs: [], ultimaDeteccion: -Infinity, jitter: null, avisoCalidad: 0, resizeObs: null, lastCueMsg: '', lastCueAt: 0, lastCount: 0,

  async open(test, mode, file) {
    this.teardown();
    const sid = this.sid; // teardown() cambia el id de sesión; todo lo que se espera más abajo revisa que siga vigente
    this.test = test; this.mode = mode;
    S.test = test;
    show('run');
    const t = TESTS[test];
    $('run-title').textContent = t.name;
    $('run-mode').textContent = mode === 'live' ? 'En vivo' : mode === 'video' ? 'Video' : 'Demo';
    $('run-title').textContent = t.short;
    $('run-h1').textContent = `${t.name}: prueba en curso`;
    $('btn-flip').hidden = mode !== 'live';
    $('btn-start').hidden = false; $('btn-stop').hidden = true;
    $('btn-start').disabled = true;
    $('btn-start').textContent = mode === 'video' ? 'Analizar video' : mode === 'demo' ? 'Iniciar demostración' : 'Iniciar · cuenta de 5 s';
    $('replog').innerHTML = '';
    $('replog-wrap').hidden = sostenida(test);
    $('cue-bar').hidden = true;
    $('stage-grid').hidden = mode !== 'demo';
    $('video').hidden = mode === 'demo';
    $('video').classList.toggle('mirror', mode === 'live' && S.settings.facing === 'user');
    this.setHudIdle();
    this.setPos(null, 'Preparando…');
    this.analyzer = createAnalyzer(test, opcionesAnalizador(test));
    this.smoother = new PoseSmoother();
    // Solo para dibujar y grabar: sostiene un rato los puntos que dejan de verse (el conteo usa los cuadros tal cual).
    this.estab = crearEstabilizador(); this.estabRec = crearEstabilizador();
    this.largos = crearLargosFijos(); this.largosRec = crearLargosFijos();
    this.jitter = Cal.createJitterTracker();
    this.avisoCalidad = 0;
    this.lifter = createLifter('mediapipe');
    // Inclinación del teléfono (orientacion.mjs, de Jose): se estima con la postura
    // de partida antes de empezar y queda fija durante la prueba. Sin esto, una
    // cámara ladeada ladea el esqueleto 3D y los ángulos respecto de la vertical.
    this.level = createPoseLevelEstimator(test); this.tilt = null; this.tiltLocked = false; this.sensorLock = null; this.avisoMovido = false; this.movido = false; this.chipKey = ''; this.tiltDicho = ''; this.frenteDesde = null; this.avisoLadoAt = null;
    $('level-chip').hidden = mode === 'demo'; $('level-chip').dataset.level = ''; $('level-msg').textContent = 'Inclinación del teléfono'; $('level-src').textContent = '';
    // En vivo se suman el giroscopio y el acelerómetro: dicen la inclinación
    // aunque la persona todavía no esté en posición, y avisan si el teléfono se mueve.
    this.tiltEst = null;
    if (mode === 'live' && Sensors.permission !== 'denied') {
      try { this.tiltEst = createTiltEstimator({ facing: S.settings.facing }); Sensors.start(this.tiltEst, { facing: S.settings.facing }); } catch { this.tiltEst = null; }
    }
    this.marcaRec = crearMarca(); this.avisoVector = null;
    this.rec = []; this.lastRecT = -1e9; this.st = null; this.frame = null; this.lastRaw = null; this.phase = 'preview'; this.empezo = null; this.girada = false;
    this.huboCuadro = false; this.fallosSeguidos = 0; this.fallosTotal = 0;
    this.lastCount = 0;
    this.setup3D();
    this.observeResize();

    try {
      if (mode === 'demo') {
        this.demo = buildDemo(test, S.profile.sex);
        this.veil(null);
        this.demoT0 = performance.now();
        $('btn-start').disabled = false;
        this.loop();
        return;
      }
      if (mode === 'live') await this.startCamera(sid);
      else await this.loadVideo(file);
      if (sid !== this.sid) return;
      await this.ensureEngine();
      if (sid !== this.sid) return;
      $('btn-start').disabled = false;
      if (mode === 'live') {
        await this.warmUp($('video'), performance.now());
        if (sid !== this.sid) return;
        this.veil(null);
        this.loop();
        // Desde acá, no solo durante la serie: si la cámara se queda pegada
        // mientras la persona se acomoda, antes quedaba la imagen congelada
        // sin que nada lo dijera.
        this.vigilarCuadros();
      }
      else { this.veil(null); this.setPos(null, 'Toca «Analizar video» para procesar la grabación.'); }
    } catch (e) {
      console.warn(e);
      if (sid === this.sid) this.fail(e);
    }
  },

  fail(e) {
    const msg = String(e?.message || e || 'Error desconocido');
    const secure = typeof window !== 'undefined' ? window.isSecureContext !== false : true;
    if (this.mode === 'live' && esErrorDeCamara(e)) {
      const m = cameraErrorMessage(e, { secure });
      this.veil(m.title, m.detail);
    } else if (/WebAssembly|wasm|CompileError|Content Security|CSP/i.test(msg)) {
      this.veil('No se pudo iniciar el detector de pose',
        `No se pudo cargar el motor de MediaPipe (WebAssembly): ${msg}. La demostración con una persona simulada sí funciona sin el detector.`);
    } else {
      this.veil('No se pudo iniciar', msg);
    }
    $('btn-start').disabled = true;
    this.setPos(false, 'Revisa el mensaje sobre la imagen.');
  },

  /** La primera detección compila los shaders de la GPU y puede trabar varios segundos en teléfonos lentos: se hace antes de reproducir. */
  async warmUp(v, t) {
    if (Engine.warm || !Engine.landmarker || !v.videoWidth) return;
    this.veil('Preparando el detector', 'Solo la primera vez: puede tardar unos segundos.', null);
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));   // que el mensaje alcance a dibujarse primero
    Engine.detect(v, t, v.videoWidth / v.videoHeight);
    Engine.warm = true;
    this.veil(null);
  },

  async ensureEngine() {
    if (Engine.landmarker && Engine.variant === modeloEfectivo()) return;
    this.veil('Cargando el detector de pose', 'La primera vez descarga unos 22 MB. Todo se procesa en este teléfono.', 0);
    await Engine.load(modeloEfectivo(), (stage, l, t) => {
      if (stage === 'model') this.veil('Descargando el modelo de pose', `${num(l / 1e6, 1)} de ${t ? num(t / 1e6, 1) : '?'} MB · se procesa en este teléfono`, t ? l / t : null);
      if (stage === 'wasm') this.veil('Iniciando el motor', 'Preparando MediaPipe en este teléfono…', null);
    });
    $('engine-info').textContent = Engine.info();
  },

  /** @see cameraErrorMessage */
  async startCamera(sid = this.sid) {
    this.veil('Pidiendo acceso a la cámara', 'Acepta el permiso para ver tu esqueleto en vivo.');
    this.stopStream();
    const stream = await openCameraStream(S.settings.facing);
    if (sid !== this.sid) { for (const tr of stream.getTracks()) tr.stop(); return; } // la persona se fue mientras el permiso estaba abierto
    this.stream = stream;
    for (const tr of stream.getVideoTracks()) tr.addEventListener('ended', () => { if (this.stream === stream) this.cameraLost(); });
    const v = $('video');
    v.srcObject = stream; v.muted = true; v.playsInline = true;
    await v.play().catch(() => {});
    await waitFor(() => v.videoWidth > 0, 4000);
    $('video').classList.toggle('mirror', S.settings.facing === 'user');
    this.resize();
  },

  async loadVideo(file) {
    if (!file) throw new Error('No se eligió ningún video');
    const v = $('video');
    this.videoUrl = URL.createObjectURL(file);
    v.srcObject = null; v.src = this.videoUrl; v.muted = true; v.playsInline = true; v.loop = false;
    v.preload = 'auto';
    this.veil('Abriendo el video', file.name || '');
    await new Promise((res, rej) => {
      const done = () => { clearTimeout(timer); v.onloadedmetadata = v.onloadeddata = v.onerror = null; res(); };
      const timer = setTimeout(() => (v.readyState >= 1 ? done() : rej(new Error('No se pudo abrir el video en este navegador'))), 10000);
      v.onloadedmetadata = done; v.onloadeddata = done;
      v.onerror = () => { clearTimeout(timer); rej(new Error('El formato del video no se puede leer en este navegador')); };
      v.load();
    });
    try { v.currentTime = 0.01; } catch { /* ignore */ }
    this.resize();
  },

  stopStream() {
    if (this.stream) { for (const tr of this.stream.getTracks()) tr.stop(); this.stream = null; }
  },

  teardown() {
    this.stopGrab(false);
    this.dejarDeVigilar();
    this.sid = (this.sid || 0) + 1;
    this.runId = (this.runId || 0) + 1;
    this.running = false;
    cancelAnimationFrame(this.raf); this.raf = 0;
    const v = $('video');
    v.onended = v.onloadeddata = v.onloadedmetadata = v.onerror = null;
    if (this.vfc && v.cancelVideoFrameCallback) { try { v.cancelVideoFrameCallback(this.vfc); } catch { /* ignore */ } }
    this.vfc = 0;
    this.stopStream();
    Sensors.stop(); this.tiltEst = null;
    try { v.pause(); } catch { /* ignore */ }
    v.removeAttribute('src'); v.srcObject = null;
    try { v.load(); } catch { /* ignore */ }
    if (this.videoUrl) { URL.revokeObjectURL(this.videoUrl); this.videoUrl = null; }
    this.resizeObs?.disconnect(); this.resizeObs = null;
    this.view?.destroy?.(); this.view = null;
    WakeLock.off();
    this.phase = 'idle';
  },

  setup3D() {
    const show3d = S.settings.show3d;
    $('inset3d').hidden = !show3d;
    $('btn-3d').textContent = show3d ? 'Ocultar 3D' : 'Mostrar 3D';
    $('btn-3d').setAttribute('aria-pressed', String(show3d));
    if (!this.view) {
      try { this.view = new View3D($('canvas3d'), { colors: COLORS, grid: true, background: 'rgba(0,0,0,0)' }); this.view.setView?.('side'); }
      catch (e) { console.warn('View3D', e); this.view = null; }
    }
  },

  observeResize() {
    this.resizeObs?.disconnect();
    if ('ResizeObserver' in window) {
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe($('stage'));
    }
    this.resize();
  },

  resize() {
    const stage = $('stage'), c = $('overlay');
    const r = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = Math.max(1, Math.round(r.width * dpr)); c.height = Math.max(1, Math.round(r.height * dpr));
    this.cw = r.width; this.ch = r.height; this.dpr = dpr;
    try { this.view?.resize(); } catch { /* ignore */ }
    if (this.frame) this.draw(this.frame);
  },

  /** Rectángulo del contenido del video o cuadro sintético que se muestra (object-fit: contain). */
  contentRect(aspect) {
    const v = $('video');
    let vw, vh;
    if (this.mode !== 'demo' && v.videoWidth) { vw = v.videoWidth; vh = v.videoHeight; }
    else { vw = (aspect || 9 / 16) * 1000; vh = 1000; }
    const s = Math.min(this.cw / vw, this.ch / vh);
    const w = vw * s, h = vh * s;
    return { x: (this.cw - w) / 2, y: (this.ch - h) / 2, w, h };
  },

  start() {
    Voice.unlock(); Sound.unlock();
    $('btn-flip').hidden = true;
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { window.scrollTo(0, 0); }
    WakeLock.on();
    if (this.mode === 'video') return this.runVideo();
    if (this.mode === 'demo') {
      this.demoT0 = performance.now();
      this.analyzer = createAnalyzer(this.test, opcionesAnalizador(this.test));
      this.smoother.reset?.(); this.estab?.reiniciar(); this.estabRec?.reiniciar(); this.largos?.reiniciar(); this.largosRec?.reiniciar();
      this.level?.reset(); this.tilt = null; this.tiltLocked = false;
      this.countdown(3, () => { this.demoT0 = performance.now(); this.beginActive(this.demo.frames[0]?.t ?? 0, true); });
      return;
    }
    this.countdown(5, () => { this.phase = 'arming'; this.armOkSince = null; this.armBadSince = null; this.cue({ level: 'warn', msg: 'Ponte en posición' }); });
  },

  countdown(n, done) {
    this.phase = 'countdown';
    $('btn-start').hidden = true; $('btn-stop').hidden = false;
    this.countdownEnd = performance.now() + n * 1000;
    let last = -1;
    const tick = () => {
      if (this.phase !== 'countdown') return;
      const left = Math.ceil((this.countdownEnd - performance.now()) / 1000);
      if (left !== last) {
        last = left;
        if (left > 0) {
          this.veilCount(left, left > 3 ? 'Ponte en posición' : 'Atento');
          if (left <= 3) Sound.beep(660, 0.1);
          if (left === 3) Voice.say('Tres', true);
        }
      }
      if (left <= 0) { this.veil(null); Sound.beep(990, 0.25); done(); return; }
      setTimeout(tick, 100);
    };
    tick();
  },

  /**
   * Con qué reloj se cierra la prueba.
   *
   * En vivo los cuadros vienen sellados con performance.now(), así que el
   * reloj de pared es comparable y el analizador puede darse cuenta de que el
   * último cuadro que recibió tiene cuarenta segundos. En video la marca es
   * tiempo del medio, donde performance.now() no significa nada.
   */
  relojFin() {
    return this.mode === 'live' ? performance.now() : (this.frame?.t ?? performance.now());
  },

  /**
   * Vigila que sigan llegando cuadros.
   *
   * La plancha es un minuto con el teléfono apoyado y nadie tocándolo. Si la
   * cámara se queda pegada, no llega ningún cuadro, y entonces el analizador
   * no se entera: su cuenta del tiempo sin ver vive dentro de update(), que es
   * justo lo que deja de pasar. Sin esto la prueba se queda esperando para
   * siempre con la imagen congelada y nada lo dice.
   *
   * El umbral es el mismo que ya rige para no ver a nadie: son la misma cosa
   * para quien está haciendo la prueba.
   */
  vigilarCuadros() {
    this.dejarDeVigilar();
    if (this.mode !== 'live') return;
    this.ultimoCuadroAt = performance.now();
    this.vigia = setInterval(() => this.revisarCuadros(), 1000);
  },

  /** Marca que llegó un cuadro. Lo usan los dos caminos que alimentan al analizador. */
  anotarCuadro() {
    this.ultimoCuadroAt = performance.now();
    this.huboCuadro = true;
    if (this.perf && this.phase === 'active') this.perf.n++;
  },

  /** Rendimiento de la serie (HU-65): cuadros analizados por segundo y lo que tarda el detector. Solo cámara y video. */
  rendimiento() {
    const p = this.perf;
    if (!p || !['live', 'video'].includes(this.mode)) return null;
    const seg = (performance.now() - p.t0) / 1000;
    const ms = p.ms.length ? p.ms.slice().sort((a, b) => a - b) : null;
    return {
      fps: seg > 1 ? Math.round((p.n / seg) * 10) / 10 : null,
      msDeteccion: ms ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : null,
      msP95: ms ? Math.round(ms[Math.min(ms.length - 1, Math.floor(ms.length * 0.95))]) : null,
      modelo: modeloEfectivo(),
      video: this.mode === 'video',
    };
  },

  dejarDeVigilar() {
    if (this.vigia) { clearInterval(this.vigia); this.vigia = 0; }
  },

  revisarCuadros() {
    if (this.mode !== 'live') return;
    if (!['preview', 'countdown', 'arming', 'active'].includes(this.phase)) return;
    // Sin un primer cuadro no hay nada que vigilar: la cámara puede estar
    // todavía encendiéndose, y declararla muerta ahí sería un falso aviso.
    if (!this.huboCuadro) return;
    const hueco = (performance.now() - (this.ultimoCuadroAt || 0)) / 1000;
    if (hueco <= EX_CONFIG.common.invisibleEndSec) return;
    this.dejarDeVigilar();
    if (this.phase !== 'active') { this.cameraLost(); return; }
    const st = this.analyzer.stop(performance.now(), 'not_visible');
    this.finish(st, 'not_visible');
  },

  /**
   * Durante la prueba: si la persona queda de frente a la cámara más de 1,5 s, se avisa en pantalla y en voz (cada 8 s
   * como máximo). De frente no se mide la rodilla ni el codo y las repeticiones no se cuentan, sin que se note.
   */
  revisarLado(joints, t) {
    if (this.test === 'sideplank') return;   // la plancha lateral se mira de frente a propósito
    const r = vistaDeFrente(joints.j2);
    if (r == null || r <= EX_CONFIG.common.sideViewMax) { this.frenteDesde = null; return; }
    if (this.frenteDesde == null) { this.frenteDesde = t; return; }
    if (t - this.frenteDesde < 1500 || t - (this.avisoLadoAt ?? -1e9) < 8000) return;
    this.avisoLadoAt = t;
    this.cue({ level: 'warn', msg: 'Ponte de lado a la cámara' });
    Voice.say('Ponte de lado a la cámara. De frente no puedo contar', true);
  },

  sensorState() { return this.tiltEst ? this.tiltEst.state(performance.now()) : null; },

  /** Una vez fijada la inclinación: si el sensor dice que el teléfono se movió más de 5°, se avisa (una vez). */
  revisarMovido() {
    if (this.avisoMovido || !this.sensorLock) return;
    const ss = this.sensorState(), cur = ss?.tilt;
    if (!cur || cur.source !== 'sensor' || !Number.isFinite(cur.roll)) return;
    const d = Math.abs(((cur.roll - this.sensorLock.roll + 540) % 360) - 180);
    if (d > 5) { this.avisoMovido = true; this.movido = true; this.cue({ level: 'warn', msg: 'Se movió el teléfono' }); Voice.say('Se movió el teléfono. No lo toques', true); }
  },

  /** Aviso bajo la imagen: cuánto está inclinado el teléfono y de dónde sale el dato (Jose, runner.js#renderLevel). */
  renderLevel() {
    const chip = $('level-chip');
    if (!chip) return;
    chip.hidden = this.mode === 'demo';   // la persona de la demo es sintética: no hay teléfono
    const t = this.tilt, off = !S.settings.tiltCorrection;
    let d = describeTilt(t);
    if (!t && this.mode === 'live' && !this.tiltEst) d = { level: 'warn', msg: 'Sin sensores: pon el teléfono derecho' };
    else if (!t && this.tiltLocked) d = { level: 'warn', msg: 'No alcancé a medir la inclinación' };
    else if (!t) d = { level: 'warn', msg: 'Midiendo la inclinación con tu postura…' };
    else if (off && d.level !== 'bad' && Math.round(Math.abs(t.roll)) > ORIENT_CONFIG.okDeg) {
      d = { level: 'warn', msg: ORIENT_CONFIG.msg.straighten.replace('{n}', String(Math.round(Math.abs(t.roll)))) };
    }
    const conf = Number.isFinite(t?.confidence) ? ` · confianza ${Math.round(t.confidence * 100)} %` : '';
    let src = off ? 'Corrección desactivada' : !t || !isCorrectable(t) ? 'Sin corrección'
      : t.source === 'sensor' ? 'Sensores del teléfono' : `Estimado por tu postura${conf}`;
    // iPhone con el permiso rechazado: decirlo, para que se sepa por qué no hay sensores (HU-18).
    if (this.mode === 'live' && Sensors.permission === 'denied') src = 'Sin permiso de sensores · ' + src;
    const key = `${d.level}|${d.msg}|${src}|${this.tiltLocked}`;
    if (key === this.chipKey) return;
    this.chipKey = key;
    chip.dataset.level = d.level;
    $('level-msg').textContent = d.msg;
    $('level-src').textContent = src + (this.tiltLocked ? ' · fijada' : '');
    // Lo que obliga a mover el teléfono también se dice: desde 2–3 m no se lee.
    if (d.level === 'bad' && !this.tiltLocked && d.msg !== this.tiltDicho) { this.tiltDicho = d.msg; Voice.say(d.msg); }
  },

  /** Lo que se sabe de la cámara en esta serie; se guarda con el resultado. */
  capturaAhora() {
    const t = this.tilt, r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
    return {
      fuente: t?.source || 'none', roll: r1(t?.roll), pitch: r1(t?.pitch),
      corregida: !!(S.settings.tiltCorrection && isCorrectable(t)) || !!quarterTurn(t), movido: !!this.movido,
    };
  },

  /* ---------------- video con el esqueleto (opcional, queda en el teléfono) ---------------- */

  /** Empieza a grabar la imagen con el esqueleto encima, si la persona lo activó en Ajustes. */
  startGrab() {
    this.grab = null;
    if (!S.settings.grabarVideo || S.stand || !['live', 'video'].includes(this.mode)) return;
    const fmt = typeof MediaRecorder !== 'undefined' ? elegirFormatoVideo((m) => MediaRecorder.isTypeSupported(m)) : null;
    const ov = $('overlay');
    if (!fmt || !ov.width || typeof ov.captureStream !== 'function') return;
    try {
      const canvas = document.createElement('canvas');
      // 960 px en el lado largo y 1 Mb/s: el esqueleto se lee igual y el archivo pesa cerca de un tercio (antes 1280 y 2,5 Mb/s).
      const k = Math.min(1, 960 / Math.max(ov.width, ov.height));
      canvas.width = Math.round(ov.width * k); canvas.height = Math.round(ov.height * k);
      const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: fmt.mime, videoBitsPerSecond: 1000000 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
      rec.start(1000);
      this.grab = { canvas, ctx: canvas.getContext('2d'), rec, chunks, fmt, k };
    } catch (e) { console.warn('grabar video', e); this.grab = null; }
  },

  /** Pinta un cuadro del video grabado: la imagen, el esqueleto y el conteo. */
  componer() {
    const g = this.grab;
    if (!g || g.rec.state !== 'recording') return;
    const v = $('video'), ov = $('overlay'), { ctx, canvas } = g;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (v.videoWidth) {
      const r = this.contentRect(v.videoWidth / v.videoHeight), s = this.dpr * g.k;
      const mirror = this.mode === 'live' && S.settings.facing === 'user';
      ctx.save();
      if (mirror) { ctx.translate(canvas.width, 0); ctx.scale(-1, 1); }
      const x = mirror ? (this.cw - r.x - r.w) : r.x;
      try { ctx.drawImage(v, x * s, r.y * s, r.w * s, r.h * s); } catch { /* cuadro no listo */ }
      ctx.restore();
    }
    ctx.drawImage(ov, 0, 0, canvas.width, canvas.height);
    const val = this.st?.value;
    if (val != null) {
      const txt = sostenida(this.test) ? `${mmss(val)}` : `${val} válidas`;
      ctx.font = `600 ${Math.round(canvas.height / 16)}px sans-serif`;
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(0, 0, ctx.measureText(txt).width + 32, canvas.height / 11);
      ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(txt, 16, canvas.height / 22);
    }
  },

  /** Termina la grabación y entrega { blob, ext }, o null si no había. `guardar` false la descarta. */
  stopGrab(guardar = true) {
    const g = this.grab;
    this.grab = null;
    if (!g || g.rec.state === 'inactive') return Promise.resolve(null);
    return new Promise((res) => {
      g.rec.onstop = () => res(guardar && g.chunks.length ? { blob: new Blob(g.chunks, { type: g.fmt.mime.split(';')[0] }), ext: g.fmt.ext } : null);
      try { g.rec.stop(); } catch { res(null); }
    });
  },

  beginActive(t, immediate = false) {
    this.perf = { n: 0, t0: performance.now(), ms: [] };
    this.tiltLocked = true;
    this.startGrab();
    const ss = this.sensorState();
    this.sensorLock = ss?.lastStill?.source === 'sensor' ? ss.lastStill : null;
    this.analyzer.start(t);
    if (!sostenida(this.test)) this.empezo = performance.now();   // Vector se desvanece desde aquí (la plancha, al partir el reloj)
    this.phase = 'active';
    this.startT = t;
    this.vigilarCuadros();
    // El temblor que se guarda con el resultado es el de la serie, no el de
    // la gente acomodándose antes de empezar.
    this.jitter?.reset();
    this.avisoCalidad = 0;
    Voice.say(sostenida(this.test) ? 'Mantén la posición' : 'Comienza', true);
    if (immediate) this.cue(null);
  },

  /** Detiene el ciclo de análisis de video (incluidos los callbacks pendientes) y pausa el video. */
  haltVideo() {
    this.runId = (this.runId || 0) + 1;
    this.running = false;
    const v = $('video');
    if (this.vfc && v.cancelVideoFrameCallback) { try { v.cancelVideoFrameCallback(this.vfc); } catch { /* ignore */ } }
    this.vfc = 0;
    cancelAnimationFrame(this.raf); this.raf = 0;
    v.onended = null;
    try { v.pause(); } catch { /* ignore */ }
  },

  stopByUser() {
    if (this.phase === 'countdown') { this.phase = 'preview'; this.veil(null); $('btn-start').hidden = false; $('btn-stop').hidden = true; $('btn-flip').hidden = this.mode !== 'live'; return; }
    if (this.phase === 'arming' && this.mode === 'video') {
      this.haltVideo();
      this.phase = 'preview';
      $('btn-start').hidden = false; $('btn-stop').hidden = true;
      this.cue(null);
      this.setPos(null, 'Análisis detenido. Toca «Analizar video» para empezar de nuevo.');
      return;
    }
    if (this.phase === 'active' && sostenida(this.test) && this.st?.phase === 'waiting') {
      // El reloj de la plancha nunca partió: esto es cancelar, no un resultado.
      return this.notStarted('Prueba detenida', 'El reloj no alcanzó a partir.');
    }
    if (this.phase === 'active') {
      const st = this.analyzer.stop(this.relojFin(), 'manual');
      if (this.mode === 'video') this.haltVideo();
      return this.finish(st, 'manual');
    }
    if (this.phase === 'arming') { this.phase = 'preview'; $('btn-start').hidden = false; $('btn-stop').hidden = true; $('btn-flip').hidden = this.mode !== 'live'; this.cue(null); }
  },

  /* ---------------- fuentes de cuadros ---------------- */

  loop() {
    this.running = true;
    const v = $('video');
    const useVfc = this.mode === 'live' && typeof v.requestVideoFrameCallback === 'function';
    /* El reagendado va DESPUÉS de tick(), así que una excepción ahí adentro
       mataba el bucle para siempre: la imagen quedaba congelada, el conteo
       detenido y nada lo decía. Se aguanta un tropezón y se sigue; si falla
       de verdad, se dice con el mensaje real en vez de dejar la pantalla
       quieta. */
    const step = () => {
      if (!this.running) return;
      try { this.tick(); this.fallosSeguidos = 0; }
      catch (e) { if (this.tickFallo(e)) return; }
      if (useVfc) this.vfc = v.requestVideoFrameCallback(step);
      else this.raf = requestAnimationFrame(step);
    };
    if (useVfc) this.vfc = v.requestVideoFrameCallback(step); else this.raf = requestAnimationFrame(step);
  },

  /** Un error dentro de tick(). Devuelve true si hay que parar el bucle. */
  tickFallo(e) {
    this.fallosSeguidos = (this.fallosSeguidos || 0) + 1;
    this.fallosTotal = (this.fallosTotal || 0) + 1;
    if (this.fallosSeguidos <= 3) console.warn('tick', e);
    if (this.fallosSeguidos < 10 && this.fallosTotal < 60) return false;
    this.running = false;
    this.dejarDeVigilar();
    if (this.phase === 'active') {
      // La medición no se puede defender: se cierra diciendo por qué.
      const st = this.analyzer.stop(this.relojFin(), 'not_visible');
      this.finish(st, 'not_visible');
    } else {
      this.fail(new Error(`La app falló mientras procesaba la imagen: ${e?.message || e}`));
    }
    return true;
  },

  tick() {
    let frame = null;
    if (this.mode === 'demo') {
      frame = this.demoFrame();
      if (frame && frame === this.lastRaw) return;
      this.lastRaw = frame;
      this.process(frame);
      return;
    }
    if (this.mode === 'live') {
      const v = $('video');
      if (!(v.readyState >= 2 && v.videoWidth)) return;
      const t = performance.now();
      // Teléfono lento: deja un respiro entre detecciones para que la página no se trabe (ver pausaEntreDetecciones).
      if (t - this.ultimaDeteccion < pausaEntreDetecciones(this.detectMs)) return;
      this.ultimaDeteccion = t;
      frame = Engine.detect(v, t, v.videoWidth / v.videoHeight);
      this.noteDetect(performance.now() - t);
      if (Engine.errorCount > 90) { this.running = false; this.fail(new Error('El detector de pose dejó de responder. Cierra la prueba y vuelve a abrirla.')); return; }
      if (!frame) { this.processEmpty(t); return; }
    }
    this.process(frame);
  },

  /** Un cuadro en que MediaPipe no encontró a nadie: limpia el dibujo y deja que el analizador cuente el tiempo sin ver. */
  processEmpty(t) {
    this.anotarCuadro();
    this.ultimas = null;   // sin nadie a la vista no hay partes que nombrar
    // Sin persona a la vista igual se informa la inclinación (los sensores la saben).
    if (!this.tiltLocked && this.tiltEst) this.tilt = fuseTilt(this.sensorState()?.lastStill ?? null, this.level.state().tilt);
    this.renderLevel();
    this.draw(null);
    if (this.phase === 'active') {
      const st = this.analyzer.update(blankJoints(t));
      this.st = st;
      this.handleEvents(st);
      this.updateHud(st);
      if (st.phase === 'ended') this.finish(st, st.endReason);
      return;
    }
    if (this.phase === 'arming') this.armOkSince = null;
    if (this.phase !== 'ended') this.setPos(false, 'No detecto a nadie en la imagen');
  },

  demoFrame() {
    const d = this.demo;
    if (!d || !d.frames.length) return null;
    if (this.phase !== 'active') return d.frames[0];
    const el = performance.now() - this.demoT0; // ms since playback start
    const t0 = d.frames[0].t;
    let i = d.cursor || 0;
    while (i < d.frames.length - 1 && d.frames[i + 1].t - t0 <= el) i++;
    d.cursor = i;
    if (i >= d.frames.length - 1 && this.phase === 'active') {
      // Fin de la grabación sintética: se detiene como un video que terminó.
      const st = this.analyzer.stop(d.frames[i].t, 'manual');
      this.finish(st, 'video_end');
      return null;
    }
    return d.frames[i];
  },

  async runVideo() {
    const v = $('video');
    $('btn-start').hidden = true; $('btn-stop').hidden = false;
    this.phase = 'arming'; this.armOkSince = null; this.armBadSince = null;
    this.smoother.reset?.(); this.estab?.reiniciar(); this.estabRec?.reiniciar(); this.largos?.reiniciar(); this.largosRec?.reiniciar();
    this.level?.reset(); this.tilt = null; this.tiltLocked = false;
    this.jitter?.reset();
    this.videoOffset = Engine.lastTs + 1000;
    this.detectMs = [];
    v.playbackRate = 1;
    try { v.currentTime = 0; } catch { /* ignore */ }
    this.cue({ level: 'warn', msg: 'Buscando la posición inicial' });
    this.haltVideo();                      // cancela cualquier ciclo que haya quedado de un análisis anterior
    const runId = this.runId;
    await this.warmUp(v, this.videoOffset - 500);
    if (runId !== this.runId) return;
    this.running = true;
    const aspect = v.videoWidth / v.videoHeight;
    const onFrame = (mediaTime) => {
      if (!this.running || runId !== this.runId) return;
      const t = this.videoOffset + mediaTime * 1000;
      const t0 = performance.now();
      const frame = Engine.detect(v, t, aspect);
      this.noteDetect(performance.now() - t0, true);
      if (frame) this.process(frame); else this.processEmpty(t);
    };
    const ended = () => {
      if (!this.running || runId !== this.runId) return;
      this.haltVideo();
      if (this.phase === 'active') {
        const st = this.analyzer.stop(this.frame?.t ?? 0, 'manual');
        this.finish(st, 'video_end');
      } else {
        this.notStarted();
      }
    };
    v.onended = ended;
    if (typeof v.requestVideoFrameCallback === 'function') {
      const cb = (_now, meta) => {
        if (runId !== this.runId) return;
        onFrame(meta.mediaTime);
        if (this.running && runId === this.runId && !v.ended) this.vfc = v.requestVideoFrameCallback(cb);
      };
      this.vfc = v.requestVideoFrameCallback(cb);
    } else {
      let lastTime = -1;
      const poll = () => {
        if (!this.running || runId !== this.runId) return;
        if (v.currentTime !== lastTime) { lastTime = v.currentTime; onFrame(v.currentTime); }
        this.raf = requestAnimationFrame(poll);
      };
      this.raf = requestAnimationFrame(poll);
    }
    try { await v.play(); } catch (e) { if (runId === this.runId) this.fail(e); }
  },

  noteDetect(ms, adaptVideo = false) {
    this.detectMs.push(ms);
    if (this.perf && this.phase === 'active' && this.perf.ms.length < 20000) this.perf.ms.push(ms);
    if (this.detectMs.length > 30) this.detectMs.shift();
    this.bajarModeloSiLento();
    if (adaptVideo && this.detectMs.length >= 10) {
      const avg = this.detectMs.reduce((a, b) => a + b, 0) / this.detectMs.length;
      const v = $('video');
      const rate = avg > 90 ? 0.35 : avg > 45 ? 0.5 : 1;
      if (Math.abs(v.playbackRate - rate) > 0.01) v.playbackRate = rate;
    }
  },

  /**
   * Calidad adaptable (27-nov-2026): con «Automático», si el modelo preciso no alcanza ~14 cuadros/s
   * en este equipo (p. ej. una tablet lenta), se cambia solo al rápido y se recuerda para la próxima.
   * Solo en vivo y antes de que empiece la prueba: no se cambia el modelo a mitad de una medición.
   */
  bajarModeloSiLento() {
    if (this.mode !== 'live' || this.phase !== 'preview' || S.settings.model !== 'auto' || S.settings.autoLento) return;
    if (Engine.variant !== 'full' || Engine.loading || this.detectMs.length < 30) return;
    const prom = this.detectMs.reduce((a, b) => a + b, 0) / this.detectMs.length;
    if (prom <= LENTO_MS) return;
    S.settings.autoLento = true; Est.guardar();
    this.detectMs = [];
    Engine.load('lite', () => {})
      .then(() => { $('engine-info').textContent = Engine.info(); this.cue({ level: 'warn', msg: 'Iba lento: cambié al modelo rápido' }); })
      .catch((e) => console.warn('FitGram: no se pudo cambiar al modelo rápido', e));
  },

  /**
   * El temblor crudo en la imagen, si se pidió en Ajustes.
   * Está para calibrar: los umbrales salen de pruebas sintéticas y hay que
   * contrastarlos con teléfonos y luces de verdad antes de confiar en ellos.
   */
  mostrarCalidad() {
    const el = $('hud-cal');
    if (!S.settings.calidad) { if (!el.hidden) el.hidden = true; return; }
    const v = this.jitter?.temblor();
    el.hidden = false;
    el.textContent = Number.isFinite(v)
      ? `estabilidad ${v.toFixed(4).replace('.', ',')} · ${Cal.nivelDe(v)}`
      : 'estabilidad —';
  },

  /* ---------------- proceso de cada cuadro ---------------- */

  process(raw) {
    if (!raw) { this.draw(null); return; }
    this.anotarCuadro();
    // El temblor se mide sobre los puntos sin suavizar: el filtro justamente
    // se lo come, y es lo que dice si se puede confiar en el conteo.
    this.jitter?.push(raw.lm);
    this.mostrarCalidad();
    const frame = this.smoother.smooth(raw);
    this.frame = frame;
    if (!this.tiltLocked) {
      this.level.push(toJoints(frame));
      this.tilt = fuseTilt(this.sensorState()?.lastStill ?? null, this.level.state().tilt);
    } else this.revisarMovido();
    this.renderLevel();
    // De costado con la rotación bloqueada, el cuarto de vuelta se aplica siempre: sin él no hay prueba posible.
    const fc = correctFrame(frame, this.tilt, { quarterOnly: !S.settings.tiltCorrection });
    const joints = toJoints(fc);
    this.ultimas = joints;
    this.girada = !!fc.quarter;   // con la imagen girada la silueta derecha no calzaría: no se dibuja

    if (this.phase === 'preview' || this.phase === 'countdown') {
      const c = this.analyzer.check(joints);
      this.setPos(c.ok, c.ok ? 'Posición correcta' : this.detalle(c.msg));
      // Si además la detección está inestable, conviene arreglarlo ahora y no
      // descubrirlo cuando el número ya salió corto. Va aparte del estado de
      // posición: la posición puede estar bien y la detección igual temblar, y
      // decir que la posición está mal sería mentira. Solo en 'malo': los
      // umbrales todavía son provisorios y avisar de más desgasta el aviso.
      if (c.ok && this.jitter?.nivel() === 'malo') this.cue({ level: "warn", msg: Cal.MENSAJE.malo });
    } else if (this.phase === 'arming' && sostenida(this.test)) {
      this.beginActive(frame.t); // el analizador de la plancha espera solo el segundo sostenido antes de partir el reloj
    } else if (this.phase === 'arming') {
      let c = this.analyzer.check(joints);
      // Un cuadro malo suelto (el codo mal medido un instante) no reinicia la espera, si no dura más de 250 ms: con un
      // teléfono lento y un codo que salta entre 140 y 175°, la prueba de fondos nunca partía (David, 26-nov).
      if (!c.ok && this.armOkSince != null) {
        this.armBadSince ??= frame.t;
        if (frame.t - this.armBadSince <= ARM_GAP_MS) c = { ...c, ok: true, tolerado: true };
      } else if (c.ok) this.armBadSince = null;
      this.setPos(c.ok, c.ok ? 'Posición correcta: comienza' : this.detalle(c.msg));
      if (c.ok) {
        if (this.armOkSince == null) this.armOkSince = frame.t;
        // Basta con estar en la posición de partida un momento (no 1 s quieto): quien hace las repeticiones sin pausa
        // nunca se queda 1 s arriba, y la app se perdía las primeras (video de Elías, 25-nov).
        if (frame.t - this.armOkSince >= ARM_HOLD_MS) { this.beginActive(this.armOkSince); }
      } else { this.armOkSince = null; this.armBadSince = null; }
    }
    if (this.phase === 'active') {
      this.revisarLado(joints, frame.t);
      const st = this.analyzer.update(joints);
      this.st = st;
      // Una sola vez cada 12 s: avisar más seguido sería ruido encima del ruido.
      if (this.jitter?.nivel() === 'malo' && frame.t - this.avisoCalidad > 12000) {
        this.avisoCalidad = frame.t;
        { this.cue({ level: 'warn', msg: Cal.MENSAJE.malo }); Voice.say(Cal.MENSAJE.malo); }
      }
      this.handleEvents(st);
      this.updateHud(st);
      if (st.phase === 'ended') { this.finish(st, st.endReason); return; }
      if (frame.t - this.lastRecT >= 50) { this.record(this.estabRec.aplicar(fc)); this.lastRecT = frame.t; }
    }
    this.draw(this.estab.aplicar(frame));
  },

  /** Puntos 3D para dibujar o guardar: lado oculto rehecho desde el visible y largos de hueso fijos. */
  levantar3D(frame, largos) {
    const f = frame?.world ? { ...frame, world: completarLadoOculto(frame.world) } : frame;
    const pts = this.lifter.lift(f);
    return pts ? largos.aplicar(pts) : pts;
  },

  record(frame) {
    const pts = this.levantar3D(frame, this.largosRec);
    if (!pts) return;
    const arr = new Float32Array(51);
    for (let i = 0; i < 17; i++) { const p = pts[i]; arr[i * 3] = p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = p.z; }
    this.rec.push({ t: frame.t - this.startT, p: arr });
  },

  draw(frame) {
    this.drawOverlay(frame);
    this.componer();
  },

  drawOverlay(frame) {
    const c = $('overlay'), ctx = c.getContext('2d');
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.cw, this.ch);
    if (!frame) { this.dibujarSilueta(ctx, null); return; }
    const mirror = this.mode === 'live' && S.settings.facing === 'user';
    let project;
    if (this.mode === 'demo' && this.demo?.box) {
      // Persona sintética: encuadra todo el movimiento para llenar el escenario, sea cual sea la orientación.
      const b = this.demo.box, a = frame.aspect;
      const k = Math.min(this.cw * 0.84 / (b.x1 - b.x0), this.ch * 0.6 / (b.y1 - b.y0));
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      project = (nx, ny) => [this.cw / 2 + (nx * a - cx) * k, this.ch * 0.53 + (ny - cy) * k];
    } else {
      const rect = this.contentRect(frame.aspect);
      project = (nx, ny) => [rect.x + (mirror ? 1 - nx : nx) * rect.w, rect.y + ny * rect.h];
    }
    this.dibujarSilueta(ctx, frame, project);
    const side = pickSide(frame);
    const m = this.st?.metrics || {};
    const angles = [];
    if (S.settings.angles) {
      if ((this.test === 'pushup' || this.test === 'pullup' || this.test === 'dip') && m.elbow != null) angles.push({ joint: `${side}_elbow`, value: m.elbow });
      if (this.test === 'squat' && m.knee != null) angles.push({ joint: `${side}_knee`, value: m.knee });
      if (this.test === 'plank' && (m.line ?? m.hip) != null) angles.push({ joint: `${side}_hip`, value: m.line ?? m.hip, between: [`${side}_shoulder`, `${side}_ankle`] });
    }
    try {
      const ahora = performance.now(), av = this.avisoVector;
      const alerta = av && ahora < av.hasta ? { slots: av.slots, fuerza: 0.6 + 0.4 * Math.sin((ahora - av.desde) / 120) } : null;
      drawSkeleton2D(ctx, frame, { width: this.cw, height: this.ch, project, mirror, colors: COLORS, angles, highlight: angles.map((a) => a.joint), completarOculto: true, estilo: 'vector', alerta });
    } catch (e) { console.warn('drawSkeleton2D', e); }
    // Medidor de recorrido (pedido de Elías): cuánto bajó en esta repetición y dónde está la meta.
    if (S.settings.angles && this.phase === 'active') {
      const p = progreso(this.test, m);
      if (p != null) {
        const rect = this.mode === 'demo' ? { x: 0, y: 0, w: this.cw, h: this.ch } : this.contentRect(frame.aspect);
        try { dibujarRecorrido(ctx, rect, p, this.marcaRec.actualizar(p)); } catch (e) { console.warn('recorrido', e); }
      }
    }
    if (this.view && S.settings.show3d) {
      const pts = this.levantar3D(frame, this.largos);
      if (pts) { try { this.view.setPose(pts); this.view.render(); } catch (e) { console.warn('View3D', e); } }
    }
  },

  /**
   * Silueta guía con la posición inicial ideal, al estilo de Vector, debajo del esqueleto. Va sobre la persona (a su
   * tamaño y mirando hacia su lado) o, si no hay nadie, al centro. Se queda durante toda la preparación y se desvanece
   * cuando empiezan las repeticiones (o el reloj de la plancha); no se muestra en videos subidos ni en la demostración.
   */
  dibujarSilueta(ctx, frame, project) {
    if (this.mode !== 'live' || S.settings.silueta === false || this.girada) return;
    // En la plancha el corredor ya está «activo» mientras el analizador espera el segundo sostenido: para Vector eso
    // sigue siendo preparación.
    const fase = this.phase === 'active' && this.st?.phase === 'waiting' ? 'arming' : this.phase;
    const alfa = opacidadSilueta(fase, this.empezo, performance.now());
    if (alfa <= 0) return;
    const v = $('video'), aspect = frame?.aspect || (v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 9 / 16);
    if (!project) {
      const rect = this.contentRect(aspect), mirror = S.settings.facing === 'user';
      project = (nx, ny) => [rect.x + (mirror ? 1 - nx : nx) * rect.w, rect.y + ny * rect.h];
    }
    const variant = this.test === 'pushup' && S.profile.sex === 'F' ? 'knees' : 'toes';
    const { puntos, tramos } = siluetaPara(this.test, frame?.lm || null, aspect, { variant });
    const px = {};
    for (const [n, p] of Object.entries(puntos)) px[n] = project(p.x, p.y);
    const tronco = Math.hypot(px.cuello[0] - px.pelvis[0], px.cuello[1] - px.pelvis[1]);
    if (!(tronco > 4)) return;
    const COLOR = { eje: '#222427', i: '#3d9edb', d: '#e8633f' };
    const grueso = Math.max(4, tronco * 0.11);
    ctx.save();
    ctx.globalAlpha = 0.72 * alfa;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // halo blanco para que se vea sobre fondos oscuros, y encima el color de Vector
    for (const [halo, ancho] of [[true, grueso + 6], [false, grueso]]) {
      for (const [a, b, parte] of tramos) {
        ctx.strokeStyle = halo ? 'rgba(255,255,255,0.85)' : COLOR[parte];
        ctx.lineWidth = ancho;
        ctx.beginPath(); ctx.moveTo(...px[a]); ctx.lineTo(...px[b]); ctx.stroke();
      }
    }
    const rc = tronco * 0.3;
    ctx.fillStyle = COLOR.eje; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(...px.cabeza, rc, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.lineWidth = Math.max(2, grueso * 0.35);
    for (const [, b, parte] of tramos) {
      ctx.strokeStyle = COLOR[parte];
      ctx.beginPath(); ctx.arc(...px[b], grueso * 0.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  },

  /* ---------------- HUD ---------------- */

  setHudIdle() {
    const plank = sostenida(this.test);
    $('hud-tl-lbl').textContent = plank ? 'Línea corporal' : 'Tiempo';
    $('hud-tl').textContent = plank ? '—' : '0:00';
    $('hud-tr-lbl').textContent = plank ? 'Tiempo' : 'Válidas';
    $('hud-tr').textContent = plank ? '0:00' : '0';
    $('hud-tr-sub').textContent = plank ? 'avisos: 0' : 'no válidas: 0';
    this.renderCells({});
  },

  updateHud(st) {
    const plank = sostenida(this.test);
    const el = ((this.frame?.t ?? this.startT) - this.startT) / 1000;
    if (plank) {
      $('hud-tl').textContent = deg(['bridge', 'glutebridge'].includes(this.test) ? st.metrics?.hip : this.test === 'hang' ? st.metrics?.elbow : st.metrics?.line);
      $('hud-tr').textContent = mmss(st.value || 0);
      $('hud-tr-sub').textContent = `avisos: ${st.log?.length || 0}` + (st.phase === 'waiting' ? ' · esperando posición' : '');
    } else {
      $('hud-tl').textContent = mmss(el);
      $('hud-tr').textContent = String(st.value || 0);
      $('hud-tr-sub').textContent = `no válidas: ${st.invalid || 0}`;
    }
    this.renderCells(st.metrics || {});
    // Aviso en el cuerpo de Vector: la parte responsable se pone roja un momento (pedido de Elías).
    if (st.cue && st.cue.level !== 'good') {
      const zona = zonaDeAviso(st.cue.msg, EX_CONFIG.msg);
      if (zona) this.avisoVector = { slots: new Set(ZONAS[zona]), desde: this.avisoVector?.zona === zona ? this.avisoVector.desde : performance.now(), zona, hasta: performance.now() + 1200 };
    }
    if (st.cue) this.cue({ ...st.cue, msg: this.detalle(st.cue.msg) }); else if (Date.now() - this.lastCueAt > 1500) this.cue(null);
    if (!plank && st.log) {
      const box = $('replog');
      while (box.children.length < st.log.length) {
        const r = st.log[box.children.length];
        const i = document.createElement('i');
        i.className = r.valid ? 'ok' : 'bad';
        i.title = r.valid ? 'válida' : (r.reason || 'no válida');
        box.appendChild(i);
      }
    }
  },

  renderCells(m) {
    const defs = this.test === 'pushup' ? [['Codo', m.elbow], ['Línea corporal', m.line], ['Cadera', m.hip]]
      : this.test === 'squat' ? [['Rodilla', m.knee], ['Cadera', m.hip], ['Tronco', m.torso]]
        : this.test === 'pullup' ? [['Codo', m.elbow], ['Cadera', m.hip], ['Rodilla', m.knee]]
          : this.test === 'dip' ? [['Codo', m.elbow], ['Tronco', m.torso], ['Cadera', m.hip]]
            : [['Línea corporal', m.line], ['Codo', m.elbow], ['Cadera', m.hip]];
    $('cells').innerHTML = defs.map(([l, v]) => `<div class="cell"><div class="lbl" style="font-size:12px">${esc(l)}</div><div class="v">${deg(v)}</div></div>`).join('');
  },

  /** "No te veo completo" se cambia por qué parte falta y qué hacer (queFalta); los demás avisos pasan tal cual. */
  detalle(msg) {
    if (msg !== EX_CONFIG.msg.notVisible || !this.ultimas) return msg;
    return queFalta(this.ultimas, this.test, S.profile.sex === 'F' ? 'knees' : 'toes') || msg;
  },

  handleEvents(st) {
    for (const ev of st.events || []) {
      if (ev.type === 'rep') { Sound.beep(1046, 0.08, 0.12); Voice.say(String(st.value), true); }
      else if (ev.type === 'invalid') { Sound.beep(330, 0.18, 0.15); Voice.say(ev.msg || 'No válida', true); }
      else if (ev.type === 'cue') { Voice.say(this.detalle(ev.msg), true); }
      else if (ev.type === 'start' && sostenida(this.test)) { Voice.say('Tiempo corriendo', true); this.empezo = performance.now(); }
    }
    if (sostenida(this.test) && st.phase === 'active') {
      const s = Math.floor(st.value || 0);
      if (s > 0 && s % 15 === 0 && s !== this.lastCount) { this.lastCount = s; Voice.say(`${s} segundos`); }
    }
  },

  cue(c) {
    const bar = $('cue-bar');
    if (!c) { bar.hidden = true; return; }
    bar.hidden = false; bar.dataset.level = c.level || ''; bar.textContent = c.msg;
    this.lastCueAt = Date.now();
  },

  setPos(ok, msg) {
    const chip = $('pos-chip');
    chip.dataset.ok = ok == null ? '' : String(!!ok);
    $('pos-msg').textContent = msg;
    // Antes de la prueba, los mensajes cortos de posición van también a la barra grande sobre la imagen (se lee a 2,5 m).
    if (ok != null && msg && msg.length <= 44 && this.phase !== 'active' && this.phase !== 'ended') {
      this.cue({ level: ok ? 'good' : 'warn', msg });
      this.decirPosicion(ok, msg);
    }
  },

  // A 2–3 m el texto casi no se lee: lo que el modelo ve también se dice. Solo
  // cuando el mensaje cambia y se mantiene, y no más de uno cada 3 s, para no
  // hablar encima de la persona mientras se acomoda.
  decirPosicion(ok, msg) {
    const now = performance.now();
    if (msg !== this.posPend) { this.posPend = msg; this.posDesde = now; return; }
    if (msg === this.posDicho || now - this.posDesde < 700 || now - (this.posDichoAt || 0) < 3000) return;
    this.posDicho = msg; this.posDichoAt = now;
    Voice.say(msg);
  },

  veil(msg, sub = '', progress) {
    const v = $('veil');
    if (!msg) { v.hidden = true; return; }
    v.hidden = false;
    $('veil-count').hidden = true;
    $('veil-msg').textContent = msg;
    $('veil-sub').textContent = sub || '';
    const has = progress != null && isFinite(progress);
    $('veil-progress').hidden = progress === undefined;
    $('veil-bar').style.width = has ? `${Math.round(clamp(progress, 0, 1) * 100)}%` : '30%';
  },

  veilCount(n, msg) {
    const v = $('veil');
    v.hidden = false;
    $('veil-count').hidden = false; $('veil-count').textContent = String(n);
    $('veil-msg').textContent = msg; $('veil-sub').textContent = ''; $('veil-progress').hidden = true;
  },

  /* ---------------- término ---------------- */

  /** La prueba nunca partió de verdad (el reloj de la plancha no corrió, o un video sin posición inicial): vuelve a la vista previa. */
  notStarted(title = 'No encontré la posición', detail = null) {
    this.dejarDeVigilar();
    if (this.mode === 'video') this.haltVideo();
    this.phase = 'preview';
    this.analyzer = createAnalyzer(this.test, opcionesAnalizador(this.test));
    this.st = null;
    $('btn-start').hidden = false; $('btn-stop').hidden = true;
    $('btn-flip').hidden = this.mode !== 'live';
    $('replog').innerHTML = '';
    this.setHudIdle();
    this.cue({ level: 'bad', msg: title });
    this.setPos(false, (detail || (this.mode === 'video'
      ? 'Revisa que el video te muestre de lado y de cuerpo entero, y vuelve a intentarlo.'
      : 'Ponte de lado y de cuerpo entero frente a la cámara, y vuelve a iniciar.')) + ' No se guardó ningún resultado.');
    Voice.say(title, true);
  },

  /** Se cortó la cámara (otra app la tomó, el sistema la interrumpió…). */
  cameraLost() {
    if (this.mode !== 'live' || this.phase === 'ended' || this.phase === 'idle') return;
    if (this.phase === 'active') {
      const st = this.analyzer.stop(performance.now(), 'not_visible');
      this.finish(st, 'not_visible');
      return;
    }
    this.running = false;
    this.phase = 'preview';
    $('btn-start').hidden = false; $('btn-stop').hidden = true; $('btn-start').disabled = true;
    this.veil('La cámara se detuvo', 'Otra app pudo haber tomado la cámara. Cierra la prueba y vuelve a abrirla.');
  },

  finish(st, reason) {
    if (this.phase === 'ended') return;
    if (sostenida(this.test) && !(st?.value > 0)) { this.notStarted(); return; }
    // Flexiones/sentadillas: una prueba sin ninguna repetición juzgada (cancelada, o nadie se movió) no es un resultado.
    if (!sostenida(this.test) && !(st?.log?.length > 0)) { this.notStarted('No registré repeticiones'); return; }
    this.phase = 'ended';
    this.running = false;
    this.dejarDeVigilar();
    WakeLock.off();
    try { $('video').pause(); } catch { /* ignore */ }
    const endReason = reason || st?.endReason || 'manual';
    Voice.say(sostenida(this.test) ? `Fin. ${Math.floor(st.value || 0)} segundos` : `Fin. ${st.value || 0} válidas`, true);
    Sound.beep(523, 0.3, 0.15);
    const value = sostenida(this.test) ? Math.round((st.value || 0) * 10) / 10 : (st.value || 0);
    const result = { value, invalid: st.invalid || 0, endReason, mode: this.mode, date: new Date().toISOString(), log: (st.log || []).slice(0, 200),
      calidad: this.jitter?.resumen() || null,
      captura: this.capturaAhora(),
      rendimiento: this.rendimiento(),
      sinVer: Number.isFinite(st.sinVer) ? st.sinVer : null,
      reglas: REGLAS,
      profile: { age: S.profile.age, sex: S.profile.sex } };
    const dom = S.dominio;
    if (dom) {
      // Prueba de dominio: no es una evaluación (no va al historial ni a los baremos). La demostración no cuenta.
      const logrado = value >= dom.meta && this.mode !== 'demo';
      if (logrado) {
        const d = Est.arbol.leer();
        if (!d.has(dom.id)) { Est.arbol.guardar(Ar.alternar(dom.id, d)); pedirSync(); }
      }
      result.dominio = { ...dom, logrado };
    } else if (this.mode !== 'demo') {
      S.history = Hist.pushResult(S.history, this.test, result, TODAS);
      S.results = Hist.latestMap(S.history, TODAS);
      Est.guardar();
      pedirSync();
    }
    S.last = { test: this.test, result, rec: this.rec, demo: this.mode === 'demo', video: null };
    const ultimo = S.last;
    this.stopGrab().then((v) => { if (v && S.last === ultimo) { ultimo.video = v; if (S.screen === 'result') renderGuardar(); } });
    const test = this.test;
    const sid = this.sid;
    setTimeout(() => { if (sid === this.sid && S.screen === 'run') { show('result'); renderResult(test); } }, 350);
  },
};

const BLANK_LM = Object.freeze(Array.from({ length: 33 }, () => Object.freeze({ x: 0.5, y: 0.5, z: 0, visibility: 0 })));
/** Articulaciones de un cuadro en que no se detectó a nadie (todas invisibles). */
function blankJoints(t) { return toJoints({ t, lm: BLANK_LM, world: null, aspect: 1 }); }

function pickSide(frame) {
  const L = [11, 13, 15, 23, 25, 27], R = [12, 14, 16, 24, 26, 28];
  const vis = (ids) => ids.reduce((a, i) => a + (frame.lm[i]?.visibility ?? 0), 0);
  return vis(L) >= vis(R) ? 'l' : 'r';
}


/** Sesiones de demostración: personas sintéticas haciendo cada prueba (prueba todo el flujo sin cámara). */
function buildDemo(test, sex) {
  const opts = test === 'pushup' ? { reps: 15, invalidAt: [13, 14], kind: 'sag', sex, seed: 7, fps: 30, noise: 0.003, fatigueEnd: true }
    : test === 'squat' ? { reps: 16, invalidAt: [14, 15], kind: 'shallow', sex, seed: 11, fps: 30, noise: 0.003 }
      // Barra: las sesiones de demostración que propuso José (las revisa test/barra-conteo.test.mjs).
      : test === 'pullup' ? { reps: 8, kinds: { 3: 'kip' }, release: true, seed: 3, fps: 30, noise: 0.003 }
      : test === 'dip' ? { reps: 11, kinds: { 4: 'no_lockout', 9: 'shallow', 10: 'shallow' }, seed: 9, fps: 30, noise: 0.003 }
      // Puente: una bajada leve que se corrige (una más honda pasaría el corte de 10° y terminaría la prueba).
      : test === 'wallpush' || test === 'inclinepush' || test === 'row' ? { reps: 14, invalidAt: [12, 13], kind: 'shallow', seed: 7, fps: 30, noise: 0.003 }
      : test === 'benchdip' ? { reps: 11, invalidAt: [9, 10], kind: 'shallow', seed: 9, fps: 30, noise: 0.003 }
      : test === 'hang' ? { seconds: 40, releaseAt: 38, seed: 3, fps: 30, noise: 0.003 }
      : test === 'glutebridge' ? { seconds: 48, sagAt: [{ t: 20, dur: 2.5, depth: 0.04, recover: true }], collapseAt: 46, seed: 5, fps: 30, noise: 0.002 }
      : test === 'bridge' ? { seconds: 48, sagAt: [{ t: 20, dur: 2.5, depth: 0.04, recover: true }], collapseAt: 46, seed: 5, fps: 30, noise: 0.002 }
      : { seconds: 48, sagAt: [{ t: 20, dur: 2.5, depth: 0.12, recover: true }], collapseAt: 46, sex, seed: 5, fps: 30, noise: 0.002 };
  const s = synthSession(test, opts);
  // Caja que encierra todo el movimiento (unidades de imagen corregidas por aspecto) para encuadrar en pantalla.
  const box = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity };
  for (const f of s.frames) {
    for (let i = 0; i < f.lm.length; i++) {
      if (i > 0 && i < 11) continue;
      const x = f.lm[i].x * f.aspect, y = f.lm[i].y;
      if (x < box.x0) box.x0 = x; if (x > box.x1) box.x1 = x;
      if (y < box.y0) box.y0 = y; if (y > box.y1) box.y1 = y;
    }
  }
  return { frames: s.frames, meta: s.meta, cursor: 0, box };
}

export { Runner, conectarCorredor, buildDemo, pickSide, blankJoints, REGLAS };
