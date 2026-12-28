/* ====================================================================
   FitGram — service worker: uso sin conexión y aviso de versión nueva.
   ==================================================================== */

/* El service worker (sw.js) guarda la app en el teléfono. Acá va solo la parte
   de la página: registrarlo, mostrar el avance y avisar cuando hay una versión
   nueva, en vez de cambiarla por debajo mientras alguien está en una prueba. */

import { $ } from '../utiles.mjs';

let swReg = null;

const offlineInfo = (msg) => { $('offline-info').textContent = msg; };

function swMsg(type) {
  (navigator.serviceWorker?.controller || swReg?.active)?.postMessage({ type });
}

/** Pide a la versión nueva que espera que tome el control (botón «Actualizar»). */
function activarVersionNueva() { swReg?.waiting?.postMessage({ type: 'activarAhora' }); }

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

export { swReg, offlineInfo, swMsg, activarVersionNueva, registrarSW };
