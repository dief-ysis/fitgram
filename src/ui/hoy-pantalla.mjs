/* ====================================================================
   FitGram — pestañas «Hoy» y «Evaluar».
   ==================================================================== */

import * as Ar from '../dominio/arbol.mjs';
import { Arbol } from './arbol-pantalla.mjs';
import * as Hist from '../dominio/historial.mjs';
import { diasJugados } from './modo-juego.mjs';
import { AGE_RANGE, coversAge } from '../dominio/baremos.mjs';
import { BARRA, ORDER, TESTS } from '../dominio/pruebas.mjs';
import { avisoEvaluacion, estadoDelDia, fechaLocal } from '../dominio/racha.mjs';
import { deltaAria, deltaChip } from './avance.mjs';
import { Est, S, classify } from './contexto.mjs';
import { hasDemoData } from './demo.mjs';
import { openIntro } from './intro-pantalla.mjs';
import { profileTag, show } from './navegacion.mjs';
import { $, esc, mmss } from './utiles.mjs';

function nextPending() { return ORDER.find((t) => !S.results[t]) || null; }

function resultText(test, value) {
  return TESTS[test].unit === 's' ? `${mmss(value)}` : `${value} rep`;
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

export { nextPending, resultText, tarjetaPrueba, renderHub, renderHoy };
