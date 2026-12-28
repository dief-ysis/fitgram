// FitGram v0 — la app: pantallas, cámara, MediaPipe Pose Landmarker, corredor de pruebas, resultados.
// build.mjs junta los módulos en un solo archivo; estos import se reescriben al construir.
import { NORMS, classifyPushups, classifySquats, classifyPlank, classifyPullups, classifyDips, fitnessProfile } from './norms.mjs';
import { datosTelarana, svgTelarana } from './telarana.mjs';
import { H36M, View3D } from './skeleton.mjs';
import * as Hist from './history.mjs';
import * as Val from './validation.mjs';
import * as Cal from './calidad.mjs';
import { createTiltEstimator } from './orientation.mjs';
import { Sensors } from './sensors.mjs';
import { esqueletoParaCompartir, visor3dHtml, elegirFormatoVideo, nombreArchivo } from './compartir.mjs';
import { cameraErrorMessage } from './camara-errores.mjs';
import { URLS, Engine } from './motor.mjs';
import { ORDER, BARRA, TODAS, COLORS, TESTS, END_TEXT, sostenida } from './pruebas.mjs';
import { $, esc, num, mmss, clamp, sexLabel } from './utiles.mjs';
import { Voice, Sound, WakeLock } from './sonido.mjs';
import { esTelefono, waitFor, openCameraStream } from './camara.mjs';
import { Game, conectarJuego, diasJugados } from './modo-juego.mjs';
import { estadoDelDia, avisoEvaluacion, fechaLocal } from './racha.mjs';
import * as Ar from './arbol.mjs';
import { Arbol, conectarArbol } from './arbol-pantalla.mjs';
import { crearAlmacen } from './infra/almacen.mjs';
import { crearCliente } from './infra/servidor.mjs';
import { crearEstado } from './aplicacion/estado.mjs';
import { crearCuenta } from './aplicacion/cuenta.mjs';
import { Runner, conectarCorredor } from './ui/corredor.mjs';
import { conectarCuenta, bindCuenta, pedirSync, cancelarSync } from './ui/cuenta-pantalla.mjs';
import { conectarValidacion, bindValid, loadValid, saveValid, renderValid, openValid, downloadText, stamp } from './validacion-pantalla.mjs';
import { AGE_RANGE, coversAge } from './norms.mjs';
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

// El estado y su guardado viven en aplicacion/estado.mjs; la cuenta, en aplicacion/cuenta.mjs. Aquí solo se arman
// con los adaptadores reales (localStorage, fetch).
const almacen = crearAlmacen();
const Est = crearEstado(almacen, TODAS);
const S = Est.S;
S.valid = loadValid(); // mediciones del modo validación, en su propia llave
const Cuenta = crearCuenta(almacen, crearCliente);

/* ------------------------------------------------------------------ clasificación */

function classify(test, value, profile = S.profile) {
  const { age, sex } = profile;
  if (test === 'pushup') return classifyPushups({ age, sex, reps: value });
  if (test === 'squat') return classifySquats({ age, sex, reps: value });
  if (test === 'pullup') return classifyPullups({ age, sex, reps: value });
  if (test === 'dip') return classifyDips({ age, sex, reps: value });
  if (test === 'plank') return classifyPlank({ age, sex, seconds: value });
  return null;   // plancha lateral y puente: sin baremo por edad y sexo
}


function normsFor(test) {
  const n = NORMS?.[test] || NORMS?.tests?.[test] || {};
  const notes = n.protocol || n.protocolNotes || n.notes || n.protocol_notes || [];
  const caveat = n.caveat || n.caveats || '';
  return { notes: Array.isArray(notes) ? notes : [String(notes)], caveat: Array.isArray(caveat) ? caveat.join(' ') : caveat };
}

/* ------------------------------------------------------------------ navegación */

const SCREENS = ['onb', 'hoy', 'hub', 'intro', 'run', 'result', 'profile', 'valid', 'game', 'arbol'];

