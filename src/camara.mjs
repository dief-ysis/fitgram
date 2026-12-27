/* ====================================================================
   FitGram — cámara: abrirla con la resolución que conviene a cada equipo.
   (separado de app.mjs el 27-nov-2026)
   ==================================================================== */

/** Teléfono (pantalla táctil chica) frente a tablet o computador. */
function esTelefono() {
  try { return matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600; } catch { return false; }
}

/** Espera a que `pred()` sea verdadero, o a que pasen `ms` milisegundos. */
function waitFor(pred, ms) {
  return new Promise((res) => {
    const t0 = performance.now();
    const f = () => (pred() || performance.now() - t0 > ms ? res() : setTimeout(f, 50));
    f();
  });
}

async function openCameraStream(facing) {
  const md = navigator.mediaDevices;
  if (!md?.getUserMedia) throw new Error('getUserMedia no disponible');
  return md.getUserMedia({
    audio: false,
    // En teléfonos, 640x360: MediaPipe igual achica la imagen a 256x256 para detectar, así que más píxeles solo
    // cuestan copiarlos a la GPU en cada cuadro, y eso pesa en los teléfonos viejos (26-dic; antes 960x540).
    // Tablets y computadores siguen en 1280x720 (27-nov).
    video: esTelefono()
      ? { facingMode: facing, width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 30 } }
      : { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
  });
}

export { esTelefono, waitFor, openCameraStream };
