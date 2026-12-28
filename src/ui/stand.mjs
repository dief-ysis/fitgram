/* ====================================================================
   FitGram — modo stand (feria): teléfono prestado, sin guardar nada,
   vuelve a los datos en blanco tras unos minutos sin uso.
   ==================================================================== */

/* Para una feria: cualquiera toma el teléfono, prueba y se lo pasa al siguiente.
   Tres problemas que resuelve:
     1. Las tablas son de 18 a 30 (antes 18 a 21), y mucha gente de un jurado queda fuera. Sin
        esto no se puede ni pasar de la primera pantalla.
     2. Los resultados de una persona quedaban guardados y la siguiente veía un
        "avance" que no era suyo.
     3. El detector pesa varios MB y nadie quiere esperarlo con gente mirando.
   En modo stand no se escribe nada en el teléfono: Est.guardar y saveValid salen
   antes de tocar localStorage. */

import * as Hist from '../dominio/historial.mjs';
import { Engine } from '../infra/motor.mjs';
import { TODAS } from '../dominio/pruebas.mjs';
import { modeloEfectivo } from './ajustes.mjs';
import { renderOnb } from './bienvenida.mjs';
import { S } from './contexto.mjs';
import { show } from './navegacion.mjs';
import { $, num } from './utiles.mjs';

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

export { STAND_IDLE_MS, standIdleTimer, standStatus, nextPerson, touchStandIdle, enterStand, exitStand };