function show(name) {
  if (S.screen === 'run' && name !== 'run') Runner.teardown();
  S.screen = name;
  document.body.classList.toggle('run-mode', name === 'run');
  if (name !== 'game') document.body.classList.remove('jugando');
  for (const s of SCREENS) $(`scr-${s}`).hidden = s !== name;
  const inApp = name !== 'onb' && name !== 'run';
  $('tabs').hidden = !inApp;
  for (const b of $('tabs').querySelectorAll('button')) {
    // Cada pantalla marca la pestaña a la que pertenece (el juego, la de donde se abrió).
    const de = { intro: S.dominio ? 'arbol' : 'hub', result: S.dominio ? 'arbol' : 'hub', run: 'hub', game: S.volverA || 'hoy' }[name] ?? name;
    const cur = b.dataset.tab === de;
    if (cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  const t = S.test ? TESTS[S.test] : null;
  $('stand-bar').hidden = !S.stand || name === 'run';
  $('head-right').textContent = name === 'onb' ? (S.stand ? 'Modo stand' : `${AGE_RANGE.min} a ${AGE_RANGE.max} años`)
    : (name === 'intro' || name === 'run' || name === 'result') && t ? numeroPrueba(t) : profileTag();
  window.scrollTo(0, 0);
  if (name === 'hoy') renderHoy();
  if (name === 'hub') renderHub();
  if (name === 'arbol') Arbol.render();
  if (name === 'hoy' || name === 'arbol') S.volverA = name;
  if (name === 'profile') renderProfile();
  if (name === 'valid') renderValid();
  if (name !== 'game') Game.teardown();
}

function profileTag() {
  const p = S.profile;
  return p.age && p.sex ? `${p.age} años · ${sexLabel(p.sex)}` : '';
}

/* ------------------------------------------------------------------ bienvenida */

function renderOnb() {
  const ages = $('age-pills');
  ages.innerHTML = '';
  // El rango sale de un solo lugar (AGE_RANGE en norms.mjs): botones y textos lo leen de ahí.
  for (const el of document.querySelectorAll('.age-range')) el.textContent = `${AGE_RANGE.min} a ${AGE_RANGE.max}`;
  for (let a = AGE_RANGE.min; a <= AGE_RANGE.max; a++) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pill'; b.textContent = String(a);
    b.setAttribute('aria-pressed', String(S.profile.age === a));
    b.addEventListener('click', () => { S.profile.age = a; renderOnb(); });
    ages.appendChild(b);
  }
  const sexes = $('sex-pills');
  sexes.innerHTML = '';
  for (const [k, l] of [['F', 'Mujer'], ['M', 'Hombre']]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pill'; b.textContent = l;
    b.setAttribute('aria-pressed', String(S.profile.sex === k));
    b.addEventListener('click', () => { S.profile.sex = k; renderOnb(); });
    sexes.appendChild(b);
  }
  // Bienvenida: solo la primera vez (HU-05). Después vive en Ajustes.
  $('onb-welcome').hidden = !!S.settings.welcomed || S.stand;
  $('onb-other').hidden = !S.stand;
  if (S.stand) {
    const inp = $('onb-age-num');
    const fuera = S.profile.age != null && !coversAge(S.profile.age);
    if (document.activeElement !== inp) inp.value = fuera ? String(S.profile.age) : '';
  }
  const ok = !!(S.profile.age && S.profile.sex);
  $('btn-onb').disabled = !ok;
  $('onb-hint').textContent = !S.profile.age ? 'Elige tu edad.'
    : !S.profile.sex ? 'Elige tu sexo para usar la tabla correcta.'
      : !coversAge(S.profile.age) ? `Fuera de ${AGE_RANGE.min} a ${AGE_RANGE.max} años no hay tabla: vas a ver el conteo, no la categoría.`
        : '';
}

/* ------------------------------------------------------------------ hub */

function nextPending() { return ORDER.find((t) => !S.results[t]) || null; }

function resultText(test, value) {
  return TESTS[test].unit === 's' ? `${mmss(value)}` : `${value} rep`;
}

/** «Prueba 02 de 03» para la evaluación base; las de barra son opcionales y van aparte: «Con barra · opcional». */
function numeroPrueba(t) {
  return t.equipment ? 'Con barra · opcional' : `Prueba ${t.n} de 03`;
}

/** Tarjeta de una prueba en la pantalla de evaluación (con su último resultado, si hay). */
function tarjetaPrueba(id, next) {
    const t = TESTS[id], r = S.results[id];
    let cls = null;
    if (r) { try { cls = classify(id, r.value, r.profile || S.profile); } catch { cls = null; } }
    if (cls && !cls.category) cls = null;   // fondos en mujeres: sin baremo publicado
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'card test-card' + (id === next ? ' next' : '');
    b.innerHTML = `<span class="test-n">${t.n}</span>
      <span style="display:flex;flex-direction:column;gap:2px;min-width:0"><span class="test-name">${esc(t.name)}</span><span class="test-q">${esc(t.measures)}</span></span>
      <span class="test-status">${r ? `<span class="test-val">${esc(resultText(id, r.value))}</span>${cls ? `<span class="chip cat">${esc(cls.category.label)}</span>` : ''}${deltaChip(id)}` : `<span class="test-val muted" style="font-size:18px">${t.equipment ? esc(t.equipment) : 'Pendiente'}</span>`}</span>`;
    b.setAttribute('aria-label', `${t.name}: ${r ? resultText(id, r.value) + (cls ? ', ' + cls.category.label : '') + deltaAria(id) : 'pendiente'}`);
    b.addEventListener('click', () => openIntro(id));
    return b;
}

function renderHub() {
  const list = $('test-list');
  list.innerHTML = '';
  const next = nextPending();
  for (const id of ORDER) list.appendChild(tarjetaPrueba(id, next));
  const barra = $('test-list-barra');
  barra.innerHTML = '';
  for (const id of BARRA) barra.appendChild(tarjetaPrueba(id, null));
  const done = ORDER.filter((t) => S.results[t]).length;
  $('hub-title').textContent = done === 3 ? 'Tu evaluación · completa' : 'Tu evaluación';
  const aviso = avisoEvaluacion(done ? Hist.dueInfo(S.history, ORDER) : null);
  $('hub-eval').textContent = aviso.texto;
  $('hub-eval').classList.toggle('toca', aviso.toca && done > 0);
  const sinTabla = S.profile.age != null && !coversAge(S.profile.age);
  $('hub-sub').textContent = `${profileTag()}. ${sinTabla ? `Fuera de ${AGE_RANGE.min} a ${AGE_RANGE.max} años: verás el conteo, no la categoría.` : hasDemoData() ? 'Estás viendo datos de demostración.' : done === 3 ? 'Puedes repetir cualquier prueba cuando quieras.' : '3 pruebas. Descansa lo que necesites entre una y otra.'}`;
  const btn = $('btn-hub');
  btn.textContent = next ? `${done ? 'Continuar' : 'Comenzar'} · ${TESTS[next].short}` : 'Ver mi estado de forma';
  btn.onclick = () => (next ? openIntro(next) : show('profile'));
}

/** Pestaña Hoy: lo del día (juego y racha), el próximo paso del árbol y si toca evaluarse. */
function renderHoy() {
  const dia = estadoDelDia(diasJugados(), fechaLocal());
  $('hoy-titulo').textContent = dia.titulo;
  $('hoy-detalle').textContent = dia.detalle;
  const dom = Est.arbol.leer(), arb = Ar.resumen(dom);
  // El próximo ejercicio por dominar: el primero disponible de la rama que se estaba mirando, si no de cualquiera.
  const ramas = [Arbol.rama, ...Object.keys(Ar.RAMAS).filter((r) => r !== Arbol.rama)];
  let sig = null;
  for (const r of ramas) { sig = Ar.nodosDeRama(r).find((n) => Ar.estado(n.id, dom) === 'disponible'); if (sig) break; }
  $('hoy-reto-titulo').textContent = sig ? `Siguiente: ${sig.nombre}` : 'Tu árbol de habilidades';
  $('hoy-arbol').textContent = `${sig?.meta ? `Meta: ${sig.meta}. ` : ''}Llevas ${arb.hechos} de ${arb.total} ejercicios dominados.`;
  const done = ORDER.filter((t) => S.results[t]).length;
  const aviso = avisoEvaluacion(done ? Hist.dueInfo(S.history, ORDER) : null);
  $('hoy-eval').textContent = done ? aviso.texto : 'Todavía no te evalúas. Son 3 pruebas, unos 10 minutos.';
  $('btn-hoy-eval').classList.toggle('toca', aviso.toca && done > 0);
  $('hub-hoy-sub').textContent = dia.jugoHoy ? 'Ya entrenaste hoy.' : 'Entrena unos minutos con el juego. La evaluación es cada cierto tiempo.';
  // El juego es un prototipo: se puede ocultar desde Ajustes (por ejemplo, para el pitch) sin publicar otra versión.
  $('btn-open-game').hidden = !S.settings.mostrarJuego;
  $('btn-entrenar-juego').hidden = !S.settings.mostrarJuego;
}

/* ------------------------------------------------------------------ introducción */

function placementSVG(test) {
  // Flexiones y plancha: vista desde arriba. De costado, el teléfono quedaba
  // alineado con los pies y parecía que la cámara miraba a la persona desde atrás.
  if (['pullup', 'dip', 'hang'].includes(test)) return placementBarraSVG(test);
  if (test !== 'squat' && test !== 'wallpush') return placementTopSVG(test);
  // Sentadillas: vista de costado, teléfono en el suelo a la izquierda.
  const person = `<circle cx="262" cy="26" r="8"/><path d="M262 34 L262 68 M262 42 L284 42 M262 68 L264 86 L262 104 L274 104 M262 68 L258 86 L256 104 L268 104"/>`; // de pie, de perfil, brazos al frente
  const phone = TESTS[test].landscape
    ? '<rect x="14" y="90" width="26" height="14" fill="none" stroke="currentColor" stroke-width="1.5"/>'
    : '<rect x="22" y="78" width="12" height="26" fill="none" stroke="currentColor" stroke-width="1.5"/>';
  return `<svg viewBox="0 0 326 124" role="img" aria-label="Teléfono ${TESTS[test].landscape ? 'en horizontal' : 'en vertical'} en el suelo, a unos 2,5 a 3 metros, viéndote de lado">
    <line x1="0" y1="104" x2="326" y2="104" stroke="currentColor" stroke-width="1"/>
    ${phone}
    <path d="M34 86 L300 0 M34 98 L292 106" fill="none" stroke="var(--accent)" stroke-width="1" stroke-dasharray="4 4"/>
    <g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${person}</g>
    <path d="M34 116 L262 116 M34 112 L34 120 M262 112 L262 120" stroke="var(--muted)" stroke-width="1"/>
    <text x="148" y="112" text-anchor="middle" style="font:600 13px var(--font-cd);fill:currentColor">2,5–3 m</text>
  </svg>`;
}

/**
 * Pruebas con barra: vista de costado, teléfono en vertical a la altura de la cintura (sobre un apoyo), a 2,5–3 m.
 * Dominadas: colgado de la barra fija. Fondos: en el apoyo de las paralelas.
 */
function placementBarraSVG(test) {
  const persona = test !== 'dip'
    // barra fija con sus postes y la persona colgada, brazos estirados arriba
    ? `<path d="M226 8 L300 8 M232 8 L232 104 M294 8 L294 104" stroke-width="1.4"/>
       <circle cx="263" cy="30" r="7"/><path d="M257 8 L259 26 M269 8 L267 26 M263 37 L263 70 M263 70 L265 88 L263 100"/>`
    // paralelas con sus patas y la persona apoyada, brazos estirados abajo, rodillas dobladas
    : `<path d="M222 58 L304 58 M230 58 L230 104 M296 58 L296 104" stroke-width="1.4"/>
       <circle cx="263" cy="22" r="7"/><path d="M263 29 L263 62 M263 36 L259 58 M263 36 L267 58 M263 62 L256 80 L244 86"/>`;
  return `<svg viewBox="0 0 326 124" role="img" aria-label="Teléfono en vertical a la altura de la cintura, a unos 2,5 a 3 metros, viéndote de lado ${test === 'pullup' ? 'colgado de la barra' : 'en las paralelas'}">
    <line x1="0" y1="104" x2="326" y2="104" stroke="currentColor" stroke-width="1"/>
    <path d="M24 104 L24 66 M14 104 L34 104" stroke="var(--muted)" stroke-width="1.5"/>
    <rect x="18" y="48" width="12" height="20" fill="none" stroke="currentColor" stroke-width="1.5"/>
    <path d="M30 54 L222 0 M30 62 L222 108" fill="none" stroke="var(--accent)" stroke-width="1" stroke-dasharray="4 4"/>
    <g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${persona}</g>
    <path d="M24 116 L263 116 M24 112 L24 120 M263 112 L263 120" stroke="var(--muted)" stroke-width="1"/>
    <text x="144" y="112" text-anchor="middle" style="font:600 13px var(--font-cd);fill:currentColor">2,5–3 m</text>
  </svg>`;
}

function placementTopSVG(test) {
  // Vista desde arriba: la persona acostada a lo largo, el teléfono al costado,
  // mirándola de lado. Cabeza a la derecha, pies a la izquierda.
  const arms = test === 'pushup'
    ? 'M236 40 L236 26 M236 40 L236 54' // brazos extendidos: manos bajo los hombros
    : 'M234 40 L234 28 L252 28 M234 40 L234 52 L252 52'; // antebrazos apoyados hacia adelante
  return `<svg viewBox="0 0 326 124" role="img" aria-label="Vista desde arriba: teléfono en horizontal en el suelo, a unos 2,5 a 3 metros, al costado de tu cuerpo, viéndote de lado">
    <text x="0" y="12" style="font:600 11px var(--font-cd);fill:var(--muted);letter-spacing:.08em">VISTA DESDE ARRIBA</text>
    <path d="M196 102 L150 30 M214 102 L280 30" fill="none" stroke="var(--accent)" stroke-width="1" stroke-dasharray="4 4"/>
    <g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="256" cy="40" r="8"/>
      <path d="M248 40 L172 40 M172 40 L160 34 M172 40 L160 46 ${arms}"/>
    </g>
    <rect x="192" y="102" width="26" height="12" fill="none" stroke="currentColor" stroke-width="1.5"/>
    <path d="M120 40 L120 108 M116 40 L124 40 M116 108 L124 108" stroke="var(--muted)" stroke-width="1"/>
    <text x="112" y="78" text-anchor="end" style="font:600 13px var(--font-cd);fill:currentColor">2,5–3 m</text>
  </svg>`;
}

function openIntro(test, dominio = null) {
  S.test = test;
  // Prueba de dominio del árbol: la misma prueba con la cámara, pero con la meta del ejercicio y sin baremos.
  S.dominio = dominio;
  const t = TESTS[test];
  $('intro-kicker').textContent = `${numeroPrueba(t)} · ${t.measures}`;
  $('intro-title').textContent = t.name;
  const variant = test === 'pushup' ? (S.profile.sex === 'F' ? ' Según el protocolo CSEP, en mujeres se hace con apoyo de rodillas.' : ' Según el protocolo CSEP, en hombres se hace desde la punta de los pies.') : '';
  $('intro-sub').textContent = (sostenida(test) ? 'Cuenta los segundos que mantienes la posición correcta.' : 'Cuenta solo las repeticiones completas y con buena técnica.') + variant;
  $('intro-diagram').innerHTML = placementSVG(test);
  $('intro-setup').innerHTML = t.setup.map((s, i) => `<li><span class="k">${String(i + 1).padStart(2, '0')}</span><span>${esc(s)}</span></li>`).join('');
  const { notes } = normsFor(test);
  $('intro-proto').innerHTML = notes.map((s) => `<li><span class="k" aria-hidden="true">·</span><span>${esc(s)}</span></li>`).join('');
  $('intro-proto-lbl').textContent = `Protocolo · ${sourceOf(test).short}`;
  $('intro-measure').textContent = t.measure;
  $('mode-hint').textContent = '';
  if (dominio) {
    $('intro-kicker').textContent = 'Árbol de habilidades · prueba de dominio';
    $('intro-title').textContent = dominio.nombre;
    $('intro-sub').textContent = `${textoMeta(dominio)} Si llegas, queda dominado y se desbloquea lo que sigue. No entra en tu evaluación.`;
    if (t.protocolo) {
      $('intro-proto').innerHTML = t.protocolo.map((x) => `<li><span class="k" aria-hidden="true">·</span><span>${esc(x)}</span></li>`).join('');
      $('intro-proto-lbl').textContent = `Protocolo · ${t.fuente}`;
    }
  }
  show('intro');
}

/** «Meta: 10 repeticiones válidas en una sesión.» (⚖️ las metas las define José, en nucleo/src/arbol.rs). */
function textoMeta(d) {
  return d.unidad === 's' ? `Meta: ${d.meta} segundos seguidos con buena técnica.` : `Meta: ${d.meta} repeticiones válidas en una sesión.`;
}

/** Abre la prueba de dominio de un ejercicio del árbol. */
function probarDominio(n) {
  const meta = S.profile.sex === 'F' && n.prueba.metaF ? n.prueba.metaF : n.prueba.meta;
  openIntro(n.prueba.test, { id: n.id, nombre: n.nombre, ...n.prueba, meta });
}

/** Opciones del analizador: en el árbol la flexión es siempre desde los pies (las otras variantes son otros ejercicios del árbol). */
function opcionesAnalizador(test) {
  return S.dominio && test === 'pushup' ? { variant: 'toes' } : { sex: S.profile.sex };
}

function sourceOf(test) {
  try { return classify(test, 0).source; } catch { return { short: '', apa: '', url: '' }; }
}

/* ------------------------------------------------------------------ resultado */

/** Resultado de una prueba de dominio: la meta del ejercicio en vez de la tabla de baremos. */
function renderDominio(r) {
  const d = r.dominio, demo = !!S.last?.demo;
  $('res-kicker').textContent = `Árbol de habilidades · ${d.nombre}${demo ? ' · demostración' : ''}`;
  $('res-title').textContent = d.logrado ? '¡Lo dominas!' : demo ? 'Resultado de la demostración' : 'Todavía no';
  $('res-cat').textContent = d.logrado ? 'Dominado' : '';
  $('res-meter').innerHTML = '';
  $('res-delta').innerHTML = '';
  const falta = Math.max(0, Math.ceil((d.meta - r.value) * 10) / 10);
  $('res-next').textContent = d.logrado
    ? 'Quedó marcado en tu árbol y se desbloquea lo que sigue.'
    : demo ? 'La demostración no marca ejercicios en tu árbol.'
      : `${textoMeta(d)} Te faltaron ${d.unidad === 's' ? `${num(falta, 0)} s` : `${falta} ${falta === 1 ? 'repetición' : 'repeticiones'}`}. Descansa y vuelve a intentarlo.`;
  $('res-table-card').hidden = true;
  const bn = $('btn-res-next');
  bn.textContent = 'Volver a Entrenar';
  bn.onclick = () => show('arbol');
  $('btn-res-retry').onclick = () => openIntro(S.test, { ...d, logrado: undefined });
}

let Review = null;

function renderResult(test) {
  const L = S.last;
  const t = TESTS[test];
  const r = L?.result || S.results[test];
  if (!r) { show('hub'); return; }
  // El perfil con el que se midió, no el de ahora: «Cambiar edad o sexo» en
  // Ajustes no puede reescribir con qué tabla se comparó una medición vieja.
  const perfil = r.profile || S.profile;
  let cls = null, sinBaremo = null;
  try { cls = classify(test, r.value, perfil); } catch (e) { console.warn(e); }
  // Fondos en mujeres: no hay baremo publicado; se guarda la marca, pero no se inventa una categoría.
  if (cls && !cls.category) { sinBaremo = cls.references?.[0]?.text || null; cls = null; }
  $('res-kicker').textContent = `Prueba ${t.n} · ${t.name}${L?.demo ? ' · demostración' : ''}`;
  $('res-title').textContent = L?.demo ? 'Resultado de la demostración' : 'Tu resultado';
  const shortPlank = t.unit === 's' && r.value < 60;
  $('res-value').textContent = t.unit === 's' ? (shortPlank ? num(r.value, 1) : mmss(r.value)) : String(r.value);
  $('res-unit').textContent = t.unit === 's' ? (shortPlank ? 's' : 'min') : t.unitLong;
  $('res-cat').textContent = cls ? cls.category.label : '';
  $('res-meter').innerHTML = cls ? Array.from({ length: cls.category.of }, (_, i) => `<i class="${i <= cls.category.index ? 'on' : ''}"></i>`).join('') : '';
  const endTxt = typeof END_TEXT[r.endReason] === 'object' ? END_TEXT[r.endReason][test] : END_TEXT[r.endReason] || r.endReason;
  const detail = t.unit === 's'
    ? `${num(r.value, 1)} s en posición. ${cls?.percentile != null ? `Percentil ${cls.percentile} entre universitarios de tu sexo.` : ''} Terminó porque ${endTxt}.`
    : `${r.invalid} no válidas. Terminó porque ${endTxt}.`;
  const rd = r.rendimiento;
  $('res-detail').textContent = detail
    + (S.settings.calidad && r.calidad
      ? ` Estabilidad de la detección: ${String(r.calidad.temblor).replace('.', ',')} (${r.calidad.nivel}).`
      : '')
    + (S.settings.calidad && rd?.fps != null
      ? ` Rendimiento: ${num(rd.fps, 1)} cuadros por segundo, el detector tarda ${rd.msDeteccion} ms (${rd.msP95} ms en los cuadros más lentos), modelo ${rd.modelo === 'lite' ? 'rápido' : 'preciso'}.${rd.fps < 15 && !rd.video ? ' Bajo 15 cuadros por segundo: prueba el modelo «Rápido» en Ajustes.' : ''}`
      : '');
  $('res-next').textContent = cls ? (cls.next ? `Te faltan ${t.unit === 's' ? num(cls.next.needed, 0) + ' s' : cls.next.needed + (cls.next.needed === 1 ? ' repetición' : ' repeticiones')} para llegar a «${cls.next.label}».` : 'Estás en la categoría más alta de la tabla.') : '';

  $('res-table-card').hidden = false;
  renderDelta($('res-delta'), test, { demo: !!L?.demo });

  if (cls) {
    // La etiqueta tiene que describir la tabla que se usó de verdad. Con
    // S.profile decía «mujeres · con apoyo de rodillas» sobre una medición
    // clasificada con la tabla de hombres, y en flexiones no es un matiz: el
    // protocolo de CSEP es físicamente otro ejercicio.
    const variant = test === 'pushup' ? (perfil.sex === 'F' ? ' · con apoyo de rodillas' : ' · desde los pies') : '';
    const bandLabel = test === 'plank' ? 'universitarios' : cls.band;
    $('res-table-lbl').textContent = `Baremo ${cls.source.short} · ${perfil.sex === 'F' ? 'mujeres' : 'hombres'} ${bandLabel}${variant}`;
    const rows = [...cls.table].reverse();
    $('res-table').innerHTML = `<thead><tr><th>Categoría</th><th style="text-align:right">${t.unit === 's' ? 'Tiempo' : 'Repeticiones'}</th></tr></thead><tbody>${rows.map((row) => `<tr class="${row.key === cls.category.key ? 'hit' : ''}"><td>${esc(row.label)}${row.key === cls.category.key ? ' · tú' : ''}</td><td class="r">${esc(row.text)}</td></tr>`).join('')}</tbody>`;
    const flags = [];
    if (cls.flags?.includes('unverified_cut')) flags.push('Este corte de la banda 15–19 no se confirmó en una fuente primaria; conviene verificarlo en las ACSM\'s Guidelines.');
    if (cls.flags?.includes('questionable_source')) flags.push(normsFor('squat').caveat || 'La tabla de ACE coincide con un baremo de abdominales; úsala como referencia práctica.');
    if (cls.flags?.includes('extrapolated')) flags.push('Tu tiempo está fuera del rango P10–P90 del estudio; el percentil es una estimación.');
    if (test === 'plank' || test === 'pullup' || test === 'dip') flags.push(normsFor(test).caveat);
    for (const ref of cls.references || []) flags.push(`${ref.label}: ${ref.text}`);
    if (cls.flags?.includes('age_outside_sample')) flags.push('Tu edad queda fuera de la muestra del estándar de China (estudiantes universitarios); úsalo como referencia.');
    if (L?.demo) flags.push('Esto es una demostración con una persona simulada: no se guarda en tu perfil.');
    $('res-flags').innerHTML = flags.filter(Boolean).map((f) => `<div class="flag">${esc(f)}</div>`).join('');
    $('res-src').innerHTML = `${esc(cls.source.apa)} ${cls.source.url ? `<a href="${esc(cls.source.url)}" target="_blank" rel="noopener">${esc(cls.source.url)}</a>` : ''}`;
  } else {
    // Sin clasificación hay que decir por qué, en vez de dejar la tarjeta en blanco.
    $('res-table').innerHTML = '';
    $('res-src').innerHTML = '';
    $('res-table-lbl').textContent = 'Sin tabla de referencia';
    const porque = sinBaremo || (!coversAge(perfil.age)
      ? `Los baremos de esta versión van de ${AGE_RANGE.min} a ${AGE_RANGE.max} años, y la edad registrada es ${perfil.age ?? '—'}. FitGram contó las repeticiones válidas y corrigió la técnica, pero no puede decir en qué nivel estás: inventar una categoría con una tabla de otra población sería un número falso.`
      : 'No se pudo clasificar este resultado con las tablas disponibles.');
    $('res-flags').innerHTML = `<div class="flag">${esc(porque)}</div>`;
  }

  // Si no se pudo confiar en la detección, eso va primero: cambia cómo hay que
  // leer el número, incluso antes que la tabla con la que se comparó.
  const avisoSinVer = Cal.sinVerTexto(test, r.sinVer, r.endReason);
  if (avisoSinVer) $('res-flags').insertAdjacentHTML('afterbegin', `<div class="flag">${esc(avisoSinVer)}</div>`);
  const avisoCal = Cal.RESULTADO[r.calidad?.nivel];
  if (avisoCal) $('res-flags').insertAdjacentHTML('afterbegin', `<div class="flag">${esc(avisoCal)}</div>`);
  // La inclinación del teléfono: si se movió, va arriba de todo (HU-22); si
  // estaba ladeada, se dice cuánto y si se corrigió, para leer bien el número.
  const cap = r.captura;
  if (cap && !L?.demo) {
    const g = Number.isFinite(cap.roll) ? Math.round(Math.abs(cap.roll)) : null;
    const fuente = cap.fuente === 'sensor' ? 'con los sensores' : cap.fuente === 'image' ? 'con tu postura' : '';
    let txt = '';
    if (g != null && g > 2) txt = cap.corregida
      ? `El teléfono estaba inclinado ${g}° (medido ${fuente}) y se corrigió antes de contar.`
      : `El teléfono estaba inclinado ${g}° y no se corrigió: el conteo puede estar afectado.`;
    if (txt) $('res-flags').insertAdjacentHTML('afterbegin', `<div class="flag">${esc(txt)}</div>`);
    if (cap.movido) $('res-flags').insertAdjacentHTML('afterbegin', `<div class="flag">El teléfono se movió durante la prueba. Si el conteo no te calza, repítela sin tocarlo.</div>`);
  }

  const next = ORDER.find((x) => x !== test && !S.results[x]);
  const bn = $('btn-res-next');
  bn.textContent = next ? `Siguiente · ${TESTS[next].short}` : 'Ver mi estado de forma';
  bn.onclick = () => (next ? openIntro(next) : show('profile'));
  $('btn-res-retry').onclick = () => openIntro(test);
  const bv = $('btn-res-valid');
  bv.hidden = !S.settings.valid || !!L?.demo;
  bv.onclick = () => openValid(test, r.value, r);

  setupReview(L?.rec || []);
  renderGuardar();
  if (r.dominio && L?.result === r) renderDominio(r);
}

function setupReview(rec) {
  const box = $('review');
  Review?.stop();
  if (!rec.length) { box.hidden = true; return; }
  box.hidden = false;
  const canvas = $('review3d');
  let view = null;
  try { view = new View3D(canvas, { colors: COLORS, grid: true }); } catch (e) { console.warn(e); box.hidden = true; return; }
  const range = $('review-range');
  range.max = String(rec.length - 1); range.value = '0';
  const toPts = (arr) => Array.from({ length: 17 }, (_, i) => ({ x: arr[i * 3], y: arr[i * 3 + 1], z: arr[i * 3 + 2], v: 1 }));
  const showAt = (i) => {
    const r = rec[clamp(i, 0, rec.length - 1)];
    view.setPose(toPts(r.p)); view.render();
    $('review-time').textContent = mmss(r.t / 1000);
  };
  let playing = false, raf = 0, t0 = 0, i0 = 0;
  // Se abre en el cuadro del medio como vista previa; la primera vez que se
  // reproduce parte desde el inicio, no desde ahí.
  let preview = true;
  let onEnd = null;   // lo usa grabar(): avisa cuando la reproducción llega al final
  const icon = (p) => { $('review-play-ic').innerHTML = p ? '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>' : '<polygon points="7 4 20 12 7 20 7 4"/>'; $('review-play').setAttribute('aria-label', p ? 'Pausar' : 'Reproducir'); };
  const step = () => {
    if (!playing) return;
    const el = performance.now() - t0 + rec[i0].t;
    let i = Number(range.value);
    while (i < rec.length - 1 && rec[i + 1].t <= el) i++;
    range.value = String(i); showAt(i);
    if (i >= rec.length - 1) { playing = false; icon(false); onEnd?.(); return; }
    raf = requestAnimationFrame(step);
  };
  $('review-play').onclick = () => {
    playing = !playing; icon(playing);
    if (playing) { if (preview || Number(range.value) >= rec.length - 1) range.value = '0'; preview = false; i0 = Number(range.value); t0 = performance.now(); raf = requestAnimationFrame(step); }
    else cancelAnimationFrame(raf);
  };
  range.oninput = () => { preview = false; playing = false; icon(false); cancelAnimationFrame(raf); showAt(Number(range.value)); };
  for (const b of box.querySelectorAll('.seg button')) {
    b.onclick = () => {
      for (const o of box.querySelectorAll('.seg button')) o.setAttribute('aria-pressed', String(o === b));
      view.setView?.(b.dataset.view);
      $('review-tag').textContent = b.textContent;
      showAt(Number(range.value));
    };
  }
  requestAnimationFrame(() => { view.resize?.(); view.setView?.('front'); showAt(Math.floor(rec.length / 2)); range.value = String(Math.floor(rec.length / 2)); });
  Review = {
    stop() { playing = false; onEnd = null; cancelAnimationFrame(raf); view?.destroy?.(); },
    /** Graba la animación 3D de principio a fin, en la vista elegida. Entrega { blob, ext } o null. */
    grabar() {
      const fmt = typeof MediaRecorder !== 'undefined' ? elegirFormatoVideo((m) => MediaRecorder.isTypeSupported(m)) : null;
      if (!fmt || typeof canvas.captureStream !== 'function') return Promise.resolve(null);
      return new Promise((res) => {
        let mr;
        // 0,6 Mb/s: la animación es un fondo liso con líneas, no necesita más (antes 2 Mb/s).
        try { mr = new MediaRecorder(canvas.captureStream(30), { mimeType: fmt.mime, videoBitsPerSecond: 600000 }); } catch { res(null); return; }
        const chunks = [];
        mr.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
        mr.onstop = () => res(chunks.length ? { blob: new Blob(chunks, { type: fmt.mime.split(';')[0] }), ext: fmt.ext } : null);
        onEnd = () => { onEnd = null; setTimeout(() => { try { mr.stop(); } catch { res(null); } }, 400); };
        mr.start(500);
        cancelAnimationFrame(raf);
        preview = false; range.value = '0'; showAt(0);
        playing = true; icon(true); i0 = 0; t0 = performance.now(); raf = requestAnimationFrame(step);
      });
    },
  };
  Review.disponible = typeof MediaRecorder !== 'undefined' && typeof canvas.captureStream === 'function';
}

/** Guarda un archivo: con la hoja de compartir del teléfono si existe, si no, como descarga. */
async function guardarArchivo(nombre, blob) {
  try {
    const file = new File([blob], nombre, { type: blob.type });
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: 'FitGram' }); return true; }
  } catch (e) { if (e?.name === 'AbortError') return false; /* sigue con la descarga */ }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = nombre;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return true;
  } catch { return false; }
}

