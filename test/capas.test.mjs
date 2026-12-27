/**
 * Reglas de la arquitectura por capas (docs/ARQUITECTURA.md). De adentro hacia afuera:
 *   dominio/     reglas puras (sobre el núcleo en Rust): no saben de pantallas, almacenamiento ni red
 *   aplicacion/  casos de uso: reciben el almacenamiento y el servidor por parámetro
 *   infra/       adaptadores: localStorage, fetch
 *   ui/          pantallas: lo único que toca el DOM
 * Cada capa importa solo hacia adentro. Los módulos sueltos en src/ todavía no tienen capa (se van moviendo);
 * los que ya son lógica pura se pueden usar desde dominio y aplicacion.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { modulosEnDisco } from '../build.mjs';

const CAPAS = ['dominio', 'aplicacion', 'infra', 'ui'];
const PUEDE = {
  dominio: ['dominio'],
  aplicacion: ['dominio', 'aplicacion'],
  infra: ['dominio', 'infra'],
  ui: ['dominio', 'aplicacion', 'infra', 'ui'],
};
// Sueltos que ya son lógica pura (sin DOM, almacenamiento ni red): se pueden importar desde adentro.
const PUROS = ['nucleo', 'history', 'arbol', 'pruebas', 'norms', 'validation', 'utiles', 'skeleton'];
const PROHIBIDO = { dominio: /\b(document|window|localStorage|fetch)\b/, aplicacion: /\b(document|window|localStorage|fetch)\s*[.(]/ };

const capaDe = (m) => (CAPAS.includes(m.split('/')[0]) ? m.split('/')[0] : null);

test('cada capa importa solo hacia adentro', () => {
  const malos = [];
  for (const m of modulosEnDisco()) {
    const capa = capaDe(m);
    if (!capa) continue;
    const src = readFileSync(new URL(`../src/${m}.mjs`, import.meta.url), 'utf8');
    for (const [, ruta] of src.matchAll(/^import .* from '(\.\.?\/[\w/.-]+)\.mjs';$/gm)) {
      const d = posix.normalize(posix.join(posix.dirname(m), ruta));
      const cd = capaDe(d);
      const ok = cd ? PUEDE[capa].includes(cd) : capa === 'ui' || PUROS.includes(d);
      if (!ok) malos.push(`${m} → ${d}`);
    }
    if (PROHIBIDO[capa]?.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''))) malos.push(`${m} usa el DOM, localStorage o la red`);
  }
  assert.deepEqual(malos, []);
});

test('los módulos sueltos no importan de ui/ (las pantallas no son una dependencia)', () => {
  const malos = [];
  for (const m of modulosEnDisco().filter((x) => !capaDe(x) && x !== 'app')) {
    const src = readFileSync(new URL(`../src/${m}.mjs`, import.meta.url), 'utf8');
    if (/from '\.\/ui\//.test(src)) malos.push(m);
  }
  assert.deepEqual(malos, []);
});
