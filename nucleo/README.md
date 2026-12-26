# Núcleo de FitGram en Rust

La lógica pura de la app (la que no toca cámara, pantalla ni almacenamiento) se
está pasando a Rust, compilada a WebAssembly. JS queda como capa delgada:
cámara, MediaPipe, dibujo, pantallas y `localStorage`.

## Arquitectura

```
nucleo/src/<área>.rs   lógica en Rust normal, con sus #[test]
nucleo/src/abi.rs      única puerta a JS: nombre + argumentos JSON -> JSON
src/nucleo-wasm.mjs    el .wasm en base64 (generado, no editar)
src/nucleo.mjs         adaptador: llamar('area.funcion', ...args)
src/<área>.mjs         mantiene su API de siempre y delega en llamar()
```

Cada módulo JS conserva sus exportaciones, así el resto de la app no cambia y
las pruebas de `test/` (las mismas de antes) confirman que Rust da lo mismo.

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
| arbol, nube (combinar), history, norms | pendiente: lógica pura, siguen primero |
| calidad, estabilizar, recorrido, exercises, orientation | pendiente: conteo y ángulos, por cuadro |
| validation, game, synth | pendiente |
| app, pantallas, camara, sonido, sensors, skeleton (dibujo) | se quedan en JS |