/** Botones de «Guardar o compartir» del resultado (idea de Elías, 23-nov). */
function renderGuardar() {
  const L = S.last;
  const box = $('res-guardar');
  const real = !!L && !L.demo && L.test === S.test;
  box.hidden = !real || S.stand;   // modo stand: el teléfono es compartido, no se guarda nada
  if (box.hidden) return;
  $('btn-save-video').hidden = !L.video;
  $('btn-save-3d').hidden = !(L.rec?.length && Review?.disponible);
  $('btn-save-3dhtml').hidden = !L.rec?.length;
  $('btn-share-skel').hidden = !(L.rec?.length);
  box.hidden = $('btn-save-video').hidden && $('btn-save-3d').hidden && $('btn-save-3dhtml').hidden && $('btn-share-skel').hidden;
  $('res-guardar-msg').textContent = '';
}

/* ------------------------------------------------------------------ avance */

const DATE_FMT = new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
const dateLabel = (iso) => { const d = new Date(iso); return isNaN(d.getTime()) ? '—' : DATE_FMT.format(d); };
const valText = (test, v) => (TESTS[test].unit === 's' ? `${num(v, 1)} s` : `${v} rep`);

/** El cambio de una prueba, en corto: "+9 rep", "-2,5 s", "igual". */
function deltaShort(test, d) {
  if (!d) return '';
  if (d.dir === 'same') return 'igual';
  const T = TESTS[test];
  const mag = Math.abs(d.diff).toFixed(T.unit === 's' ? 1 : 0).replace('.', ',');
  return `${d.dir === 'up' ? '+' : '-'}${mag}${T.unit === 's' ? ' s' : ' rep'}`;
}

