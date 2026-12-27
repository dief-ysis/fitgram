/* ====================================================================
   FitGram — sección «Cuenta» del perfil, y cuándo se sincroniza.

   Solo pantalla y horario: la lógica está en aplicacion/cuenta.mjs y el
   estado en aplicacion/estado.mjs. Se sincroniza al abrir la app, unos
   segundos después de cada cambio (pedirSync junta varios en un envío) y al
   salir de la app si quedó algo pendiente.
   ==================================================================== */

import { $ } from '../utiles.mjs';
import { SERVIDOR } from '../aplicacion/cuenta.mjs';

let estado = null, cuenta = null, pruebas = [], alSincronizar = () => {};
/** estado (crearEstado), cuenta (crearCuenta), pruebas (TODAS), alSincronizar: vuelve a dibujar la pantalla abierta. */
function conectarCuenta(a) { ({ estado, cuenta, pruebas, alSincronizar } = a); }

function renderCuenta(msg, mal) {
  const c = cuenta.leer();
  if (document.activeElement !== $('cuenta-servidor')) $('cuenta-servidor').value = c.servidor || SERVIDOR;
  const dentro = !!c.token;
  $('cuenta-form').hidden = dentro;
  $('cuenta-activa').hidden = !dentro;
  const e = $('cuenta-estado');
  e.classList.toggle('warn', !!mal);
  e.textContent = msg || (dentro ? `Sesión iniciada como ${c.apodo}.${c.sincronizado ? ` Última sincronización: ${new Date(c.sincronizado).toLocaleString('es-CL')}` : ''}` : '');
}

let pendiente = null;
/** Sincroniza unos segundos después del último cambio, para juntar varios en un envío. */
function pedirSync() {
  if (!cuenta?.leer().token) return;
  clearTimeout(pendiente);
  pendiente = setTimeout(() => sincronizarAhora(), 3000);
}
/** Cancela una sincronización pedida que todavía no sale (antes de borrar datos o la cuenta). */
function cancelarSync() { clearTimeout(pendiente); pendiente = null; }

async function sincronizarAhora() {
  cancelarSync();
  if (!cuenta.leer().token) return;
  if (estado.S.stand) { renderCuenta('En modo stand no se sincroniza.', true); return; }
  renderCuenta('Sincronizando…');
  const r = await cuenta.sincronizar(estado.paraSincronizar(), pruebas);
  if (!r.ok) { renderCuenta(r.error, true); return; }
  estado.aplicarSincronizado(r.datos, pruebas);
  renderCuenta();
  alSincronizar();
}

async function entrar(crear) {
  renderCuenta(crear ? 'Creando la cuenta…' : 'Entrando…');
  const r = await cuenta.entrar({ servidor: $('cuenta-servidor').value.trim() || SERVIDOR, apodo: $('cuenta-apodo').value.trim(),
    clave: $('cuenta-clave').value, crear });
  if (!r.ok) { renderCuenta(r.error, true); return; }
  $('cuenta-clave').value = '';
  await sincronizarAhora();
}

function bindCuenta() {
  $('cuenta-servidor').addEventListener('change', () => cuenta.usarServidor($('cuenta-servidor').value.trim()));
  $('btn-cuenta-entrar').addEventListener('click', () => entrar(false));
  $('btn-cuenta-crear').addEventListener('click', () => entrar(true));
  $('btn-cuenta-sync').addEventListener('click', () => sincronizarAhora());
  $('btn-cuenta-salir').addEventListener('click', () => {
    cuenta.salir();
    renderCuenta('Sesión cerrada. Tus datos siguen en este teléfono.');
  });
  $('btn-cuenta-borrar').addEventListener('click', async () => {
    const c = cuenta.leer();
    if (!c.token || !window.confirm(`¿Borrar la cuenta ${c.apodo} y todo lo guardado en el servidor? No se puede deshacer. Lo de este teléfono se queda.`)) return;
    cancelarSync();
    const r = await cuenta.borrar();
    if (!r.ok) { renderCuenta(r.error, true); return; }
    renderCuenta('Cuenta borrada del servidor. Tus datos siguen en este teléfono.');
  });
  renderCuenta();
  // Al abrir la app trae lo que haya en el servidor; al salir de ella, sube lo pendiente.
  if (navigator.onLine !== false) sincronizarAhora();
  document.addEventListener('visibilitychange', () => { if (document.hidden && pendiente) sincronizarAhora(); });
}

export { conectarCuenta, bindCuenta, pedirSync, cancelarSync };
