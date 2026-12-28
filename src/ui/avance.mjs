/* ====================================================================
   FitGram — cómo se muestra el avance: fechas, cambios entre mediciones,
   gráficos pequeños y el resumen de evaluaciones del perfil.
   ==================================================================== */

import * as Hist from '../dominio/historial.mjs';
import { fitnessProfile } from '../dominio/baremos.mjs';
import { ORDER, TESTS } from '../dominio/pruebas.mjs';
import { S, classify } from './contexto.mjs';
import { DEMO_WARN, hasDemoData } from './demo.mjs';
import { $, esc, num } from './utiles.mjs';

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

export { DATE_FMT, dateLabel, valText, deltaShort, deltaChip, deltaAria, renderDelta, roundIndex, sparkSVG, renderProgress };