function deltaChip(test) {
  const d = Hist.deltaOf(S.history, test);
  if (!d) return '';
  return `<span class="delta-inline ${d.dir}">${esc(deltaShort(test, d))}</span>`;
}

function deltaAria(test) {
  const d = Hist.deltaOf(S.history, test);
  return d ? `. ${Hist.deltaText(d, TESTS[test])}` : '';
}

/**
 * Bloque "qué cambió" de la pantalla de resultado.
 * Con una sola medición no compara nada: dice que es el punto de partida.
 */
function renderDelta(box, test, { demo = false } = {}) {
  const T = TESTS[test];
  if (demo) {
    box.innerHTML = `<div class="delta"><p class="small muted" style="margin:0">La demostración no se guarda, así que no entra en tu historial.</p></div>`;
    return;
  }
  const d = Hist.deltaOf(S.history, test);
  if (!d) {
    box.innerHTML = `<div class="delta"><div class="lbl">Tu punto de partida</div>
      <p class="small" style="margin:0">Es tu primera medición de ${esc(T.short.toLowerCase())}. Repite la prueba en ${Hist.CYCLE_DAYS} días y acá vas a ver cuánto cambió.</p></div>`;
    return;
  }
  let catTxt = '';
  try {
    const a = classify(test, d.prev.value, d.prev.profile || S.profile);
    const b = classify(test, d.curr.value, d.curr.profile || S.profile);
    if (a && b && a.category.key !== b.category.key) catTxt = `<span class="chip cat">${esc(a.category.label)} → ${esc(b.category.label)}</span>`;
  } catch (e) { console.warn(e); }
  const sign = d.dir === 'up' ? '+' : d.dir === 'down' ? '-' : '=';
  const mag = d.dir === 'same' ? '0' : Math.abs(d.diff).toFixed(T.unit === 's' ? 1 : 0).replace('.', ',');
  box.innerHTML = `<div class="delta ${d.dir}">
    <div class="lbl">Qué cambió</div>
    <div class="delta-row">
      <span class="delta-big">${sign}${mag}</span>
      <span class="delta-unit">${T.unit === 's' ? 'segundos' : esc(T.unitLong)}</span>
      ${catTxt}
    </div>
    <p class="small" style="margin:0">${esc(dateLabel(d.prev.date))}: ${esc(valText(test, d.prev.value))}. Ahora: ${esc(valText(test, d.curr.value))}. ${esc(Hist.deltaText(d, T))}</p>
    ${d.isBest && d.count > 1 ? '<p class="small" style="margin:0">Es tu mejor marca hasta ahora.</p>' : ''}
    ${d.noComparable ? `<div class="note warn small" style="margin:4px 0 0">${d.noComparable === 'protocolo'
      ? 'Ojo: estas dos mediciones se hicieron con protocolos distintos (desde los pies y con rodillas). No son comparables.'
      : 'Ojo: estas dos mediciones se contaron con versiones distintas de las reglas de la app. La diferencia puede venir de ahí.'}</div>` : ''}
    <p class="small muted" style="margin:0">${d.count} ${d.count === 1 ? 'medición' : 'mediciones'} guardadas en este teléfono.</p>
    ${hasDemoData() ? `<div class="note warn small" style="margin:4px 0 0">${esc(DEMO_WARN)}</div>` : ''}
  </div>`;
}

