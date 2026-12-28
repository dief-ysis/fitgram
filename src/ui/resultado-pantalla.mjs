/* ====================================================================
   FitGram — pantalla de resultado: categoría, revisión del video y guardar.
   ==================================================================== */

import * as Cal from '../dominio/calidad.mjs';
import { elegirFormatoVideo } from '../infra/compartir.mjs';
import { clasificar, normsFor } from '../dominio/clasificacion.mjs';
import { AGE_RANGE, coversAge } from '../dominio/baremos.mjs';
import { COLORS, END_TEXT, ORDER, TESTS } from '../dominio/pruebas.mjs';
import { View3D } from './vista-3d.mjs';
import { renderDelta } from './avance.mjs';
import { S, classify } from './contexto.mjs';
import { openIntro, textoMeta } from './intro-pantalla.mjs';
import { show } from './navegacion.mjs';
import { $, clamp, esc, mmss, num } from './utiles.mjs';
import { openValid } from './validacion-pantalla.mjs';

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

/** Graba la revisión abierta (si hay): función, porque Review cambia y un import no lo seguiría en el bundle. */
const grabarRevision = () => Review?.grabar();

export { renderDominio, grabarRevision, renderResult, setupReview, guardarArchivo, renderGuardar };
