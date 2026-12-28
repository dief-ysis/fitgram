/* ====================================================================
   FitGram — pestaña «Perfil»: historial, telaraña y exportar.
   ==================================================================== */

import { clasificar } from '../dominio/clasificacion.mjs';
import { AGE_RANGE, coversAge, fitnessProfile } from '../dominio/baremos.mjs';
import { ORDER, TESTS, TODAS } from '../dominio/pruebas.mjs';
import { datosTelarana, svgTelarana } from '../dominio/telarana.mjs';
import { dateLabel, renderProgress } from './avance.mjs';
import { S, classify } from './contexto.mjs';
import { nextPending, resultText } from './hoy-pantalla.mjs';
import { openIntro, sourceOf } from './intro-pantalla.mjs';
import { profileTag, show } from './navegacion.mjs';
import { $, clamp, esc } from './utiles.mjs';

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

export { renderProfile, renderTelarana, renderHistList, describeForCsv };