/** El índice FitGram de una vuelta, con las pruebas que tenga. */
function roundIndex(round) {
  const parts = {};
  for (const t of ORDER) {
    const r = round.results[t];
    if (!r) { parts[t] = null; continue; }
    try { parts[t] = classify(t, r.value, r.profile || S.profile); } catch { parts[t] = null; }
  }
  try { return fitnessProfile(parts); } catch (e) { console.warn(e); return null; }
}

/** Gráfico de la serie de una prueba. La lista de abajo es su alternativa en texto. */
function sparkSVG(test, w = 280, h = 46) {
  const pts = Hist.sparkPoints(S.history, test, w, h);
  if (pts.length < 2) return '';
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const dots = pts.map((p, i) => {
    const last = i === pts.length - 1;
    return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${last ? 3.4 : 2.1}"${last ? ' class="last"' : ''}/>`;
  }).join('');
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${path}"/>${dots}</svg>`;
}

/* --- datos de demostración -------------------------------------------------
   El avance solo se ve con varias mediciones separadas en el tiempo, y nadie
   tiene dos meses para esperar antes de una presentación. Esto siembra tres
   evaluaciones de ejemplo (hace 8 semanas, hace 4, hoy) para poder mirar y
   mostrar la pantalla. Queda marcado en pantalla: no se presenta como dato real.

   Se activa con `index.html?demo=historial`, o desde la consola con
   `FITGRAM.seedDemoHistory()`. Se borra con «Borrar mis datos de este teléfono».
   --------------------------------------------------------------------------- */

