use super::*;

/* ------------------------------------------------------------------ utilidades */

pub(super) const DEG: f64 = 180.0 / std::f64::consts::PI;

pub(super) fn fin(v: f64) -> bool {
    v.is_finite()
}
/// Math.max / Math.min de JS: NaN gana.
pub(super) fn jmax(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else { a.max(b) }
}
pub(super) fn jmin(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { f64::NAN } else { a.min(b) }
}
/// Redondeo a una décima; NaN (null en JS) si no es finito.
pub(super) fn r1(v: f64) -> f64 {
    if fin(v) { redondear(v * 10.0) / 10.0 } else { f64::NAN }
}
pub(super) fn num_o_nulo(v: f64) -> Value {
    if fin(v) { valor_numero(v) } else { Value::Null }
}

#[derive(Clone, Copy, Default)]
pub(super) struct P {
    pub(super) pres: bool,
    pub(super) x: f64,
    pub(super) y: f64,
    pub(super) z: f64,
    pub(super) v: f64,
}

/// Ángulo interior en b (grados); usa z solo si los tres puntos la tienen. NaN si un segmento es degenerado.
pub(super) fn angulo(a: &P, b: &P, cc: &P) -> f64 {
    let tres = fin(a.z) && fin(b.z) && fin(cc.z);
    let u = [a.x - b.x, a.y - b.y, if tres { a.z - b.z } else { 0.0 }];
    let w = [cc.x - b.x, cc.y - b.y, if tres { cc.z - b.z } else { 0.0 }];
    let n = hypot(&u) * hypot(&w);
    if !(n > 1e-9) {
        return f64::NAN;
    }
    jmax(-1.0, jmin(1.0, (u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / n)).acos() * DEG
}

/// Señales de cada cuadro (NaN = null en JS).
pub(super) const ELBOW: usize = 0;
pub(super) const KNEE: usize = 1;
pub(super) const HIP: usize = 2;
pub(super) const LINE: usize = 3;
pub(super) const TORSO: usize = 4;
pub(super) const TILT: usize = 5;
pub(super) const DEV: usize = 6;
pub(super) const HIPKNEE: usize = 7;
pub(super) const HIPH: usize = 8;
pub(super) const SIDEVIEW: usize = 9;
pub(super) const HANDY: usize = 10;
pub(super) const CHINY: usize = 11;
pub(super) const TL: usize = 12;
pub(super) const HANDSH: usize = 13;
pub(super) const HIPBAR: usize = 14;
pub(super) const SHEL: usize = 15;
pub(super) const LIFT: usize = 16;
pub(super) const NSIG: usize = 17;
pub(super) type Sig = [f64; NSIG];

/// Mediana en ventana de tiempo por señal; resiste t irregulares y saltos.
#[derive(Default)]
pub(super) struct Suavizador {
    pub(super) b: Vec<VecDeque<(f64, f64)>>,
}

impl Suavizador {
    pub(super) fn nuevo() -> Self {
        Suavizador { b: (0..NSIG).map(|_| VecDeque::new()).collect() }
    }
    pub(super) fn push(&mut self, k: usize, t: f64, v: f64) {
        let (seg, max) = (cm("smoothSec"), cm("smoothMax"));
        let b = &mut self.b[k];
        if fin(v) {
            b.push_back((t, v));
        }
        while let Some(&(t0, _)) = b.front() {
            if t - t0 > seg || b.len() as f64 > max {
                b.pop_front();
            } else {
                break;
            }
        }
    }
    pub(super) fn get(&self, k: usize) -> f64 {
        let b = &self.b[k];
        if b.is_empty() {
            return f64::NAN;
        }
        let mut s: Vec<f64> = b.iter().map(|x| x.1).collect();
        s.sort_by(|p, q| p.partial_cmp(q).unwrap_or(std::cmp::Ordering::Equal));
        let m = s.len() >> 1;
        if s.len() & 1 == 1 { s[m] } else { (s[m - 1] + s[m]) / 2.0 }
    }
    pub(super) fn reset(&mut self) {
        for b in &mut self.b {
            b.clear();
        }
    }
}
