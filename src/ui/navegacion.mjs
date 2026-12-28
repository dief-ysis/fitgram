/* ====================================================================
   FitGram — navegación entre pantallas y la barra de pestañas.
   Cada pantalla registra con alMostrar qué dibujar al abrirse.
   ==================================================================== */

import { Game } from './modo-juego.mjs';
import { AGE_RANGE } from '../dominio/baremos.mjs';
import { TESTS } from '../dominio/pruebas.mjs';
import { S } from './contexto.mjs';
import { Runner } from './corredor.mjs';
import { $, sexLabel } from './utiles.mjs';

/** Qué dibujar al abrir cada pantalla: lo registra cada una al arrancar (así navegación no depende de ellas). */
const alAbrir = {};

function alMostrar(pantalla, dibujar) { alAbrir[pantalla] = dibujar; }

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
  if (name === 'hoy' || name === 'arbol') S.volverA = name;
  alAbrir[name]?.();
  if (name !== 'game') Game.teardown();
}

function profileTag() {
  const p = S.profile;
  return p.age && p.sex ? `${p.age} años · ${sexLabel(p.sex)}` : '';
}

/** «Prueba 02 de 03» para la evaluación base; las de barra son opcionales y van aparte: «Con barra · opcional». */
function numeroPrueba(t) {
  return t.equipment ? 'Con barra · opcional' : `Prueba ${t.n} de 03`;
}

export { alAbrir, alMostrar, SCREENS, show, profileTag, numeroPrueba };
