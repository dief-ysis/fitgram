# Instalar fitgram-api en el R430

Desde el PC de David (con Tailscale activo):

```bash
./despliegue/compilar.sh
scp despliegue/fitgram-api despliegue/fitgram-api.service USUARIO@fitgram-server:/tmp/
```

En el servidor (`ssh USUARIO@fitgram-server`):

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin fitgram
sudo install -m 755 /tmp/fitgram-api /usr/local/bin/fitgram-api
sudo install -m 644 /tmp/fitgram-api.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now fitgram-api
curl -s http://127.0.0.1:8080/api/salud      # {"estado":"ok"}
```

## Publicarlo con HTTPS

La app está en GitHub Pages (HTTPS), así que el navegador solo acepta un servidor con HTTPS.
**Tailscale Funnel** lo da sin abrir puertos en el router de Elías:

```bash
sudo tailscale funnel --bg 8080
tailscale funnel status   # muestra la dirección https://fitgram-server.<algo>.ts.net
```

- Esa dirección va en la app: Ajustes → Cuenta → Servidor.
- Funnel hay que activarlo una vez en la consola de Tailscale (Access controls → Funnel).
- El firewall (ufw) no necesita cambios: Funnel entra por el túnel de Tailscale.

## Actualizar

```bash
./despliegue/compilar.sh && scp despliegue/fitgram-api USUARIO@fitgram-server:/tmp/
ssh USUARIO@fitgram-server 'sudo install -m 755 /tmp/fitgram-api /usr/local/bin/ && sudo systemctl restart fitgram-api'
```

## Respaldo de la base

```bash
sudo sqlite3 /var/lib/fitgram/fitgram.db ".backup '/var/lib/fitgram/respaldo-$(date +%F).db'"
```

## Respaldo diario

Copia la base todos los días a las 4:00 en `/var/backups/fitgram/` y deja las últimas 14.
`VACUUM INTO` hace una copia consistente aunque la API esté escribiendo.

```sh
sudo apt install -y sqlite3
sudo cp fitgram-respaldo.service fitgram-respaldo.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now fitgram-respaldo.timer
sudo systemctl start fitgram-respaldo.service   # primera copia, para probar
ls -l /var/backups/fitgram/
```

Para restaurar: `sudo systemctl stop fitgram-api`, copiar el respaldo sobre
`/var/lib/fitgram/fitgram.db` (dueño `fitgram`), y `sudo systemctl start fitgram-api`.
