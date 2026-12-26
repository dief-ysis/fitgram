/* ====================================================================
   FitGram — adaptador del núcleo en Rust (nucleo/, compilado a WebAssembly).
   Es la única parte de JS que conoce el protocolo: escribe el nombre y los
   argumentos en JSON en la memoria del módulo, llama y lee la respuesta.
   ==================================================================== */

import { WASM } from './nucleo-wasm.mjs';

let inst = null;
const cod = new TextEncoder();
const dec = new TextDecoder();

/** Instancia el módulo la primera vez que se usa (síncrono: pesa menos de 4 MB). */
function modulo() {
  if (inst) return inst;
  const bytes = Uint8Array.from(atob(WASM), (c) => c.charCodeAt(0));
  inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), {}).exports;
  return inst;
}

function escribir(m, texto) {
  const b = cod.encode(texto);
  const p = m.reservar(b.length);
  new Uint8Array(m.memory.buffer, p, b.length).set(b);
  return [p, b.length];
}

/**
 * Llama a una función del núcleo: `llamar('racha.racha', fechas, hoy)`.
 * Los argumentos y la respuesta pasan por JSON. Un error del núcleo se lanza.
 */
function llamar(nombre, ...args) {
  const m = modulo();
  const [np, nl] = escribir(m, nombre);
  const [ap, al] = escribir(m, JSON.stringify(args));
  const r = m.llamar(np, nl, ap, al);
  const p = Number(r >> 32n), l = Number(r & 0xffffffffn);
  const salida = JSON.parse(dec.decode(new Uint8Array(m.memory.buffer, p, l)));
  m.liberar(np, nl); m.liberar(ap, al); m.liberar(p, l);
  if ('error' in salida) {
    // Rust marca el tipo de error que lanzaría JS: «RangeError: …», «TypeError: …».
    const m = /^(RangeError|TypeError): (.*)$/s.exec(salida.error);
    if (m) throw new (m[1] === 'RangeError' ? RangeError : TypeError)(m[2]);
    throw new Error(`núcleo: ${salida.error}`);
  }
  return salida.ok;
}

export { llamar };
