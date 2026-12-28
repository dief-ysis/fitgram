//! Conteo de repeticiones: flexiones (CSEP), sentadillas (ACE), plancha en antebrazos (Strand 2014),
//! dominadas y fondos (traídas de fitgram-v1 de José, 26-nov-2026).
//!
//! Entrada: los Joints de esqueleto.mjs#toJoints (j2 en unidades de imagen corregidas por aspecto, y hacia
//! abajo = gravedad; j3 en metros o ausente; t en ms), en binario. Salida: el AnalyzerState de CONTRACT.md.
//! Diseño: un núcleo común (lado, visibilidad, suavizado, eventos, estado) + una máquina por prueba.
//!
//! Esta carpeta entra entera en la huella de las reglas (build.rs): cambiar una condición cambia la huella;
//! los comentarios y los espacios no. Para que la huella no dependa de cómo se escriben los textos de las
//! comillas simples, aquí no se usan literales de carácter.

use std::collections::VecDeque;

use serde_json::{json, Map, Value};

use crate::js::{hypot, redondear, valor_numero};

mod umbrales;
mod utiles;
mod medicion;
mod posicion;
mod nucleo;
mod repeticiones;
mod barra;
mod plancha;
use umbrales::*;
use utiles::*;
use medicion::*;
use posicion::*;
use nucleo::*;
use repeticiones::*;
use barra::*;
use plancha::*;

/* ------------------------------------------------------------------ analizador */

enum Maquina {
    Rep(Repeticiones),
    Barra(Barra),
    Plancha(Plancha),
}

impl Maquina {
    fn nueva(p: Prueba) -> Self {
        match p {
            p if p.sostenida() => Maquina::Plancha(Plancha::nueva(p)),
            Prueba::Pullup | Prueba::Dip => Maquina::Barra(Barra { rep: Repeticiones::nueva(p), off_since: None, last_eff: None }),
            _ => Maquina::Rep(Repeticiones::nueva(p)),
        }
    }
}

pub struct Analizador {
    prueba: Prueba,
    rodillas: bool,
    s: Nucleo,
    maq: Maquina,
    pre: Suavizador,
    pre_lado: Option<usize>,
    pre_t: f64,
    pre_vaiven: VecDeque<(f64, f64)>,
}

impl Analizador {
    pub fn nuevo(op: &Value) -> Result<Self, String> {
        let nombre = op.get("test").and_then(Value::as_str).unwrap_or("");
        let prueba = match nombre {
            "pushup" => Prueba::Pushup,
            "squat" => Prueba::Squat,
            "plank" => Prueba::Plank,
            "pullup" => Prueba::Pullup,
            "dip" => Prueba::Dip,
            "sideplank" => Prueba::SidePlank,
            "bridge" => Prueba::Bridge,
            "hang" => Prueba::Hang,
            "wallpush" => Prueba::WallPush,
            "inclinepush" => Prueba::InclinePush,
            "glutebridge" => Prueba::GluteBridge,
            "benchdip" => Prueba::BenchDip,
            "row" => Prueba::Row,
            _ => return Err(format!("createAnalyzer: unknown test \"{}\"", crate::js::texto(op.get("test").unwrap_or(&Value::Null)))),
        };
        let variante = match op.get("variant") {
            Some(v) if !v.is_null() => v.as_str() == Some("knees"),
            _ => op.get("sex").and_then(Value::as_str) == Some("F"),
        };
        let rodillas = prueba == Prueba::Pushup && variante;
        Ok(Analizador { prueba, rodillas, s: Nucleo::nuevo(prueba, rodillas), maq: Maquina::nueva(prueba), pre: Suavizador::nuevo(),
            pre_lado: None, pre_t: f64::NEG_INFINITY, pre_vaiven: VecDeque::new() })
    }

    fn claves(&self) -> usize {
        self.prueba.nsig()
    }

