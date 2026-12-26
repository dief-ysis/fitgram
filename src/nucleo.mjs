/* ====================================================================
   FitGram — adaptador del núcleo en Rust (nucleo/, compilado a WebAssembly).
   Es la única parte de JS que conoce el protocolo: escribe el nombre y los
   argumentos en JSON en la memoria del módulo, llama y lee la respuesta.
   ==================================================================== */

let inst = null;
const cod = new TextEncoder();
const dec = new TextDecoder();

/**
 * El módulo, instanciado la primera vez que se usa. En el navegador lo compiló
 * index.html antes de cargar los módulos (globalThis.__NUCLEO); en Node (pruebas)
 * se lee de wasm/fitgram_nucleo.wasm.
 */
function modulo() {
  if (inst) return inst;
  let mod = globalThis.__NUCLEO;
  if (!mod) {
    const fs = globalThis.process?.getBuiltinModule?.('node:fs');
    if (!fs) throw new Error('El núcleo de FitGram no está cargado.');
    // Desde la raíz del repo, que es donde corren `npm test` y las herramientas.
    const ruta = `${globalThis.process.cwd()}/wasm/fitgram_nucleo.wasm`;
    if (!fs.existsSync(ruta)) throw new Error(`No encuentro ${ruta}: corre los comandos desde la raíz del repo.`);
    mod = new WebAssembly.Module(fs.readFileSync(ruta));
  }
  inst = new WebAssembly.Instance(mod, {}).exports;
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

/** Lee la respuesta JSON que dejó el núcleo en (puntero << 32 | largo) y la libera. */
function respuesta(m, r) {
  const p = Number(r >> 32n), l = Number(r & 0xffffffffn);
  const salida = JSON.parse(dec.decode(new Uint8Array(m.memory.buffer, p, l)));
  m.liberar(p, l);
  return salida;
}

// Si JS olvida un objeto sin soltarlo, se suelta solo cuando el recolector lo reclama.
const sueltos = typeof FinalizationRegistry === 'function'
  ? new FinalizationRegistry(({ id, ptr, cap }) => { const m = modulo(); if (ptr) m.liberar(ptr, cap * 8); llamar('obj.soltar', id); })
  : null;

/**
 * Un objeto que vive en el núcleo (un temblor, un estabilizador…). Lo que se
 * arrastra cuadro a cuadro se queda adentro; JS solo guarda su número.
 *   const o = crearObjeto('calidad.temblor', { ventana: 90 });
 *   o.llamar('nivel');                     // métodos con JSON
 *   const b = o.bufer(n); ...; o.cuadro(n); // un cuadro en binario (f64), respuesta en el mismo búfer
 */
function crearObjeto(tipo, opciones = {}) {
  const id = llamar('obj.crear', tipo, opciones ?? {});
  const estado = { id, ptr: 0, cap: 0 };
  let vista = null;
  const o = {
    llamar: (metodo, ...args) => llamar('obj.llamar', id, metodo, ...args.map((a) => a ?? null)),
    /** Un Float64Array de al menos `n` valores dentro de la memoria del núcleo. */
    bufer(n) {
      const m = modulo();
      if (n > estado.cap) {
        if (estado.ptr) m.liberar(estado.ptr, estado.cap * 8);
        estado.cap = Math.max(n, estado.cap * 2, 64);
        estado.ptr = m.reservar(estado.cap * 8);
        vista = null;
      }
      // La memoria puede crecer y dejar vieja la vista: se rehace si hace falta.
      if (!vista || vista.buffer !== m.memory.buffer) vista = new Float64Array(m.memory.buffer, estado.ptr, estado.cap);
      return vista;
    },
    /** Procesa los `n` primeros valores del búfer; la respuesta queda en el mismo búfer. */
    cuadro(n) {
      const m = modulo();
      if (m.cuadro(id, estado.ptr, n) !== 0) {
        const e = respuesta(m, m.ultimo_error());
        throw new Error(`núcleo: ${e.error}`);
      }
      return o.bufer(n);
    },
    soltar() {
      sueltos?.unregister(o);
      if (estado.ptr) modulo().liberar(estado.ptr, estado.cap * 8);
      estado.ptr = 0;
      llamar('obj.soltar', id);
    },
  };
  sueltos?.register(o, estado, o);
  return o;
}

export { llamar, crearObjeto };
