/* ====================================================================
   FitGram — pantalla del árbol de habilidades (la lógica está en arbol.mjs).
   Se guarda aparte de las evaluaciones, en su propia clave de localStorage.
   ==================================================================== */

import * as Ar from './arbol.mjs';
import { $, esc } from './utiles.mjs';

const CLAVE = 'fitgram-arbol-v1';
const CLAVE_EN = 'fitgram-arbol-en';

let app = { show: () => {}, abrirJuego: () => {}, probarDominio: () => {} };
function conectarArbol(a) { app = a; }

function leer() {
  try { return new Set(JSON.parse(localStorage.getItem(CLAVE) || '[]')); } catch { return new Set(); }
}
/** Cuándo cambió el árbol (ms): al sincronizar gana el lado que lo cambió último. */
const leerEn = () => Number(localStorage.getItem(CLAVE_EN)) || 0;
function guardar(d, en = Date.now()) {
  try { localStorage.setItem(CLAVE, JSON.stringify([...d])); localStorage.setItem(CLAVE_EN, String(en)); } catch { /* sin almacenamiento */ }
}

const Arbol = {
  rama: 'empuje',

  open() { app.show('arbol'); this.render(); },

  render() {
    const dom = leer();
    const { total, hechos } = Ar.resumen(dom);
    $('arbol-sub').textContent = `Domina un ejercicio para desbloquear el siguiente. Llevas ${hechos} de ${total}.`;

    const tabs = $('arbol-ramas');
    tabs.innerHTML = '';
    for (const [k, r] of Object.entries(Ar.RAMAS)) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pill'; b.textContent = r.nombre;
      b.setAttribute('aria-pressed', String(k === this.rama));
      b.style.setProperty('--rama', r.color);
      b.addEventListener('click', () => { this.rama = k; this.render(); });
      tabs.appendChild(b);
    }

    const lista = $('arbol-lista');
    lista.innerHTML = '';
    lista.style.setProperty('--rama', Ar.RAMAS[this.rama].color);
    let nivel = 0;
    for (const n of Ar.nodosDeRama(this.rama)) {
      if (n.nivel !== nivel) {
        nivel = n.nivel;
        const h = document.createElement('div');
        h.className = 'lbl arbol-nivel';
        h.textContent = `Nivel ${nivel} · ${Ar.NIVELES[nivel - 1]} ${'★'.repeat(nivel)}`;
        lista.appendChild(h);
      }
      const st = Ar.estado(n.id, dom);
      const faltan = Ar.faltantes(n.id, dom);
      const el = document.createElement('div');
      el.className = `arbol-nodo ${st}${n.final ? ' final' : ''}${n.combo ? ' combo' : ''}`;
      el.innerHTML = `
        <div class="arbol-cab">
          <span class="arbol-ico" aria-hidden="true">${st === 'dominado' ? '✓' : st === 'bloqueado' ? '🔒' : '○'}</span>
          <span class="test-name">${esc(n.nombre)}</span>
          ${n.combo ? '<span class="arbol-tag">Combo</span>' : ''}
        </div>
        ${st === 'bloqueado' ? `<p class="small muted">Necesitas: ${esc(faltan.join(' y '))}</p>` : ''}
        ${n.meta ? `<p class="small">Meta: ${esc(n.meta)}</p>` : ''}
        ${n.prueba && st !== 'dominado' ? `<p class="small">Se demuestra con la cámara: ${n.prueba.unidad === 's' ? `${n.prueba.meta} segundos seguidos` : `${n.prueba.meta} repeticiones válidas`}${n.prueba.metaF && n.prueba.metaF !== n.prueba.meta ? ` (mujeres: ${n.prueba.metaF})` : ''} en una sesión.</p>` : ''}`;
      if (st !== 'bloqueado') {
        const row = document.createElement('div');
        row.className = 'arbol-acciones';
        // Con prueba: se demuestra con la cámara (ya no basta con decir «lo domino»). Desmarcar sigue siendo libre.
        if (n.prueba && st !== 'dominado') {
          const pr = document.createElement('button');
          pr.type = 'button'; pr.className = 'btn sm';
          pr.textContent = 'Probar que lo domino';
          pr.addEventListener('click', () => app.probarDominio(n));
          row.appendChild(pr);
        }
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'btn ghost sm';
        if (n.prueba && st !== 'dominado') b.hidden = true;
        b.textContent = st === 'dominado' ? 'Desmarcar' : 'Lo domino';
        b.addEventListener('click', () => {
          if (st === 'dominado') {
            const arrastra = Ar.alternar(n.id, dom).size < dom.size - 1;
            if (arrastra && !confirm('También se desmarcan los ejercicios que dependían de este. ¿Seguir?')) return;
          }
          guardar(Ar.alternar(n.id, dom)); this.render(); app.alCambiar?.();
        });
        row.appendChild(b);
        if (n.juego) {
          const j = document.createElement('button');
          j.type = 'button'; j.className = 'btn sm';
          j.textContent = 'Practicar en el juego';
          j.addEventListener('click', () => app.abrirJuego(n.juego));
          row.appendChild(j);
        }
        el.appendChild(row);
      }
      lista.appendChild(el);
    }
  },
};

export { Arbol, conectarArbol, leer, leerEn, guardar, CLAVE, CLAVE_EN };