    /// Recorrido de la cadera respecto de las manos en el último stillSec (inicio de dominadas).
    fn vaiven(&mut self, ts: f64, sm: &Sig) -> f64 {
        if !matches!(self.prueba, Prueba::Pullup | Prueba::Hang) {
            return f64::NAN;
        }
        if fin(sm[HIPBAR]) {
            self.pre_vaiven.push_back((ts, sm[HIPBAR]));
        }
        while self.pre_vaiven.front().is_some_and(|f| ts - f.0 > c("pullup", "stillSec")) {
            self.pre_vaiven.pop_front();
        }
        if self.pre_vaiven.is_empty() {
            return f64::NAN;
        }
        let (lo, hi) = self.pre_vaiven.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), e| (lo.min(e.1), hi.max(e.1)));
        hi - lo
    }

    /// check(): ¿está bien la posición inicial? Devuelve la clave del texto, o None si está lista.
    fn revisar(&mut self, jn: Option<&Joints>, t: f64) -> Option<&'static str> {
        let jn = jn?;
        let ts = t / 1000.0;
        if !fin(ts) {
            return Some("notVisible");
        }
        if ts < self.pre_t {
            self.pre.reset();
            self.pre_lado = None;
            self.pre_vaiven.clear();
        }
        self.pre_t = ts;
        let lado = elegir_lado(&jn.j2, self.pre_lado);
        self.pre_lado = Some(lado);
        let (bueno, sig) = medir(jn, lado, self.prueba, self.rodillas);
        if !bueno {
            return Some("notVisible");
        }
        for k in 0..self.claves() {
            self.pre.push(k, ts, sig[k]);
        }
        let mut sm = [f64::NAN; NSIG];
        for (k, v) in sm.iter_mut().enumerate().take(self.claves()) {
            *v = self.pre.get(k);
        }
        let vaiven = self.vaiven(ts, &sm);
        problema(self.prueba, &sm, self.rodillas, vaiven)
    }

    fn reiniciar(&mut self) {
        self.s = Nucleo::nuevo(self.prueba, self.rodillas);
        self.maq = Maquina::nueva(self.prueba);
    }

    fn empezar(&mut self, t: f64) {
        self.reiniciar();
        let s = &mut self.s;
        s.started = true;
        s.start_eff = t / 1000.0;
        s.eff = s.start_eff;
        if self.prueba.sostenida() {
            s.fase = Fase::Waiting;
        } else {
            s.fase = Fase::Active;
            s.emit("start", t, texto("go"));
        }
    }

    fn actualizar(&mut self, jn: Option<&Joints>, t: f64) {
        let Some(jn) = jn else { return };
        if self.s.fase == Fase::Ended {
            return;
        }
        let ts = t / 1000.0;
        if !fin(ts) || self.s.last_t.is_some_and(|l| ts <= l) {
            return; // cuadro malo / que retrocede / repetido
        }
        let s = &mut self.s;
        if s.last_t.is_none() {
            s.start_eff = jmax(s.start_eff, ts - cm("startAnchorSec")); // start(t) marcado mucho antes del primer cuadro
        }
        let lado = elegir_lado(&jn.j2, s.lado);
        s.lado = Some(lado);
        let (bueno, sig) = medir(jn, lado, self.prueba, self.rodillas);
        let dt = s.last_t.map_or(0.0, |l| ts - l);
        let paso_dt = if dt > cm("gapFreezeSec") { cm("nominalFrameSec") } else { dt };
        s.last_t = Some(ts);
        s.frozen += dt - paso_dt; // un hueco largo cuenta como un cuadro nominal
        if !bueno {
            s.frozen += paso_dt; // los temporizadores y la máquina se congelan mientras no se ve
            let inicio = *s.bad_start.get_or_insert(ts);
            if s.started {
                if ts - inicio > cm("invisibleWarnSec") && s.visible {
                    s.visible = false;
                    s.emit("cue", t, texto("notVisible"));
                }
                if ts - inicio > cm("invisibleEndSec") {
                    s.fin_por("not_visible", t); // el reloj de la plancha queda en el último cuadro bueno
                }
            }
            return;
        }
        if s.bad_start.is_some_and(|b| ts - b > cm("voidCycleSec")) {
            match &mut self.maq {
                Maquina::Rep(r) => r.anular(s),
                Maquina::Barra(b) => b.rep.anular(s),
                Maquina::Plancha(_) => {}
            }
        }
        s.bad_start = None;
        s.visible = true;
        s.eff = ts - s.frozen;
        let n = self.prueba.nsig();
        for (k, &v) in sig.iter().enumerate().take(n) {
            s.sm.push(k, ts, v);
        }
        for k in 0..n {
            s.cur[k] = s.sm.get(k);
        }
        if s.started {
            let cur = s.cur;
            match &mut self.maq {
                Maquina::Rep(r) => r.paso(s, &cur, t),
                Maquina::Barra(b) => b.paso(s, &cur, t),
                Maquina::Plancha(p) => p.paso(s, &cur, t),
            }
        }
    }

    fn parar(&mut self, t: f64, mut razon: Value) -> Value {
        let s = &mut self.s;
        if s.fase != Fase::Ended {
            // Cuánto rato lleva sin llegar un cuadro: si la cámara se queda pegada, update() no se entera, y la
            // plancha se llevaría de regalo todo el rato que la app no vio. Se trata igual que no verla.
            let ts = t / 1000.0;
            let hueco = match s.last_t {
                Some(l) if fin(ts) => jmax(0.0, ts - l),
                _ => 0.0,
            };
            if hueco > cm("gapFreezeSec") {
                s.frozen += hueco - cm("nominalFrameSec"); // el hueco cuenta como un cuadro nominal, igual que en update()
                if hueco > cm("invisibleEndSec") {
                    s.visible = false;
                    razon = json!("not_visible");
                }
            }
            // El reloj no puede pasar del último cuadro. Si ahora no se ve a nadie, queda en el último valor bueno.
            if let Maquina::Plancha(p) = &mut self.maq {
                if s.started && s.bad_start.is_none() {
                    let tt = if hueco > cm("gapFreezeSec") { (s.last_t.unwrap_or(f64::NAN) + cm("nominalFrameSec")) * 1000.0 } else { t };
                    p.valor_al_parar(s, tt);
                }
            }
            s.terminar(razon, t);
        }
        s.estado()
    }
}

