/* ====================================================================
   FitGram — introducción a una prueba: cómo ponerse y qué se cuenta.
   ==================================================================== */

import { normsFor } from '../dominio/clasificacion.mjs';
import { TESTS, sostenida } from '../dominio/pruebas.mjs';
import { S, classify } from './contexto.mjs';
import { numeroPrueba, show } from './navegacion.mjs';
import { $, esc } from './utiles.mjs';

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

export { placementSVG, placementBarraSVG, placementTopSVG, openIntro, textoMeta, probarDominio, opcionesAnalizador, sourceOf };
