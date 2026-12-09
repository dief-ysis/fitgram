# fitgram-api (backend en Go)

Cuentas y avance sincronizado de FitGram. Corre en el servidor R430 (Debian 13), detrás de Tailscale.

## API

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/api/salud` | Responde `{"estado":"ok"}` |
| POST | `/api/registro` | `{apodo, clave}` → crea la cuenta y entrega `{token, expira}` |
| POST | `/api/sesion` | `{apodo, clave}` → `{token, expira}` |
| DELETE | `/api/sesion` | Cierra la sesión del token |
| GET | `/api/avance` | `{version, datos}` del usuario (versión 0 y `null` si no hay nada) |
| PUT | `/api/avance` | `{version, datos}` → guarda si `version` es la vigente; si no, **409** con lo último |

Las rutas de avance piden `Authorization: Bearer <token>`.

- Solo se guarda un apodo y la clave cifrada con bcrypt: sin correo ni nombre (Ley 21.719).
- Los tokens se guardan como hash SHA-256 y duran 90 días.
- `datos` es un objeto JSON que arma la app (perfil, resultados, historial, árbol), hasta 512 KB.

## Correr

```bash
go test ./...
FITGRAM_DIR=./datos FITGRAM_DIRECCION=127.0.0.1:8080 FITGRAM_ORIGEN=https://dief-ysis.github.io go run .
```

Sin Go instalado se puede usar Docker:
`docker run --rm -v "$PWD":/src -w /src golang:1.26 go test ./...`
