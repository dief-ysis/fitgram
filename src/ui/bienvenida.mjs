/* ====================================================================
   FitGram — pantalla de bienvenida (edad y sexo).
   ==================================================================== */

import { AGE_RANGE, coversAge } from '../dominio/baremos.mjs';
import { S } from './contexto.mjs';
import { $ } from './utiles.mjs';

function renderOnb() {
  const ages = $('age-pills');
  ages.innerHTML = '';
  // El rango sale de un solo lugar (AGE_RANGE en baremos.mjs): botones y textos lo leen de ahí.
  for (const el of document.querySelectorAll('.age-range')) el.textContent = `${AGE_RANGE.min} a ${AGE_RANGE.max}`;
  for (let a = AGE_RANGE.min; a <= AGE_RANGE.max; a++) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pill'; b.textContent = String(a);
    b.setAttribute('aria-pressed', String(S.profile.age === a));
    b.addEventListener('click', () => { S.profile.age = a; renderOnb(); });
    ages.appendChild(b);
  }
  const sexes = $('sex-pills');
  sexes.innerHTML = '';
  for (const [k, l] of [['F', 'Mujer'], ['M', 'Hombre']]) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'pill'; b.textContent = l;
    b.setAttribute('aria-pressed', String(S.profile.sex === k));
    b.addEventListener('click', () => { S.profile.sex = k; renderOnb(); });
    sexes.appendChild(b);
  }
  // Bienvenida: solo la primera vez (HU-05). Después vive en Ajustes.
  $('onb-welcome').hidden = !!S.settings.welcomed || S.stand;
  $('onb-other').hidden = !S.stand;
  if (S.stand) {
    const inp = $('onb-age-num');
    const fuera = S.profile.age != null && !coversAge(S.profile.age);
    if (document.activeElement !== inp) inp.value = fuera ? String(S.profile.age) : '';
  }
  const ok = !!(S.profile.age && S.profile.sex);
  $('btn-onb').disabled = !ok;
  $('onb-hint').textContent = !S.profile.age ? 'Elige tu edad.'
    : !S.profile.sex ? 'Elige tu sexo para usar la tabla correcta.'
      : !coversAge(S.profile.age) ? `Fuera de ${AGE_RANGE.min} a ${AGE_RANGE.max} años no hay tabla: vas a ver el conteo, no la categoría.`
        : '';
}

export { renderOnb };
