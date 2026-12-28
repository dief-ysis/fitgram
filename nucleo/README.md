# Núcleo de FitGram en Rust

La lógica pura de la app (la que no toca cámara, pantalla ni almacenamiento) se
está pasando a Rust, compilada a WebAssembly. JS queda como capa delgada:
cámara, MediaPipe, dibujo, pantallas y `localStorage`.

## Arquitectura

```
nucleo/src/<área>.rs   lógica en Rust normal, con sus #[test]
nucleo/src/abi.rs      única puerta a JS: nombre + argumentos JSON -> JSON
src/nucleo-wasm.mjs    el .wasm en base64 (generado, no editar)
src/dominio/nucleo.mjs         adaptador: llamar('area.funcion', ...args)
src/<área>.mjs         mantiene su API de siempre y delega en llamar()
```

Cada módulo JS conserva sus exportaciones, así el resto de la app no cambia y
las pruebas de `test/` (las mismas de antes) confirman que Rust da lo mismo.

`nucleo/src/js.rs` imita las reglas de JS que la lógica portada necesita
(`Number()`, `String()`, `Date.parse`, `toFixed`, `Math.round`), para que los
resultados salgan idénticos. Una diferencia conocida: una fecha con hora pero
sin zona se toma como UTC (JS usaría la hora local); la app siempre guarda con `Z`.

## Costo

Cada llamada copia sus datos en JSON. Con un historial lleno (50 por prueba, con
log) `latestMap` tarda ~3 ms y `pushResult` ~5 ms en un PC: sirve para pantallas,
no para cada cuadro de la cámara. Si hiciera falta, el paso siguiente es que el
historial viva dentro del núcleo y JS pase solo un identificador.

## Peso

El `.wasm` pesa ~200 KB (~123 KB comprimido dentro de `index.html`). Lo que lo bajó
de 286 KB: `opt-level = "z"`, `wasm-opt -Oz` (Binaryen, en `compilar.sh`), `baremos.json`
sin espacios (`build.rs`), los decimales con `zmij` (el de serde_json) en vez de
`core::fmt`, y no usar `to_lowercase` (traía tablas Unicode). Medir con `twiggy top`.

## Objetos y cuadros (etapa 2)

Lo que se arrastra cuadro a cuadro vive en el núcleo (`objetos.rs`). JS crea el
objeto con `crearObjeto('calidad.temblor', opciones)` y recibe solo su número:
- métodos con JSON: `o.llamar('nivel')`;
- cada cuadro en binario: `o.bufer(n)` da un `Float64Array` dentro de la memoria
  del núcleo, `o.cuadro(n)` lo procesa y deja la respuesta en el mismo búfer.

Un punto va como `[presente, x, y, z, visibilidad]`. `js::hypot` copia el `Math.hypot` de V8
(Kahan) para que las distancias salgan idénticas bit a bit. Medido: estabilizar + largos
+ temblor toman 82 µs por cuadro en Rust contra 444 µs en JS.

El `.wasm` va aparte en `wasm/fitgram_nucleo.wasm` y `index.html` lo compila antes
de cargar los módulos; el `?v=<hash>` evita que el service worker sirva uno viejo.

## Uso

```sh
sh nucleo/compilar.sh --probar   # cargo test
sh nucleo/compilar.sh            # compila y regenera src/nucleo-wasm.mjs
npm run build && npm test
```

No hace falta instalar Rust: corre en Docker (`rust:1-slim`).

## Agregar una función

1. Escribirla en `nucleo/src/<área>.rs`, con prueba.
2. Una línea en `despachar` (`abi.rs`).
3. En `src/<área>.mjs`, reemplazar el cuerpo por `llamar('<área>.<función>', ...)`.

## Avance

| Módulo JS | Estado |
|---|---|
| racha | ✅ en Rust |
| arbol, history | ✅ en Rust |
| nube (combinar), norms | ✅ en Rust; las tablas en `nucleo/src/baremos.json` |
| calidad, estabilizar | ✅ en Rust, como objetos que viven en el núcleo y cuadros en binario |
| recorrido, orientation | ✅ en Rust (orientation: 101.650 comparaciones con el JS anterior, diferencia ≤ 1e-10) |
| exercises (conteo) | ✅ en Rust: 240 sesiones sintéticas idénticas bit a bit al JS anterior. La huella del código sale de `src/ejercicios.rs` (build.rs), así que cambió (decidido el 26-dic-2026: aún no hay producción) |
| validation, game, synth | pendiente |
| app, pantallas, camara, sonido, sensors, skeleton (dibujo) | se quedan en JS |

## Lo que se ganó (medido el 27-dic-2026)

Misma máquina, mismas sesiones sintéticas de las 5 pruebas (Node 26, mediana de 3 corridas). JS = `main` antes del
núcleo (1e6c12a); Rust = `main` con las tres etapas (ac443a9). Script: `medir.mjs`, en la conversación del 27-dic.

| Por cuadro (µs) | JS | Rust |
|---|---:|---:|
| Orientación (estimador con imagen + corrección) | 68 | 84 |
| Conteo (analizador) | 77 | 85 |
| Estabilizar el dibujo | 9 | 9 |
| Temblor | 4 | 3 |
| Largos de hueso (vista 3D) | 589 | 100 |
| Recorrido | 1 | 29 |
| **Total** | **749** | **311** |

- Lo que se gana sale casi todo de los largos de hueso de la vista 3D; el resto quedó igual o un poco más lento,
  porque cada llamada al núcleo cruza en JSON. El recorrido es el caso peor (1 → 29 µs) y se puede arreglar.
- Comparado con el detector de pose (20–60 ms por cuadro en un teléfono viejo), la diferencia es de ~0,4 ms por cuadro
  en un computador (unos 1–2 ms en un teléfono viejo): poco frente al detector.
- Cosas de una vez: guardar una medición 0,18 → 1,6 ms; al abrir el perfil, 0,005 → 1 ms. No se notan.
- Carga: 14 → 34 ms (compilar el `.wasm`). Descarga: 194 → 302 KB comprimidos (+108 KB).
