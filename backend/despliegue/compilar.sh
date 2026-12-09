#!/bin/sh
# Compila el ejecutable para el R430 (Linux x86-64) sin instalar Go: usa Docker.
set -eu
cd "$(dirname "$0")/.."
docker run --rm -u "$(id -u):$(id -g)" -e HOME=/tmp -e GOFLAGS=-buildvcs=false \
  -e CGO_ENABLED=0 -e GOOS=linux -e GOARCH=amd64 \
  -v "$PWD":/src -w /src golang:1.26 go build -trimpath -ldflags="-s -w" -o despliegue/fitgram-api .
ls -lh despliegue/fitgram-api