const DEMO_SERIES = { pushup: [18, 24, 29], squat: [26, 33, 41], plank: [38, 52, 61.5] };

function demoHistory(now = Date.now()) {
  const h = Hist.emptyHistory(ORDER);
  for (const t of ORDER) {
    const vals = DEMO_SERIES[t] || [];
    h[t] = vals.map((v, i) => ({
      value: v,
      invalid: t === 'plank' ? 0 : 3 - i,
      endReason: 'manual',
      mode: 'demo',
      demo: true,
      date: new Date(now - (vals.length - 1 - i) * Hist.CYCLE_DAYS * 86400000).toISOString(),
      profile: { age: S.profile.age || 20, sex: S.profile.sex || 'M' },
    }));
  }
  return Hist.trim(h, ORDER);
}

/** True si lo guardado viene del sembrador y no de pruebas reales. */
function hasDemoData() {
  return ORDER.some((t) => (S.history?.[t] || []).some((r) => r.demo));
}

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

const DEMO_WARN = 'Datos de demostración: tres evaluaciones de ejemplo, no mediciones tuyas. Bórralas con «Borrar mis datos de este teléfono» antes de usar la app en serio.';

/** Tarjeta de avance del perfil: cuándo repetir, índice por evaluación y serie de cada prueba. */
function renderProgress() {
  const box = $('prof-progress');
  const rounds = Hist.roundsOf(S.history, ORDER);
  if (!rounds.length) { box.hidden = true; return; }
  box.hidden = false;

  const due = Hist.dueInfo(S.history, ORDER);
  const dueHtml = !due.date ? '' : `<div class="due${due.due ? ' now' : ''}">
    <div class="lbl">${due.due ? 'Te toca repetir' : 'Próxima evaluación'}</div>
    <p class="small" style="margin:0">${due.due
      ? `Tu última prueba fue el ${esc(dateLabel(due.date))}, hace ${due.sinceDays} días. Repite las tres para ver cuánto cambiaste.`
      : `Última prueba el ${esc(dateLabel(due.date))}. Te toca repetir las tres el ${esc(dateLabel(new Date(Date.parse(due.date) + due.cycleDays * 86400000).toISOString()))}, en ${due.daysLeft} ${due.daysLeft === 1 ? 'día' : 'días'}.`}</p>
  </div>`;

  const idx = rounds.map((rd) => ({ rd, prof: roundIndex(rd) })).filter((x) => x.prof && x.prof.position != null);
  let idxHtml = '';
  if (idx.length > 1) {
    idxHtml = `<div>
      <div class="lbl">Índice FitGram por evaluación</div>
      <ul class="hist-list">${idx.map((x, i) => {
        const dp = i ? x.prof.position - idx[i - 1].prof.position : null;
        const dir = dp == null ? '' : dp > 0 ? 'up' : dp < 0 ? 'down' : 'same';
        const dtxt = dp == null ? '' : ` <span class="delta-inline ${dir}">${dp > 0 ? '+' : dp < 0 ? '-' : '='}${Math.abs(dp)}</span>`;
        return `<li class="${i === idx.length - 1 ? 'cur' : ''}"><span>Evaluación ${x.rd.n} <span class="d">· ${esc(dateLabel(x.rd.date))}${x.rd.complete ? '' : ' · incompleta'}</span></span><span>${x.prof.position}/100${dtxt}</span></li>`;
      }).join('')}</ul>
      <p class="small muted" style="margin:6px 0 0">La evaluación N junta la N-ésima vez que hiciste cada prueba. Si dejaste una sin hacer, queda marcada como incompleta y el índice usa solo las que hay.</p>
    </div>`;
  }

  const tests = ORDER.map((t) => {
    const serie = S.history[t] || [];
    if (!serie.length) return '';
    const T = TESTS[t];
    const d = Hist.deltaOf(S.history, t);
    const best = Hist.bestOf(S.history, t);
    const shown = serie.slice(-6);
    return `<div class="hist-test">
      <div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px">
        <div class="lbl" style="color:var(--ink)">${esc(T.name)}</div>
        ${d ? `<span class="delta-inline ${d.dir}">${esc(deltaShort(t, d))}</span>` : '<span class="small muted">una sola medición</span>'}
      </div>
      ${sparkSVG(t)}
      <ul class="hist-list">${shown.map((r, i) => `<li class="${i === shown.length - 1 ? 'cur' : ''}"><span class="d">${esc(dateLabel(r.date))}</span><span>${esc(valText(t, r.value))}${serie.length > 1 && r === best ? ' · tu mejor' : ''}</span></li>`).join('')}</ul>
      ${serie.length > shown.length ? `<p class="small muted" style="margin:0">${serie.length} mediciones en total; se muestran las ${shown.length} últimas.</p>` : ''}
    </div>`;
  }).join('');

  const warn = hasDemoData() ? `<div class="note warn small" style="margin:0">${esc(DEMO_WARN)}</div>` : '';
  box.innerHTML = `<div class="lbl">Tu avance</div>${warn}${dueHtml}${idxHtml}${tests}`;
}

