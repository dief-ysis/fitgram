//! Estabilizar el DIBUJO cuando una parte del cuerpo no se ve (27-nov-2026).
//!
//! Si un punto se ve poco, se dibuja donde estaba la última vez que se vio bien,
//! relativo a la cadera, durante un rato corto. Después se deja de inventar.
//! SOLO para lo que se dibuja: el conteo no pasa por aquí.
//!
//! Y largos de hueso fijos en el 3D (29-nov-2026): un cuerpo no cambia de largo,
//! así que se aprende la mediana de cada hueso y se rehace el esqueleto desde la
//! pelvis conservando la DIRECCIÓN de cada hueso (los ángulos no cambian).
//!
//! Formato de un punto en el búfer: [presente, x, y, z, visibilidad] (5 f64).
//! `presente` = 0 si el punto es null; al responder, 2 marca un punto cambiado.

use serde_json::{json, Value};
use std::collections::VecDeque;

use crate::calidad::mediana;
use crate::js::{campo, numero};

const CADERAS: [usize; 2] = [23, 24];
const P: usize = 5;

#[derive(Clone, Copy)]
struct Punto {
    presente: bool,
    x: f64,
    y: f64,
    z: f64,
    v: f64,
}

fn leer(buf: &[f64], ini: usize, n: usize) -> Vec<Punto> {
    (0..n)
        .map(|i| {
            let b = &buf[ini + i * P..ini + (i + 1) * P];
            Punto { presente: b[0] != 0.0, x: b[1], y: b[2], z: b[3], v: b[4] }
        })
        .collect()
}

fn escribir(buf: &mut [f64], ini: usize, i: usize, p: &Punto) {
    let b = &mut buf[ini + i * P..ini + (i + 1) * P];
    b[0] = 2.0;
    b[1] = p.x;
    b[2] = p.y;
    b[3] = p.z;
    b[4] = p.v;
}

/// `Math.max` de JS: si alguno es NaN, NaN.
fn max_js(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else { a.max(b) }
}

fn opcion(op: &Value, k: &str, def: f64) -> f64 {
    let v = campo(op, k);
    if v.is_number() { numero(v) } else { def }
}

#[derive(Clone, Copy)]
struct Memoria {
    dx: f64,
    dy: f64,
    dz: f64,
    t: f64,
}

pub struct Estabilizador {
    vis_min: f64,
    hold_ms: f64,
    vis_sostenido: f64,
    mem: [Vec<Option<Memoria>>; 2],
    ultimo_t: f64,
}

impl Estabilizador {
    pub fn nuevo(op: &Value) -> Self {
        Estabilizador {
            vis_min: opcion(op, "visMin", 0.5),
            hold_ms: opcion(op, "holdMs", 700.0),
            vis_sostenido: opcion(op, "visSostenido", 0.45),
            mem: [vec![], vec![]],
            ultimo_t: f64::NEG_INFINITY,
        }
    }

    fn reiniciar(&mut self) {
        self.mem = [vec![], vec![]];
        self.ultimo_t = f64::NEG_INFINITY;
    }

    fn visto(&self, p: &Punto) -> bool {
        p.presente && p.v >= self.vis_min && p.x.is_finite() && p.y.is_finite()
    }

    /// Centro de caderas, o None si no se ven.
    fn centro(&self, pts: &[Punto]) -> Option<(f64, f64, f64)> {
        let vis: Vec<&Punto> = CADERAS.iter().filter_map(|&i| pts.get(i)).filter(|p| self.visto(p)).collect();
        if vis.is_empty() {
            return None;
        }
        let n = vis.len() as f64;
        let z = if vis.iter().all(|p| p.z.is_finite()) { vis.iter().map(|p| p.z).sum::<f64>() / n } else { 0.0 };
        Some((vis.iter().map(|p| p.x).sum::<f64>() / n, vis.iter().map(|p| p.y).sum::<f64>() / n, z))
    }

    fn capa(&mut self, buf: &mut [f64], ini: usize, n: usize, k: usize, t: f64) {
        let pts = leer(buf, ini, n);
        let c = self.centro(&pts);
        let mut mem = std::mem::take(&mut self.mem[k]);
        if mem.len() < n {
            mem.resize(n, None);
        }
        for (i, p) in pts.iter().enumerate() {
            if !p.presente {
                continue;
            }
            if self.visto(p) {
                if let Some(c) = c {
                    mem[i] = Some(Memoria { dx: p.x - c.0, dy: p.y - c.1, dz: if p.z.is_finite() { p.z - c.2 } else { 0.0 }, t });
                }
                continue;
            }
            let (Some(m), Some(c)) = (mem[i], c) else { continue };
            if t - m.t > self.hold_ms {
                continue;
            }
            let q = Punto { presente: true, x: c.0 + m.dx, y: c.1 + m.dy, z: c.2 + m.dz, v: max_js(p.v, self.vis_sostenido) };
            escribir(buf, ini, i, &q);
        }
        self.mem[k] = mem;
    }
}

