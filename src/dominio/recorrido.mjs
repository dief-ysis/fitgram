/* ====================================================================
   FitGram — medidor de recorrido (29-nov-2026, pedido de Elías).

   Durante la prueba, una barra al costado muestra cuánto bajó la persona en la
   repetición y dónde está la meta que la hace válida. El arco del ángulo ya
   existía, pero en el celular casi no se notaba cuánto faltaba.

   La meta sale de los mismos umbrales que usa el conteo (EX_CONFIG): el medidor
   no decide nada, solo muestra lo que el conteo ya mira.
     flexiones y fondos  ángulo del codo, de brazos estirados a ~90°
     sentadillas         altura de la cadera respecto de la rodilla (paralelo);
                         si no se ve, el ángulo de la rodilla
   La plancha y las dominadas no tienen recorrido que mostrar (una es un tiempo,
   la otra se juzga por el mentón).
   ==================================================================== */

import { EX_CONFIG } from './ejercicios.mjs';

import { llamar, crearObjeto } from './nucleo.mjs';

// La cuenta vive en el núcleo en Rust (nucleo/src/recorrido.rs); el dibujo se queda aquí.

/** Las metas del conteo que mira el medidor (salen de EX_CONFIG, la misma fuente que el conteo). */
const metas = (test) => ({ bottomElbow: EX_CONFIG[test]?.bottomElbow ?? null, parallelTol: EX_CONFIG.squat.parallelTol, bottomKnee: EX_CONFIG.squat.bottomKnee });

/**
 * Cuánto del recorrido lleva la persona: 0 = arriba, 1 = justo en la meta; puede pasar de 1 (más profundo que la meta).
 * @returns {number|null} null si la prueba no tiene recorrido o falta la señal
 */
function progreso(test, m) {
  if (!m) return null;
  return llamar('recorrido.progreso', test ?? null, m, metas(test));
}

/** Guarda lo más profundo de la repetición en curso; se reinicia al volver arriba. */
function crearMarca() {
  const o = crearObjeto('recorrido.marca');
  return {
    actualizar(p) {
      const b = o.bufer(1);
      b[0] = p == null ? NaN : +p;
      return o.cuadro(1)[0];
    },
    reset() { o.llamar('reset'); },
    soltar() { o.soltar(); },
  };
}

/**
 * Dibuja la barra a la derecha del área del video.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{x:number,y:number,w:number,h:number}} rect  área visible del video, en px de CSS
 * @param {number} p      progreso actual (0..1+)
 * @param {number} maxRep lo más profundo de esta repetición
 */
function dibujarRecorrido(ctx, rect, p, maxRep) {
  // Entre el contador de arriba y la vista 3D de abajo (que ocupa el último ~40 % del escenario).
  const H = Math.round(rect.h * 0.36), W = Math.max(14, Math.round(rect.w * 0.035));
  const x = Math.round(rect.x + rect.w - W - 14), y0 = Math.round(rect.y + rect.h * 0.2);
  const tope = 1.25;                               // la barra muestra hasta 25 % más profundo que la meta
  const yDe = (v) => y0 + (Math.min(tope, Math.max(0, v)) / tope) * H;
  const yMeta = yDe(1), llego = maxRep >= 1;
  ctx.save();
  // fondo
  ctx.fillStyle = 'rgba(8,12,18,0.55)';
  ctx.fillRect(x - 3, y0 - 3, W + 6, H + 6);
  // relleno desde arriba (bajar = llenar)
  ctx.fillStyle = llego ? '#3FBF7F' : '#2F9BD3';
  ctx.fillRect(x, y0, W, yDe(p) - y0);
  // lo más profundo de la repetición
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.fillRect(x - 3, yDe(maxRep) - 1.5, W + 6, 3);
  // meta
  ctx.strokeStyle = llego ? '#3FBF7F' : '#FFFFFF';
  ctx.lineWidth = 2.5;
  ctx.setLineDash?.([5, 4]);
  ctx.beginPath(); ctx.moveTo(x - 8, yMeta); ctx.lineTo(x + W + 4, yMeta); ctx.stroke();
  ctx.setLineDash?.([]);
  // textos
  ctx.font = '700 12px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,12,18,0.85)';
  const txt = (t, ty, col) => { ctx.strokeText(t, x - 10, ty); ctx.fillStyle = col; ctx.fillText(t, x - 10, ty); };
  txt(llego ? 'META ✓' : 'META', yMeta, llego ? '#3FBF7F' : '#FFFFFF');
  txt(`${Math.round(Math.min(p, tope) * 100)} %`, y0 + 8, '#FFFFFF');
  ctx.restore();
}

export { progreso, crearMarca, dibujarRecorrido };