/// Lee los Joints del búfer: [op, t, hayJ2, hayJ3, 21 × (presente, x, y, z, v) de j2, 21 × lo mismo de j3].
fn leer(buf: &[f64]) -> Option<Joints> {
    if buf[2] == 0.0 {
        return None;
    }
    let punto = |base: usize, i: usize| {
        let b = &buf[base + i * 5..base + i * 5 + 5];
        P { pres: b[0] != 0.0, x: b[1], y: b[2], z: b[3], v: b[4] }
    };
    let j2 = std::array::from_fn(|i| punto(4, i));
    let j3 = (buf[3] != 0.0).then(|| std::array::from_fn(|i| punto(4 + NPUNTOS * 5, i)));
    Some(Joints { j2, j3 })
}

impl crate::objetos::Objeto for Analizador {
    fn metodo(&mut self, m: &str, a: &[Value]) -> Result<Value, String> {
        let t = a.first().and_then(Value::as_f64).unwrap_or(f64::NAN);
        match m {
            "start" => {
                self.empezar(t);
                Ok(Value::Null)
            }
            "state" => Ok(self.s.estado()),
            "stop" => Ok(self.parar(t, a.get(1).cloned().unwrap_or(json!("manual")))),
            _ => Err(format!("método desconocido: {m}")),
        }
    }

    /// buf[0] = 1: check() -> responde [ok, índice del texto]; 2: update() (el estado se pide aparte con "state").
    fn cuadro(&mut self, buf: &mut [f64]) -> Result<(), String> {
        let jn = leer(buf);
        let t = buf[1];
        if buf[0] == 1.0 {
            let r = if jn.is_none() { Some("notVisible") } else { self.revisar(jn.as_ref(), t) };
            buf[0] = if r.is_none() { 1.0 } else { 0.0 };
            buf[1] = indice(r.unwrap_or("ready")) as f64;
        } else {
            self.actualizar(jn.as_ref(), t);
        }
        Ok(())
    }
}

pub fn despachar(f: &str, _a: &dyn Fn(usize) -> Value) -> Option<Result<Value, String>> {
    Some(Ok(match f {
        "config" => config(),
        "mensajes" => Value::Array(MENSAJES.iter().map(|(_, v)| json!(v)).collect()),
        "codigo" => json!(include_str!(concat!(env!("OUT_DIR"), "/codigo_conteo.txt"))),
        _ => return None,
    }))
}