impl crate::objetos::Objeto for Estabilizador {
    fn metodo(&mut self, m: &str, _a: &[Value]) -> Result<Value, String> {
        match m {
            "reiniciar" => {
                self.reiniciar();
                Ok(Value::Null)
            }
            _ => Err(format!("método desconocido: {m}")),
        }
    }

    /// Búfer: [t, nLm, nWorld, puntos lm…, puntos world…]; n = −1 si la capa no es un arreglo.
    fn cuadro(&mut self, buf: &mut [f64]) -> Result<(), String> {
        let t = if buf[0].is_finite() { buf[0] } else { self.ultimo_t };
        if t < self.ultimo_t {
            self.reiniciar();
        }
        self.ultimo_t = t;
        let (nl, nw) = (buf[1], buf[2]);
        let mut ini = 3;
        if nl >= 0.0 {
            self.capa(buf, ini, nl as usize, 0, t);
            ini += nl as usize * P;
        }
        if nw >= 0.0 {
            self.capa(buf, ini, nw as usize, 1, t);
        }
        Ok(())
    }
}

/// Huesos H36M en orden desde la raíz: [padre, hijo].
const HUESOS: [(usize, usize); 16] = [
    (0, 1), (1, 2), (2, 3), (0, 4), (4, 5), (5, 6),
    (0, 7), (7, 8), (8, 9), (9, 10), (8, 11), (11, 12), (12, 13), (8, 14), (14, 15), (15, 16),
];
/// Pares izquierda/derecha (índices en HUESOS) que deben medir lo mismo.
const PARES: [(usize, usize); 6] = [(0, 3), (1, 4), (2, 5), (10, 13), (11, 14), (12, 15)];

pub struct Largos {
    vis_min: f64,
    ventana: usize,
    min_muestras: usize,
    muestras: Vec<VecDeque<f64>>,
}

impl Largos {
    pub fn nuevo(op: &Value) -> Self {
        Largos {
            vis_min: opcion(op, "visMin", 0.5),
            ventana: opcion(op, "ventana", 150.0) as usize,
            min_muestras: opcion(op, "minMuestras", 8.0) as usize,
            muestras: vec![VecDeque::new(); HUESOS.len()],
        }
    }

    fn bien(&self, p: &Punto) -> bool {
        p.presente && p.x.is_finite() && p.y.is_finite() && p.v >= self.vis_min
    }

    pub fn largos(&self) -> Vec<Option<f64>> {
        let med: Vec<Option<f64>> = self
            .muestras
            .iter()
            .map(|xs| (xs.len() >= self.min_muestras).then(|| mediana(&xs.iter().copied().collect::<Vec<_>>())))
            .collect();
        let mut out = med.clone();
        for &(i, j) in &PARES {
            match (med[i], med[j]) {
                (Some(a), Some(b)) => {
                    out[i] = Some((a + b) / 2.0);
                    out[j] = out[i];
                }
                (Some(a), None) => out[j] = Some(a),
                (None, Some(b)) => out[i] = Some(b),
                _ => {}
            }
        }
        out
    }
}

impl crate::objetos::Objeto for Largos {
    fn metodo(&mut self, m: &str, _a: &[Value]) -> Result<Value, String> {
        match m {
            "reiniciar" => {
                self.muestras = vec![VecDeque::new(); HUESOS.len()];
                Ok(Value::Null)
            }
            "largos" => Ok(json!(self.largos().into_iter().map(|x| x.map(crate::js::valor_numero)).collect::<Vec<_>>())),
            _ => Err(format!("método desconocido: {m}")),
        }
    }

    /// Búfer: [n, puntos…] con z ya como `z || 0`. Responde los hijos rehechos.
    fn cuadro(&mut self, buf: &mut [f64]) -> Result<(), String> {
        let n = buf[0] as usize;
        let pts = leer(buf, 1, n);
        let largo = |a: &Punto, b: &Punto| crate::js::hypot(&[a.x - b.x, a.y - b.y, a.z - b.z]);
        for (k, &(a, b)) in HUESOS.iter().enumerate() {
            if self.bien(&pts[a]) && self.bien(&pts[b]) {
                let l = largo(&pts[a], &pts[b]);
                if l > 1e-4 {
                    self.muestras[k].push_back(l);
                    if self.muestras[k].len() > self.ventana {
                        self.muestras[k].pop_front();
                    }
                }
            }
        }
        let ls = self.largos();
        let mut out = pts.clone();
        for (k, &(a, b)) in HUESOS.iter().enumerate() {
            let (Some(l), pa, pb) = (ls[k], &pts[a], &pts[b]) else { continue };
            if !pa.presente || !pb.presente || ![pa.x, pa.y, pb.x, pb.y].iter().all(|v| v.is_finite()) {
                continue;
            }
            let (dx, dy, dz) = (pb.x - pa.x, pb.y - pa.y, pb.z - pa.z);
            let nn = crate::js::hypot(&[dx, dy, dz]);
            if !(nn > 1e-6) {
                continue;
            }
            let base = out[a];
            out[b].x = base.x + (dx / nn) * l;
            out[b].y = base.y + (dy / nn) * l;
            out[b].z = base.z + (dz / nn) * l;
            escribir(buf, 1, b, &out[b]);
        }
        Ok(())
    }
}