/* ------------------------------------------------------------------ perfil */

function renderProfile() {
  const parts = {};
  for (const t of ORDER) {
    const r = S.results[t];
    if (r) { try { parts[t] = classify(t, r.value, r.profile || S.profile); } catch { parts[t] = null; } }
  }
  const prof = fitnessProfile({ pushup: parts.pushup || null, squat: parts.squat || null, plank: parts.plank || null });
  const done = Object.values(parts).filter(Boolean).length;
  $('prof-sub').textContent = `${profileTag()}. ${done ? `${done} de 3 pruebas hechas.` : 'Todavía no haces ninguna prueba.'}`;
  const ov = $('prof-overall');
  if (prof?.position == null) {
    const fuera = S.profile.age != null && !coversAge(S.profile.age);
    ov.innerHTML = `<div class="lbl">Índice FitGram</div><p style="margin:0">${fuera
      ? `Los baremos van de ${AGE_RANGE.min} a ${AGE_RANGE.max} años. Con ${S.profile.age} no hay tabla, así que no hay índice; abajo están tus resultados en bruto.`
      : 'Completa al menos una prueba para ver dónde te ubicas.'}</p>`;
  } else {
    const bands = ['Muy bajo', 'Bajo', 'Medio', 'Alto', 'Muy alto'];
    ov.innerHTML = `<div class="lbl">Índice FitGram${done < 3 ? ` · con ${done} de 3 pruebas` : ''}</div>
      <div class="overall-top"><span class="overall-val">${prof.position}<span class="result-unit">/100</span></span><span class="overall-lbl">${esc(prof.label)}</span></div>
      <div class="scale" aria-hidden="true"><div class="track">${bands.map(() => '<i></i>').join('')}</div><div class="pin" style="left:${clamp(prof.position, 0, 100)}%"></div></div>
      <div class="scale-lbls" aria-hidden="true">${bands.map((b) => `<span>${b}</span>`).join('')}</div>`;
  }
  renderTelarana();
  $('prof-rows').innerHTML = ORDER.map((t) => {
    const T = TESTS[t], r = S.results[t], c = parts[t];
    const meter = c ? `<div class="meter">${Array.from({ length: c.category.of }, (_, i) => `<i class="${i <= c.category.index ? 'on' : ''}"></i>`).join('')}</div><div class="lbl" style="font-size:12px;text-align:center;color:var(--ink)">${esc(c.category.label)}</div>` : '<div class="lbl" style="font-size:12px;text-align:center">Pendiente</div>';
    return `<div class="prof-row"><div style="min-width:0"><div style="font-weight:600">${esc(T.name)}</div><div class="small muted">${esc(T.measures)}${c ? ` · ${esc(c.source.short)}` : ''}</div></div><div class="prof-val">${r ? esc(resultText(t, r.value)) : '—'}</div><div style="display:flex;flex-direction:column;gap:4px">${meter}</div></div>`;
  }).join('');
  $('prof-note').textContent = prof?.note || 'Índice exploratorio de FitGram: promedia posiciones de baremos distintos; no es un puntaje validado.';
  const srcs = ORDER.map((t) => sourceOf(t)).filter((s) => s.apa);
  $('prof-src').innerHTML = srcs.map((s) => `<div style="margin-bottom:8px">${esc(s.apa)} ${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.url)}</a>` : ''}</div>`).join('');
  renderProgress();
  renderHistList();
  $('btn-prof-eval').textContent = nextPending() ? `Seguir · ${TESTS[nextPending()].short}` : 'Repetir una prueba';
  $('btn-prof-eval').onclick = () => (nextPending() ? openIntro(nextPending()) : show('hub'));
}

/** Telaraña del perfil: brazos, piernas, core y técnica, con la evaluación anterior punteada (solo datos reales). */
function renderTelarana() {
  const clasificar = (t, r) => classify(t, r.value, r.profile || S.profile);
  const d = datosTelarana(S.history, clasificar);
  $('prof-radar').hidden = !d;
  if (!d) return;
  $('prof-radar-svg').innerHTML = svgTelarana(d, { titulo: 'Tu perfil por áreas, de 0 a 100' });
  $('prof-radar-ley').textContent = (d.anterior ? 'Relleno: tu última evaluación. Punteado: la anterior. ' : '')
    + 'Brazos, piernas y core: tu posición en cada tabla (0 a 100). Técnica: el porcentaje de repeticiones válidas.';
}

/** Todas las mediciones guardadas, la más nueva primero, con su botón de borrar (HU-38). */
function renderHistList() {
  const rows = [];
  for (const t of TODAS) for (const r of S.history?.[t] || []) rows.push({ t, r });
  rows.sort((a, b) => String(b.r.date).localeCompare(String(a.r.date)));
  $('prof-hist-list').innerHTML = rows.length
    ? rows.map(({ t, r }) => `<div class="prof-row" style="grid-template-columns:1fr auto auto">
        <div style="min-width:0"><div style="font-weight:600">${esc(TESTS[t].short)}</div><div class="small muted">${esc(dateLabel(r.date))}</div></div>
        <div class="prof-val">${esc(resultText(t, r.value))}</div>
        <button class="icon-btn" type="button" data-del-test="${esc(t)}" data-del-date="${esc(r.date)}" aria-label="Borrar ${esc(TESTS[t].short)} del ${esc(dateLabel(r.date))}"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
      </div>`).join('')
    : '<p class="small muted" style="margin:0">Todavía no hay mediciones guardadas.</p>';
  $('btn-exp-csv').disabled = $('btn-exp-json').disabled = !rows.length;
}

function describeForCsv(t, r) {
  let c = null;
  try { c = classify(t, r.value, r.profile || S.profile); } catch { c = null; }
  return { unidad: TESTS[t].unit === 's' ? 's' : 'rep', categoria: c?.category.label || '', tabla: c ? c.source.short : '', banda: c ? (t === 'plank' ? 'universitarios' : c.band || '') : '' };
}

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
    const v = await Review?.grabar();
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
