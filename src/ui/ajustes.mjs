/* ====================================================================
   FitGram — hoja de ajustes y el modelo de pose que se usa de verdad.
   ==================================================================== */

import { esTelefono } from '../infra/camara.mjs';
import { Engine } from '../infra/motor.mjs';
import { Est, S } from './contexto.mjs';
import { $ } from './utiles.mjs';

/** Modelo que se usa de verdad: «Automático» elige el rápido en teléfonos y el preciso en tablets y computadores. */
function modeloEfectivo() {
  const m = S.settings.model;
  return m === 'lite' || m === 'full' ? m : esTelefono() || S.settings.autoLento ? 'lite' : 'full';
}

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

export { modeloEfectivo, renderSettings };
