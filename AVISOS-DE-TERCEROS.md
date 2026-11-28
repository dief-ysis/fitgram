# Avisos de terceros

FitGram incluye estos componentes de terceros. Cada uno conserva su licencia;
el «Todos los derechos reservados» de `LICENSE` cubre solo el código propio.

## MediaPipe Tasks Vision 1.1.0 (Google)

- Archivos: `lib/vision_bundle.mjs`, `lib/vision_wasm_internal.js`,
  `wasm/vision_wasm_internal.wasm`, `models/pose_landmarker_lite.task` y
  `models/pose_landmarker_full.task`.
- Origen: paquete npm `@mediapipe/tasks-vision@1.1.0` y modelos Pose Landmarker
  de MediaPipe.
- Licencia: Apache License 2.0, texto completo en `licencias/Apache-2.0.txt`.
- Copyright Google LLC.
- **Modificación:** `lib/vision_bundle.mjs` está modificado por FitGram para
  desactivar el envío de estadísticas de uso (`Logger.flush` vacía su cola). El
  archivo lo indica en su primera línea. Los demás archivos van sin cambios.
- La licencia Apache 2.0 no da derecho a usar las marcas de Google ni de
  MediaPipe.

## Tipografía Barlow (The Barlow Project Authors)

- Archivos: `fonts/barlow-*.woff2` y `fonts/barlow-condensed-*.woff2`.
- Licencia: SIL Open Font License 1.1, texto completo en
  `licencias/OFL-Barlow.txt`.
