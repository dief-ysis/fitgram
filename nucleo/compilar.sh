#!/bin/sh
# Compila el núcleo a WebAssembly (con Docker, sin instalar Rust) y lo deja
# en wasm/fitgram_nucleo.wasm; build.mjs pone en index.html la línea que lo carga.
# Uso: sh nucleo/compilar.sh  (desde la raíz del repo). Con --probar corre cargo test.
set -e
cd "$(dirname "$0")"
CACHE="${CARGO_CACHE:-$HOME/.cache/fitgram-cargo}"
mkdir -p "$CACHE"
correr() { docker run --rm -u "$(id -u):$(id -g)" -e CARGO_HOME=/cargo -v "$CACHE":/cargo -v "$PWD":/n -w /n rust:1-slim sh -c "$1"; }
if [ "$1" = "--probar" ]; then correr "cargo test -q"; exit; fi
correr "rustup target add wasm32-unknown-unknown >/dev/null 2>&1 || true; cargo build -q --release --target wasm32-unknown-unknown"
# wasm-opt (Binaryen) achica el resultado un ~18 % más. La imagen se arma una sola vez.
if ! docker image inspect fitgram-binaryen >/dev/null 2>&1; then
  printf 'FROM debian:trixie-slim\nRUN apt-get update -qq && apt-get install -y -qq binaryen && rm -rf /var/lib/apt/lists/*\n' | docker build -q -t fitgram-binaryen - >/dev/null
fi
WASM=target/wasm32-unknown-unknown/release/fitgram_nucleo.wasm
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD":/n -w /n fitgram-binaryen \
  wasm-opt -Oz --all-features --strip-producers --strip-debug "$WASM" -o target/fitgram_nucleo.opt.wasm
cp target/fitgram_nucleo.opt.wasm ../wasm/fitgram_nucleo.wasm
echo "wasm/fitgram_nucleo.wasm: $(wc -c < ../wasm/fitgram_nucleo.wasm) bytes"
