//! Orientación (traído de fitgram-v1 de José, 13-nov-2026): inclinación del teléfono →
//! dirección de la gravedad en la imagen de la cámara → corrección de la pose.
//!
//! Los sistemas de referencia, lo que hace cada plataforma (signo del acelerómetro en
//! iOS, ángulos de pantalla cambiados en Safari 16.4, cuadros girados con la rotación
//! bloqueada) y de dónde sale cada umbral están explicados en src/dominio/orientacion.mjs,
//! que es la puerta de JS a este módulo. Aquí va la lógica, igual cuadro a cuadro.
//!
//! Convenciones: APARATO (W3C), PANTALLA (aparato girado por el ángulo de pantalla),
//! IMAGEN (x a la derecha, y hacia abajo, z alejándose). down = −up en ejes de imagen;
//! roll = atan2(down.x, down.y); pitch = asin(−down.z). Cámara derecha: roll 0, pitch 0.

use serde_json::{json, Map, Value};

use crate::js::{campo, numero, redondear, texto_numero, valor_numero, verdadero};

/* ------------------------------------------------------------------ configuración */

// Estimador con sensores
const WINDOW_MS: f64 = 800.0;
const MAX_SAMPLES: usize = 64;
const MIN_SAMPLES: usize = 6;
const MIN_SPAN_MS: f64 = 350.0;
const MIN_SENSOR_EVENTS: u32 = 3;
const STALE_MS: f64 = 1500.0;
const STILL_ROT_RATE: f64 = 3.0;
const STILL_UP_SPREAD: f64 = 1.2;
const STILL_ACC_STD: f64 = 0.35;
const GRAVITY_MIN: f64 = 8.3;
const GRAVITY_MAX: f64 = 11.3;
const ACCEL_AGREE: f64 = 10.0;
const SIGN_VOTE_MIN: f64 = 0.8;
const SCREEN_UP_MIN: f64 = 0.26;
const MOVING_CONFIDENCE: f64 = 0.4;
// Geometría y límites
const SIDEWAYS_DEG: f64 = 45.0;
const FLAT_PITCH_DEG: f64 = 60.0;
const MAX_AUTO_DEG: f64 = 30.0;
const OK_DEG: f64 = 2.0;
const WARN_DEG: f64 = 15.0;
const PITCH_WARN_DEG: f64 = 25.0;
const PITCH_BAD_DEG: f64 = 40.0;
// Fusión
const CONFLICT_DEG: f64 = 8.0;
const PATTERN_TOL_DEG: f64 = 15.0;
const CONFLICT_IMAGE_MIN: f64 = 0.5;
// Estimador con imagen
const VIS_MIN: f64 = 0.5;
const MIN_FRAMES: usize = 12;
const FULL_FRAMES: f64 = 30.0;
const WINDOW_FRAMES: usize = 45;
const MAX_AGE_MS: f64 = 5000.0;
const MAX_SPREAD_DEG: f64 = 3.0;
const EXTENDED_ELBOW: f64 = 150.0;
const STRAIGHT_KNEE: f64 = 160.0;
const STRAIGHT_HIP: f64 = 160.0;
const BODY_LINE: f64 = 150.0;
const PLANK_ELBOW_MIN: f64 = 55.0;
const PLANK_ELBOW_MAX: f64 = 125.0;
const PLANK_KNEE: f64 = 140.0;
const ALIGN_DEG: f64 = 12.0;
const DIP_ARM_TORSO_DEG: f64 = 40.0;
const TRUNK_FLOOR_DEG: f64 = 50.0;
const ARM_FLOOR_DEG: f64 = 40.0;
const FLOOR_LINE_MIN: f64 = 1.2;
const LIFT_WRIST: f64 = 0.08;
const LIFT_ELBOW: f64 = 0.09;
const LIFT_KNEE: f64 = 0.10;
const LIFT_FOOT: f64 = 0.03;
// Corrección 2D del pitch: APAGADA (necesita la distancia focal, que el navegador no da).
const PITCH_2D: bool = false;
const LONG_FOV_DEG: f64 = 63.0;

fn confianza_base(test: &str) -> Option<f64> {
    match test {
        "pushup" | "plank" => Some(0.9),
        "squat" => Some(0.75),
        "pullup" => Some(0.7),
        "dip" => Some(0.6),
        _ => None,
    }
}

fn zona_muerta(test: &str) -> Option<f64> {
    match test {
        "pullup" => Some(3.0),
        "dip" => Some(5.0),
        _ => None,
    }
}

/// La configuración completa, para la interfaz y las pruebas (`ORIENT_CONFIG`).
pub fn config() -> Value {
    json!({
        "windowMs": WINDOW_MS, "maxSamples": MAX_SAMPLES, "minSamples": MIN_SAMPLES, "minSpanMs": MIN_SPAN_MS,
        "minSensorEvents": MIN_SENSOR_EVENTS, "staleMs": STALE_MS, "stillRotRate": STILL_ROT_RATE, "stillUpSpread": STILL_UP_SPREAD,
        "stillAccStd": STILL_ACC_STD, "gravityMin": GRAVITY_MIN, "gravityMax": GRAVITY_MAX, "accelAgree": ACCEL_AGREE,
        "signVoteMin": SIGN_VOTE_MIN, "screenUpMin": SCREEN_UP_MIN, "movingConfidence": MOVING_CONFIDENCE,
        "sidewaysDeg": SIDEWAYS_DEG, "flatPitchDeg": FLAT_PITCH_DEG, "maxAutoDeg": MAX_AUTO_DEG, "okDeg": OK_DEG, "warnDeg": WARN_DEG,
        "pitchWarnDeg": PITCH_WARN_DEG, "pitchBadDeg": PITCH_BAD_DEG,
        "conflictDeg": CONFLICT_DEG, "patternTolDeg": PATTERN_TOL_DEG, "conflictImageMin": CONFLICT_IMAGE_MIN,
        "visMin": VIS_MIN, "minFrames": MIN_FRAMES, "fullFrames": FULL_FRAMES, "windowFrames": WINDOW_FRAMES, "maxAgeMs": MAX_AGE_MS,
        "maxSpreadDeg": MAX_SPREAD_DEG, "extendedElbow": EXTENDED_ELBOW, "straightKnee": STRAIGHT_KNEE, "straightHip": STRAIGHT_HIP,
        "bodyLine": BODY_LINE, "plankElbowMin": PLANK_ELBOW_MIN, "plankElbowMax": PLANK_ELBOW_MAX, "plankKnee": PLANK_KNEE,
        "alignDeg": ALIGN_DEG, "dipArmTorsoDeg": DIP_ARM_TORSO_DEG, "trunkFloorDeg": TRUNK_FLOOR_DEG, "armFloorDeg": ARM_FLOOR_DEG,
        "floorLineMin": FLOOR_LINE_MIN,
        "contactLift": { "wrist": LIFT_WRIST, "elbow": LIFT_ELBOW, "knee": LIFT_KNEE, "foot": LIFT_FOOT },
        "baseConfidence": { "pushup": 0.9, "plank": 0.9, "squat": 0.75, "pullup": 0.7, "dip": 0.6 },
        "imageDeadbandDeg": { "pullup": 3, "dip": 5 },
        "pitch2D": PITCH_2D, "longFovDeg": LONG_FOV_DEG,
        "msg": Value::Object(MENSAJES.iter().map(|(k, v)| (k.to_string(), json!(v))).collect()),
    })
}

const MENSAJES: [(&str, &str); 13] = [
    ("level", "Teléfono derecho"),
    ("corrected", "Inclinado {n}°: lo corregimos"),
    ("correctedWarn", "Inclinado {n}°: lo corregimos, pero enderézalo"),
    ("straighten", "Endereza el teléfono (inclinado {n}°)"),
    ("sideways", "Gira la pantalla: la imagen está de lado"),
    ("quarter", "Teléfono de costado: lo giramos"),
    ("moving", "No muevas el teléfono"),
    ("flat", "Levanta el teléfono: está acostado"),
    ("pitchUp", "La cámara apunta {n}° hacia arriba: ponla más derecha"),
    ("pitchDown", "La cámara apunta {n}° hacia abajo: ponla más derecha"),
    ("pitchBad", "Cámara muy inclinada ({n}°): ponla de frente"),
    ("conflict", "Revisa que el teléfono esté derecho"),
    ("none", "Sin sensor de inclinación: pon el teléfono derecho"),
];

fn msg(k: &str) -> String {
    MENSAJES.iter().find(|(c, _)| *c == k).map_or("", |(_, v)| v).to_string()
}

/* ------------------------------------------------------------------ utilidades */

const RAD: f64 = std::f64::consts::PI / 180.0;
const DEG: f64 = 180.0 / std::f64::consts::PI;

fn clamp(v: f64, lo: f64, hi: f64) -> f64 {
    // Math.min(hi, Math.max(lo, v)), con NaN como en JS.
    if v.is_nan() { f64::NAN } else { v.max(lo).min(hi) }
}

/// Sin −0 ni restos de 1e-17 de cos(90°).
fn clean(v: f64) -> f64 {
    if v.abs() < 1e-12 { 0.0 } else { v }
}

/// Un número de JS solo si es number y finito (`fin`).
fn fin_v(v: &Value) -> Option<f64> {
    v.as_f64().filter(|x| x.is_finite())
}

/// Lleva un ángulo a (−180, 180].
pub fn wrap_deg(deg: f64) -> f64 {
    let a = ((deg % 360.0) + 360.0) % 360.0;
    if a > 180.0 { a - 360.0 } else { a }
}

#[derive(Clone, Copy, Debug)]
pub struct V3 {
    x: f64,
    y: f64,
    z: f64,
}

/// Math.hypot de tres, como V8.
fn hypot3(x: f64, y: f64, z: f64) -> f64 {
    crate::js::hypot(&[x, y, z])
}

fn unit(v: V3) -> Option<V3> {
    let n = hypot3(v.x, v.y, v.z);
    (n > 1e-9).then(|| V3 { x: v.x / n, y: v.y / n, z: v.z / n })
}

fn median(vals: &[f64]) -> f64 {
    crate::calidad::mediana(vals)
}

fn angle_between(a: V3, b: V3) -> f64 {
    clamp(a.x * b.x + a.y * b.y + a.z * b.z, -1.0, 1.0).acos() * DEG
}

fn v3_json(v: V3) -> Value {
    json!({ "x": valor_numero(v.x), "y": valor_numero(v.y), "z": valor_numero(v.z) })
}

/// Ángulo de pantalla normalizado a 0/90/180/270: prefiere window.orientation (coherente en iOS y Chrome).
pub fn resolver_angulo(window: Option<f64>, screen: Option<f64>) -> f64 {
    let raw = window.or(screen).unwrap_or(0.0);
    ((redondear(raw / 90.0) * 90.0) % 360.0 + 360.0) % 360.0
}

/// "Arriba" en ejes del aparato desde beta/gamma (alpha no importa).
pub fn arriba_euler(beta: f64, gamma: f64) -> Option<V3> {
    if !beta.is_finite() || !gamma.is_finite() {
        return None;
    }
    let (b, g) = (beta * RAD, gamma * RAD);
    Some(V3 { x: clean(-b.cos() * g.sin()), y: clean(b.sin()), z: clean(b.cos() * g.cos()) })
}

/* ------------------------------------------------------------------ Tilt */

/// Si una inclinación se corrige sola: roll finito, |roll| ≤ maxAutoDeg y la cámara no mira al suelo ni al techo.
pub fn corregible(t: &Value) -> bool {
    if !verdadero(t) || campo(t, "source").as_str() == Some("none") {
        return false;
    }
    let Some(roll) = fin_v(campo(t, "roll")) else { return false };
    if roll.abs() > MAX_AUTO_DEG {
        return false;
    }
    !fin_v(campo(t, "pitch")).is_some_and(|p| p.abs() > FLAT_PITCH_DEG)
}

fn hacer_tilt(roll: f64, pitch: Option<f64>, down: Value, source: &str, confianza: f64, still: Value) -> Value {
    let mut t = json!({ "roll": valor_numero(roll), "pitch": pitch.map(valor_numero), "down": down, "source": source,
        "confidence": valor_numero(clamp(confianza, 0.0, 1.0)), "still": still,
        "sideways": roll.abs() > SIDEWAYS_DEG, "correctable": false });
    t["correctable"] = json!(corregible(&t));
    t
}

#[derive(Clone, Copy, PartialEq)]
enum Camara {
    Trasera,
    Frontal,
}

/// Convierte "arriba" del aparato en la inclinación de la imagen de la cámara.
fn aparato_a_imagen(up: V3, angulo: f64, camara: Camara) -> Option<Value> {
    if !(up.x.is_finite() && up.y.is_finite() && up.z.is_finite()) {
        return None;
    }
    let u = unit(up)?;
    let a = resolver_angulo(None, Some(angulo)) * RAD;
    let (c, s) = (redondear(a.cos()), redondear(a.sin()));
    let (sx, sy, sz) = (c * u.x - s * u.y, s * u.x + c * u.y, u.z);
    let down = if camara == Camara::Frontal {
        V3 { x: clean(sx), y: clean(sy), z: clean(-sz) }
    } else {
        V3 { x: clean(-sx), y: clean(sy), z: clean(sz) }
    };
    let en_plano = crate::js::hypot(&[down.x, down.y]);
    let roll = if en_plano > 1e-6 { clean(down.x.atan2(down.y) * DEG) } else { 0.0 };
    let pitch = clean(clamp(-down.z, -1.0, 1.0).asin() * DEG);
    let min_plano = (FLAT_PITCH_DEG * RAD).cos();
    Some(hacer_tilt(roll, Some(pitch), v3_json(down), "sensor", (en_plano - min_plano) / (1.0 - min_plano), Value::Null))
}

fn camara_de(v: &Value) -> Camara {
    if v.as_str() == Some("user") { Camara::Frontal } else { Camara::Trasera }
}

/* ------------------------------------------------------------------ estimador con sensores */

/// Anillo de tamaño fijo de filas numéricas.
struct Anillo {
    ancho: usize,
    datos: Vec<f64>,
    cabeza: usize,
    cuenta: usize,
}

impl Anillo {
    fn nuevo(ancho: usize) -> Self {
        Anillo { ancho, datos: vec![0.0; MAX_SAMPLES * ancho], cabeza: 0, cuenta: 0 }
    }
    fn empujar(&mut self, fila: &[f64]) {
        let i = self.cabeza * self.ancho;
        self.datos[i..i + self.ancho].copy_from_slice(fila);
        self.cabeza = (self.cabeza + 1) % MAX_SAMPLES;
        if self.cuenta < MAX_SAMPLES {
            self.cuenta += 1;
        }
    }
    /// Filas con t ≥ desde, de la más vieja a la más nueva.
    fn desde(&self, desde: f64) -> Vec<Vec<f64>> {
        (1..=self.cuenta)
            .rev()
            .map(|i| ((self.cabeza + MAX_SAMPLES - i) % MAX_SAMPLES) * self.ancho)
            .filter(|&at| self.datos[at] >= desde)
            .map(|at| self.datos[at..at + self.ancho].to_vec())
            .collect()
    }
    fn ultimo_t(&self) -> f64 {
        if self.cuenta == 0 { f64::NEG_INFINITY } else { self.datos[((self.cabeza + MAX_SAMPLES - 1) % MAX_SAMPLES) * self.ancho] }
    }
    fn vaciar(&mut self) {
        self.cabeza = 0;
        self.cuenta = 0;
    }
}

fn arriba_mediano(filas: &[Vec<f64>]) -> Option<V3> {
    if filas.is_empty() {
        return None;
    }
    let col = |k: usize| median(&filas.iter().map(|r| r[k]).collect::<Vec<_>>());
    unit(V3 { x: col(1), y: col(2), z: col(3) })
}

fn vec3(v: &Value) -> Option<V3> {
    Some(V3 { x: fin_v(campo(v, "x"))?, y: fin_v(campo(v, "y"))?, z: fin_v(campo(v, "z"))? })
}

pub struct EstimadorSensores {
    ori: Anillo,
    acc: Anillo,
    rot: Anillo,
    angulo: f64,
    camara: Camara,
    signo_opcion: Option<f64>,
    cuentas: [u32; 3],
    ultimo_t: f64,
    signo_aprendido: Option<f64>,
    ultimo_quieto: Option<(V3, Option<f64>)>,
    cache: Option<(f64, Value)>,
    /// Sube cada vez que el estado puede haber cambiado: JS lo usa para reusar el mismo objeto.
    version: u64,
}

impl EstimadorSensores {
    pub fn nuevo(op: &Value) -> Self {
        let signo = fin_v(campo(op, "accelSign")).filter(|s| *s == 1.0 || *s == -1.0);
        let mut e = EstimadorSensores {
            ori: Anillo::nuevo(4),
            acc: Anillo::nuevo(5),
            rot: Anillo::nuevo(2),
            angulo: resolver_angulo(None, fin_v(campo(op, "screenAngle"))),
            camara: camara_de(campo(op, "facing")),
            signo_opcion: signo,
            cuentas: [0; 3],
            ultimo_t: f64::NEG_INFINITY,
            signo_aprendido: None,
            ultimo_quieto: None,
            cache: None,
            version: 0,
        };
        e.reiniciar();
        e
    }

    fn reiniciar(&mut self) {
        self.ori.vaciar();
        self.acc.vaciar();
        self.rot.vaciar();
        self.cuentas = [0; 3];
        self.ultimo_t = f64::NEG_INFINITY;
        self.signo_aprendido = None;
        self.ultimo_quieto = None;
        self.cache = None;
        self.version += 1;
    }

    fn tocar(&mut self, t: f64) {
        if t.is_finite() && t > self.ultimo_t {
            self.ultimo_t = t;
        }
        self.cache = None;
        self.version += 1;
    }

    fn signo_para(&mut self, a: V3, ori_up: Option<V3>) -> (f64, &'static str) {
        if let Some(o) = ori_up {
            let d = a.x * o.x + a.y * o.y + a.z * o.z;
            if d.abs() >= SIGN_VOTE_MIN {
                self.signo_aprendido = Some(if d > 0.0 { 1.0 } else { -1.0 });
            }
        }
        if let Some(s) = self.signo_aprendido {
            return (s, "orientation");
        }
        if let Some(s) = self.signo_opcion {
            return (s, "option");
        }
        let ang = self.angulo * RAD;
        let d = a.x * ang.sin() + a.y * ang.cos();
        if d.abs() >= SCREEN_UP_MIN {
            return (if d > 0.0 { 1.0 } else { -1.0 }, "screen");
        }
        (1.0, "spec")
    }

    fn a_tilt(&self, u: V3, quieto: Option<bool>, acuerdo: Option<f64>) -> Option<Value> {
        let mut t = aparato_a_imagen(u, self.angulo, self.camara)?;
        t["still"] = json!(quieto);
        let mut conf = numero(&t["confidence"]);
        if quieto == Some(false) {
            conf *= MOVING_CONFIDENCE;
        }
        if acuerdo.is_some_and(|a| a > ACCEL_AGREE) {
            conf *= 0.5;
        }
        t["confidence"] = valor_numero(conf);
        Some(t)
    }

    fn calcular(&mut self, now: f64) -> Value {
        let desde = now - WINDOW_MS;
        let fresco = |r: &Anillo| now - r.ultimo_t() <= STALE_MS;
        let o_filas = if fresco(&self.ori) { self.ori.desde(desde) } else { vec![] };
        let a_filas = if fresco(&self.acc) { self.acc.desde(desde) } else { vec![] };
        let r_filas = if fresco(&self.rot) { self.rot.desde(desde) } else { vec![] };
        let g_filas: Vec<Vec<f64>> = a_filas.iter().filter(|r| r[4] >= GRAVITY_MIN && r[4] <= GRAVITY_MAX).cloned().collect();
        let ori_up = if o_filas.len() >= MIN_SAMPLES { arriba_mediano(&o_filas) } else { None };
        let a_med = if g_filas.len() >= MIN_SAMPLES { arriba_mediano(&g_filas) } else { None };
        let (signo, de): (Option<f64>, Option<&str>) = match a_med {
            Some(a) => {
                let (s, d) = self.signo_para(a, ori_up);
                (Some(s), Some(d))
            }
            None => {
                let s = self.signo_aprendido.or(self.signo_opcion);
                let d = if self.signo_aprendido.is_some() { Some("orientation") } else if self.signo_opcion.is_some() { Some("option") } else { None };
                (s, d)
            }
        };
        let acc_up = a_med.map(|a| {
            let s = signo.unwrap_or(1.0);
            V3 { x: a.x * s, y: a.y * s, z: a.z * s }
        });
        let up = ori_up.or(acc_up);
        let fuente = if ori_up.is_some() { Some("orientation") } else if acc_up.is_some() { Some("accelerometer") } else { None };
        let filas: &[Vec<f64>] = if ori_up.is_some() { &o_filas } else if acc_up.is_some() { &g_filas } else { &[] };
        let desacuerdo = match (ori_up, acc_up) {
            (Some(o), Some(a)) => Some(angle_between(o, a)),
            _ => None,
        };

        // Quietud: todas las señales disponibles deben coincidir.
        let mut quieto = None;
        if let Some(up) = up {
            let mut pistas = vec![];
            let lapso = if filas.is_empty() { 0.0 } else { filas[filas.len() - 1][0] - filas[0][0] };
            let sgn = if ori_up.is_some() { 1.0 } else { signo.unwrap_or(1.0) };
            let mut peor: f64 = 0.0;
            for r in filas {
                let n = hypot3(r[1], r[2], r[3]);
                let n = if n == 0.0 || n.is_nan() { 1.0 } else { n };
                let ang = angle_between(up, V3 { x: sgn * r[1] / n, y: sgn * r[2] / n, z: sgn * r[3] / n });
                peor = if ang.is_nan() || peor.is_nan() { f64::NAN } else { peor.max(ang) };
            }
            pistas.push(peor <= STILL_UP_SPREAD);
            if r_filas.len() >= MIN_SAMPLES {
                let rms = (r_filas.iter().map(|r| r[1] * r[1]).sum::<f64>() / r_filas.len() as f64).sqrt();
                pistas.push(rms <= STILL_ROT_RATE);
            }
            if a_filas.len() >= MIN_SAMPLES {
                let n = a_filas.len() as f64;
                let media = a_filas.iter().map(|r| r[4]).sum::<f64>() / n;
                let de = (a_filas.iter().map(|r| (r[4] - media).powi(2)).sum::<f64>() / n).sqrt();
                pistas.push(de <= STILL_ACC_STD && g_filas.len() == a_filas.len());
            }
            quieto = Some(lapso >= MIN_SPAN_MS && pistas.iter().all(|&b| b));
        }
        if let (Some(u), Some(true)) = (up, quieto) {
            self.ultimo_quieto = Some((u, desacuerdo));
        }
        let sensores = json!({
            "orientation": self.cuentas[0] >= MIN_SENSOR_EVENTS,
            "accelerometer": self.cuentas[1] >= MIN_SENSOR_EVENTS,
            "gyroscope": self.cuentas[2] >= MIN_SENSOR_EVENTS,
        });
        json!({
            "sensors": sensores, "available": up.is_some(), "still": quieto,
            "tilt": up.and_then(|u| self.a_tilt(u, quieto, desacuerdo)), "samples": filas.len(),
            "lastStill": self.ultimo_quieto.and_then(|(u, d)| self.a_tilt(u, Some(true), d)),
            "gravitySource": fuente, "accelSign": signo.map(valor_numero), "accelSignFrom": de,
            "disagreeDeg": desacuerdo.map(valor_numero),
            "screen": { "angle": valor_numero(self.angulo), "facing": if self.camara == Camara::Frontal { "user" } else { "environment" } },
        })
    }

    fn estado(&mut self, now: &Value) -> Value {
        let at = fin_v(now).unwrap_or(self.ultimo_t);
        let mismo = self.cache.as_ref().is_some_and(|(a, _)| *a == at || (a.is_nan() && at.is_nan()));
        if !mismo {
            let v = self.calcular(at);
            self.cache = Some((at, v));
            self.version += 1;
        }
        let v = self.cache.as_ref().map(|(_, v)| v.clone()).unwrap_or(Value::Null);
        json!({ "version": self.version, "valor": v })
    }
}

impl crate::objetos::Objeto for EstimadorSensores {
    fn metodo(&mut self, m: &str, a: &[Value]) -> Result<Value, String> {
        let arg = a.first().unwrap_or(&Value::Null);
        match m {
            "setScreen" => {
                if let Some(ang) = fin_v(campo(arg, "angle")) {
                    self.angulo = resolver_angulo(None, Some(ang));
                }
                match campo(arg, "facing").as_str() {
                    Some("user") => self.camara = Camara::Frontal,
                    Some("environment") => self.camara = Camara::Trasera,
                    _ => {}
                }
                self.cache = None;
                self.version += 1;
            }
            "pushOrientation" => {
                let Some(t) = fin_v(campo(arg, "t")) else { return Ok(Value::Null) };
                let (b, g) = (fin_v(campo(arg, "beta")), fin_v(campo(arg, "gamma")));
                let Some(up) = b.zip(g).and_then(|(b, g)| arriba_euler(b, g)) else { return Ok(Value::Null) };
                self.cuentas[0] += 1;
                self.ori.empujar(&[t, up.x, up.y, up.z]);
                self.tocar(t);
            }
            "pushMotion" => {
                let Some(t) = fin_v(campo(arg, "t")) else { return Ok(Value::Null) };
                if let Some(g) = vec3(campo(arg, "accG")) {
                    let mag = hypot3(g.x, g.y, g.z);
                    if mag > 1e-6 {
                        self.cuentas[1] += 1;
                        self.acc.empujar(&[t, g.x, g.y, g.z, mag]);
                    }
                }
                let r = campo(arg, "rot");
                if let (Some(al), Some(be), Some(ga)) = (fin_v(campo(r, "alpha")), fin_v(campo(r, "beta")), fin_v(campo(r, "gamma"))) {
                    self.cuentas[2] += 1;
                    self.rot.empujar(&[t, hypot3(al, be, ga)]);
                }
                self.tocar(t);
            }
            "state" => return Ok(self.estado(arg)),
            "reset" => self.reiniciar(),
            _ => return Err(format!("método desconocido: {m}")),
        }
        Ok(Value::Null)
    }
}

/* ------------------------------------------------------------------ estimador con imagen */

#[derive(Clone, Copy, Debug)]
struct V2 {
    x: f64,
    y: f64,
}

fn sub(a: V2, b: V2) -> V2 {
    V2 { x: a.x - b.x, y: a.y - b.y }
}
fn len2(v: V2) -> f64 {
    crate::js::hypot(&[v.x, v.y])
}
fn roll_desde_arriba(u: V2) -> f64 {
    (-u.x).atan2(-u.y) * DEG
}

/// Ángulo interior en b (2D), o None si un segmento es degenerado.
fn angle2(a: V2, b: V2, c: V2) -> Option<f64> {
    let (u, w) = (sub(a, b), sub(c, b));
    let n = len2(u) * len2(w);
    (n > 1e-12).then(|| clamp((u.x * w.x + u.y * w.y) / n, -1.0, 1.0).acos() * DEG)
}

fn between2(u: V2, w: V2) -> f64 {
    let n = len2(u) * len2(w);
    if n > 1e-12 { clamp((u.x * w.x + u.y * w.y) / n, -1.0, 1.0).acos() * DEG } else { 180.0 }
}

struct LineaSuelo {
    a: V2,
    largo: f64,
    up: V2,
}

impl LineaSuelo {
    fn altura(&self, p: V2) -> f64 {
        self.up.x * (p.x - self.a.x) + self.up.y * (p.y - self.a.y)
    }
}

/// La recta a→b con su normal unitaria hacia `ref`.
fn linea_suelo(a: V2, b: V2, r: V2) -> Option<LineaSuelo> {
    let h = sub(b, a);
    let l = len2(h);
    if !(l > 1e-9) {
        return None;
    }
    let mut n = V2 { x: h.y / l, y: -h.x / l };
    let mid = V2 { x: (a.x + b.x) / 2.0, y: (a.y + b.y) / 2.0 };
    if n.x * (r.x - mid.x) + n.y * (r.y - mid.y) < 0.0 {
        n = V2 { x: -n.x, y: -n.y };
    }
    Some(LineaSuelo { a, largo: l, up: n })
}

// Articulaciones de un lado, en el orden del búfer: shoulder, elbow, wrist, hip, knee, ankle, foot.

#[derive(Clone, Copy, Default)]
struct Articulacion {
    presente: bool,
    x: f64,
    y: f64,
    v: f64,
}

#[derive(Clone, Copy, PartialEq)]
enum Parte {
    Muneca,
    Codo,
    Rodilla,
    Pie,
}

#[derive(Default)]
struct Lado {
    shoulder: Option<V2>,
    elbow: Option<V2>,
    wrist: Option<V2>,
    hip: Option<V2>,
    knee: Option<V2>,
    ankle: Option<V2>,
    foot: Option<V2>,
}

fn lado(arts: &[Articulacion]) -> Lado {
    let get = |i: usize| {
        let a = arts[i];
        (a.presente && a.x.is_finite() && a.y.is_finite() && a.v >= VIS_MIN).then_some(V2 { x: a.x, y: a.y })
    };
    Lado { shoulder: get(0), elbow: get(1), wrist: get(2), hip: get(3), knee: get(4), ankle: get(5), foot: get(6) }
}

#[derive(Clone, Copy, PartialEq)]
enum Variante {
    Toes,
    Knees,
    Auto,
}

/// "Arriba" desde la línea del suelo entre un apoyo delantero y el trasero.
fn arriba_suelo(s: &Lado, front: V2, front_es: Parte, variante: Variante, min_hombro: f64, max_hombro: f64) -> Option<V2> {
    if s.knee.is_none() && s.foot.is_none() {
        return None;
    }
    let (shoulder, hip) = (s.shoulder?, s.hip?);
    let mut rear: Option<(V2, Parte)> = match variante {
        Variante::Knees => s.knee.map(|k| (k, Parte::Rodilla)),
        Variante::Toes => s.foot.map(|f| (f, Parte::Pie)),
        Variante::Auto => None,
    };
    if rear.is_none() && variante == Variante::Auto {
        // auto: el apoyo más bajo. Los pies en el aire (flexión de rodillas) quedan sobre la línea muñeca-rodilla.
        rear = s.foot.map(|f| (f, Parte::Pie));
        if let (Some(k), Some(f)) = (s.knee, s.foot) {
            if let Some(via) = linea_suelo(front, k, shoulder) {
                if via.altura(f) > 0.04 * via.largo {
                    rear = Some((k, Parte::Rodilla));
                }
            }
        } else if s.foot.is_none() {
            rear = s.knee.map(|k| (k, Parte::Rodilla));
        }
    }
    let (rear, rear_es) = rear?;
    let raw = linea_suelo(front, rear, shoulder);
    let torso = len2(sub(shoulder, hip));
    let raw = raw.filter(|r| !(r.largo < FLOOR_LINE_MIN * torso))?;
    let bajar = |p: V2, k: f64| V2 { x: p.x - raw.up.x * k * torso, y: p.y - raw.up.y * k * torso };
    let lift_f = if front_es == Parte::Codo { LIFT_ELBOW } else { LIFT_WRIST };
    let lift_r = if rear_es == Parte::Rodilla { LIFT_KNEE } else { LIFT_FOOT };
    let line = linea_suelo(bajar(front, lift_f), bajar(rear, lift_r), shoulder)?;
    let (hs, hh) = (line.altura(shoulder) / line.largo, line.altura(hip) / line.largo);
    if hs < min_hombro || hs > max_hombro || hh < 0.05 {
        return None;
    }
    let along = sub(rear, front);
    let trunk = between2(sub(hip, shoulder), along);
    if trunk > TRUNK_FLOOR_DEG || between2(sub(shoulder, front), line.up) > ARM_FLOOR_DEG {
        return None;
    }
    let far = if rear_es == Parte::Rodilla { s.knee.unwrap_or(rear) } else { s.knee.unwrap_or(rear) };
    let body = angle2(shoulder, hip, far)?;
    if body < BODY_LINE {
        return None;
    }
    (roll_desde_arriba(line.up).abs() <= SIDEWAYS_DEG).then_some(line.up)
}

#[derive(Clone, Copy, PartialEq)]
enum Prueba {
    Squat,
    Pushup,
    Plank,
    Pullup,
    Dip,
    /// Plancha lateral y puente: todavía sin referencia por imagen (se usan solo los sensores).
    SinReferencia,
}

fn referencia(p: Prueba, s: &Lado, variante: Variante) -> Option<V2> {
    match p {
        Prueba::SinReferencia => None,
        // De pie: tobillo→hombro es vertical; el torso debe apuntar igual.
        Prueba::Squat => {
            let (sh, hip, knee, ankle) = (s.shoulder?, s.hip?, s.knee?, s.ankle?);
            let (k, h) = (angle2(hip, knee, ankle)?, angle2(sh, hip, knee)?);
            if k < STRAIGHT_KNEE || h < STRAIGHT_HIP {
                return None;
            }
            let up = sub(sh, ankle);
            (between2(up, sub(sh, hip)) <= ALIGN_DEG).then_some(up)
        }
        // Arriba en flexión: muñeca y pies (o rodillas) en el suelo; brazos extendidos.
        Prueba::Pushup => {
            let (sh, el, wr) = (s.shoulder?, s.elbow?, s.wrist?);
            s.hip?;
            let e = angle2(sh, el, wr)?;
            if e < EXTENDED_ELBOW {
                return None;
            }
            arriba_suelo(s, wr, Parte::Muneca, variante, 0.2, 0.95)
        }
        // Plancha en antebrazos: codo y pies en el suelo.
        Prueba::Plank => {
            let (sh, el) = (s.shoulder?, s.elbow?);
            let (hip, knee) = (s.hip?, s.knee?);
            s.foot?;
            if let Some(wr) = s.wrist {
                let e = angle2(sh, el, wr)?;
                if !(PLANK_ELBOW_MIN..=PLANK_ELBOW_MAX).contains(&e) {
                    return None;
                }
            }
            let k = s.ankle.and_then(|an| angle2(hip, knee, an));
            if k.is_some_and(|k| k < PLANK_KNEE) {
                return None;
            }
            arriba_suelo(s, el, Parte::Codo, Variante::Toes, 0.1, 0.6)
        }
        // Colgado: muñeca→tobillo (piernas rectas) o muñeca→cadera (rodillas dobladas) es vertical.
        Prueba::Pullup => {
            let (sh, el, wr, hip) = (s.shoulder?, s.elbow?, s.wrist?, s.hip?);
            let e = angle2(sh, el, wr)?;
            if e < EXTENDED_ELBOW {
                return None;
            }
            let hang = sub(wr, hip);
            if between2(hang, sub(wr, sh)) > ALIGN_DEG + 3.0 {
                return None;
            }
            if len2(sub(wr, sh)) > 0.9 * len2(hang) {
                return None;
            }
            let k = match (s.knee, s.ankle) {
                (Some(kn), Some(an)) => angle2(hip, kn, an),
                _ => None,
            };
            if k.is_some_and(|k| k >= STRAIGHT_KNEE - 10.0) {
                let full = sub(wr, s.ankle?);
                return (between2(full, hang) <= ALIGN_DEG).then_some(full);
            }
            Some(hang)
        }
        // Apoyo de fondos: brazo recto, mano bajo el hombro: muñeca→hombro es vertical.
        Prueba::Dip => {
            let (sh, el, wr, hip) = (s.shoulder?, s.elbow?, s.wrist?, s.hip?);
            let e = angle2(sh, el, wr)?;
            if e < EXTENDED_ELBOW + 5.0 {
                return None;
            }
            let (arm, torso) = (sub(wr, sh), sub(hip, sh));
            let lt = len2(torso);
            let ratio = len2(arm) / if lt == 0.0 || lt.is_nan() { 1e-9 } else { lt };
            if between2(arm, torso) > DIP_ARM_TORSO_DEG || ratio < 0.7 || ratio > 1.6 {
                return None;
            }
            Some(sub(sh, wr))
        }
    }
}

pub struct EstimadorImagen {
    prueba: Prueba,
    nombre: String,
    variante: Variante,
    filas: Vec<(f64, f64)>,
    fijado: Option<Value>,
    /// Sube cuando cambia el tilt fijado: JS reusa el mismo objeto mientras no cambie.
    version_fijado: u64,
    vistos: u64,
    lado_previo: Option<usize>,
    cache: Option<Value>,
}

impl EstimadorImagen {
    pub fn nuevo(op: &Value) -> Result<Self, String> {
        let nombre = campo(op, "test").as_str().unwrap_or("").to_string();
        let prueba = match nombre.as_str() {
            "squat" => Prueba::Squat,
            "pushup" => Prueba::Pushup,
            "plank" => Prueba::Plank,
            "pullup" => Prueba::Pullup,
            "dip" => Prueba::Dip,
            "sideplank" | "bridge" | "hang" | "wallpush" | "inclinepush" | "glutebridge" | "benchdip" | "row" => Prueba::SinReferencia,
            _ => return Err(format!("orientation: prueba desconocida \"{nombre}\"")),
        };
        let variante = match campo(op, "variant").as_str() {
            Some("toes") => Variante::Toes,
            Some("knees") => Variante::Knees,
            _ => Variante::Auto,
        };
        Ok(EstimadorImagen { prueba, nombre, variante, filas: vec![], fijado: None, version_fijado: 0, vistos: 0, lado_previo: None, cache: None })
    }

    /// `arts`: 14 articulaciones, 7 del lado izquierdo y 7 del derecho (PARTES).
    fn medir(&mut self, arts: &[Articulacion]) -> Option<f64> {
        let lados = [lado(&arts[..7]), lado(&arts[7..])];
        let puntaje = |k: usize| -> f64 {
            (0..6).map(|i| {
                let a = arts[k * 7 + i];
                if a.presente && a.v.is_finite() && a.v != 0.0 { a.v } else { 0.0 }
            })
            .sum()
        };
        let primero = self.lado_previo.unwrap_or(if puntaje(0) >= puntaje(1) { 0 } else { 1 });
        for p in [primero, 1 - primero] {
            if let Some(up) = referencia(self.prueba, &lados[p], self.variante) {
                if len2(up) > 1e-9 {
                    self.lado_previo = Some(p);
                    return Some(roll_desde_arriba(up));
                }
            }
        }
        None
    }

    fn calcular(&mut self) -> Value {
        let n = self.filas.len();
        if n == 0 {
            return json!({ "tilt": self.fijado, "n": 0, "spread": null, "fresh": false, "seen": self.vistos, "version": self.version_fijado });
        }
        let base = self.filas[n - 1].1;
        let rel: Vec<f64> = self.filas.iter().map(|r| wrap_deg(r.1 - base)).collect();
        let med = median(&rel);
        let spread = 1.4826 * median(&rel.iter().map(|v| (v - med).abs()).collect::<Vec<_>>());
        let fresco = n >= MIN_FRAMES && spread <= MAX_SPREAD_DEG;
        if fresco {
            let est = wrap_deg(base + med);
            let roll = if est.abs() <= zona_muerta(&self.nombre).unwrap_or(0.0) { 0.0 } else { est };
            let conf = confianza_base(&self.nombre).unwrap_or(0.6) * (n as f64 / FULL_FRAMES).min(1.0) * (1.0 - 0.5 * spread / MAX_SPREAD_DEG);
            let down = json!({ "x": valor_numero(clean((roll * RAD).sin())), "y": valor_numero(clean((roll * RAD).cos())) });
            let mut t = hacer_tilt(roll, None, down, "image", conf, Value::Null);
            t["estimatedRoll"] = valor_numero(est);
            self.fijado = Some(t);
            self.version_fijado += 1;
        }
        json!({ "tilt": self.fijado, "n": n, "spread": valor_numero(spread), "fresh": fresco, "seen": self.vistos, "version": self.version_fijado })
    }
}

impl crate::objetos::Objeto for EstimadorImagen {
    fn metodo(&mut self, m: &str, _a: &[Value]) -> Result<Value, String> {
        match m {
            "state" => {
                if self.cache.is_none() {
                    let v = self.calcular();
                    self.cache = Some(v);
                }
                Ok(self.cache.clone().unwrap_or(Value::Null))
            }
            "reset" => {
                self.filas.clear();
                self.fijado = None;
                self.version_fijado += 1;
                self.vistos = 0;
                self.lado_previo = None;
                self.cache = None;
                Ok(Value::Null)
            }
            _ => Err(format!("método desconocido: {m}")),
        }
    }

    /// Búfer: [t, hayJ2, 14 × (presente, x, y, v)]. Responde en buf[0]: 1 si el cuadro se aceptó.
    fn cuadro(&mut self, buf: &mut [f64]) -> Result<(), String> {
        self.vistos += 1;
        self.cache = None;
        let t = buf[0];
        if t.is_finite() {
            self.filas.retain(|r| !r.0.is_finite() || (t - r.0 <= MAX_AGE_MS && t >= r.0));
        }
        let roll = if buf[1] != 0.0 {
            let arts: Vec<Articulacion> = (0..14)
                .map(|i| {
                    let b = &buf[2 + i * 4..6 + i * 4];
                    Articulacion { presente: b[0] != 0.0, x: b[1], y: b[2], v: b[3] }
                })
                .collect();
            self.medir(&arts)
        } else {
            None
        };
        buf[0] = 0.0;
        let Some(roll) = roll.filter(|r| r.is_finite()) else { return Ok(()) };
        self.filas.push((t, roll));
        if self.filas.len() > WINDOW_FRAMES {
            self.filas.remove(0);
        }
        buf[0] = 1.0;
        Ok(())
    }
}

/* ------------------------------------------------------------------ fusión */

fn usable(t: &Value, fuente: &str) -> bool {
    verdadero(t) && campo(t, "source").as_str() == Some(fuente) && fin_v(campo(t, "roll")).is_some() && numero(campo(t, "confidence")) > 0.0
}

/// Elige entre la inclinación de los sensores y la de la postura inicial (ver orientacion.mjs).
pub fn fusionar(sensor: &Value, imagen: &Value) -> Value {
    let s = usable(sensor, "sensor").then_some(sensor);
    let i = usable(imagen, "image").then_some(imagen);
    let out = |t: &Value, razon: &str, factor: f64, conflicto: Option<f64>| -> Value {
        let mut r: Map<String, Value> = t.as_object().cloned().unwrap_or_default();
        r.insert("down".into(), Value::Object(campo(t, "down").as_object().cloned().unwrap_or_default()));
        r.insert("confidence".into(), valor_numero(clamp(numero(campo(t, "confidence")) * factor, 0.0, 1.0)));
        r.insert("reason".into(), json!(razon));
        if let Some(c) = conflicto {
            r.insert("conflictDeg".into(), valor_numero(c));
        }
        let roll = numero(campo(t, "roll"));
        r.insert("sideways".into(), json!(roll.abs() > SIDEWAYS_DEG));
        let mut v = Value::Object(r);
        v["correctable"] = json!(corregible(&v));
        v
    };
    match (s, i) {
        (None, None) => Value::Null,
        (Some(s), None) => out(s, "sensor_only", 1.0, None),
        (None, Some(i)) => out(i, "image_only", 1.0, None),
        (Some(s), Some(i)) => {
            let (sr, ir) = (numero(campo(s, "roll")), numero(campo(i, "roll")));
            let d = wrap_deg(sr - ir).abs();
            let s_movil = campo(s, "still") == &json!(false);
            if verdadero(campo(i, "sideways")) && !verdadero(campo(s, "sideways")) && !s_movil {
                return out(s, "image_sideways_ignored", 0.8, Some(d));
            }
            if d <= CONFLICT_DEG {
                return if s_movil { out(i, "image_sensor_moving", 1.0, Some(d)) } else { out(s, "sensor", 1.0, Some(d)) };
            }
            if (d - 180.0).abs() <= PATTERN_TOL_DEG {
                return out(i, "sensor_convention_180", 0.8, Some(d));
            }
            if (d - 90.0).abs() <= PATTERN_TOL_DEG {
                return out(i, "sensor_convention_90", 0.8, Some(d));
            }
            if numero(campo(i, "confidence")) >= CONFLICT_IMAGE_MIN {
                return out(i, "conflict_image", 0.7, Some(d));
            }
            out(if sr.abs() <= ir.abs() { s } else { i }, "conflict_smaller", 0.5, Some(d))
        }
    }
}

/* ------------------------------------------------------------------ corrección */

/// Cuarto de vuelta (±90) de un teléfono de costado con la rotación bloqueada; si no, 0.
/// Solo los sensores pueden decir que está de costado.
pub fn cuarto_de_vuelta(t: &Value) -> f64 {
    if !verdadero(t) {
        return 0.0;
    }
    let razon = campo(t, "reason");
    let vio_sensor = campo(t, "source").as_str() == Some("sensor") || razon.as_str().is_some_and(|r| r != "image_only");
    let Some(roll) = fin_v(campo(t, "roll")).filter(|_| vio_sensor) else { return 0.0 };
    if fin_v(campo(t, "pitch")).is_some_and(|p| p.abs() > FLAT_PITCH_DEG) {
        return 0.0;
    }
    for q in [90.0, -90.0] {
        if wrap_deg(roll - q).abs() <= MAX_AUTO_DEG {
            return q;
        }
    }
    0.0
}

/// Un punto del búfer de corrección: [presente, x, y, z].
const PC: usize = 4;

struct Giro {
    c: f64,
    s: f64,
    cp: f64,
    sp: f64,
    warp: bool,
    f: f64,
    aspect: f64,
    out_w: f64,
    out_h: f64,
}

fn giro(aspect: f64, roll: f64, pitch: Option<f64>, pitch2d: bool, fov: f64) -> Giro {
    let r = roll * RAD;
    let p = pitch.map_or(0.0, |p| p * RAD);
    let lado = r.sin().abs() > std::f64::consts::FRAC_1_SQRT_2;
    let (out_w, out_h) = if lado { (1.0, aspect) } else { (aspect, 1.0) };
    Giro {
        c: r.cos(),
        s: r.sin(),
        cp: p.cos(),
        sp: p.sin(),
        warp: pitch2d && pitch.is_some(),
        f: (aspect.max(1.0) / 2.0) / ((fov * RAD) / 2.0).tan(),
        aspect,
        out_w,
        out_h,
    }
}

impl Giro {
    fn lm(&self, x: f64, y: f64) -> (f64, f64) {
        let (xx, yy) = ((x - 0.5) * self.aspect, y - 0.5);
        let (mut x1, mut y1) = (xx * self.c - yy * self.s, xx * self.s + yy * self.c);
        if self.warp {
            let (y2, z2) = (y1 * self.cp - self.f * self.sp, y1 * self.sp + self.f * self.cp);
            if z2 > 0.05 * self.f {
                x1 = self.f * x1 / z2;
                y1 = self.f * y2 / z2;
            }
        }
        (x1 / self.out_w + 0.5, y1 / self.out_h + 0.5)
    }
    fn world(&self, x: f64, y: f64, z: f64) -> (f64, f64, f64) {
        let (x1, y1) = (x * self.c - y * self.s, x * self.s + y * self.c);
        (x1, y1 * self.cp - z * self.sp, y1 * self.sp + z * self.cp)
    }
}

/// Qué tan derecha se ve la imagen: codos y tobillos más abajo que nariz y hombros.
fn derechura(ys: &dyn Fn(usize) -> f64) -> f64 {
    let prom = |ids: &[usize]| {
        let v: Vec<f64> = ids.iter().map(|&i| ys(i)).filter(|y| y.is_finite()).collect();
        if v.is_empty() { f64::NAN } else { v.iter().sum::<f64>() / v.len() as f64 }
    };
    let d = prom(&[13, 14, 27, 28]) - prom(&[0, 11, 12]);
    if d.is_finite() { d } else { 0.0 }
}

/// Corrige un cuadro. Búfer de entrada:
///   [hayTilt, fuenteNone, vioSensor, roll, pitch, quarterOnly, pitch2D, longFovDeg, signo, aspect, nLm, nWorld, puntos…]
/// (pitch NaN si no es finito; signo 0 = todavía no se eligió; n = −1 si la capa no es un arreglo).
/// Responde en buf[0..3]: [modo (0 copia, 1 girado, 2 cuarto de vuelta), signo elegido, aspect de salida]
/// y los puntos girados en su lugar.
fn corregir(buf: &mut [f64]) {
    let tilt = if buf[0] != 0.0 {
        let mut t = json!({ "roll": if buf[3].is_finite() { valor_numero(buf[3]) } else { Value::Null },
            "pitch": if buf[4].is_finite() { valor_numero(buf[4]) } else { Value::Null } });
        if buf[1] != 0.0 {
            t["source"] = json!("none");
        } else if buf[2] != 0.0 {
            t["source"] = json!("sensor");
        }
        Some(t)
    } else {
        None
    };
    let t = tilt.clone().unwrap_or(Value::Null);
    let (quarter_only, pitch2d, fov, signo_previo) = (buf[5] != 0.0, buf[6] != 0.0, buf[7], buf[8]);
    let aspect = if buf[9].is_finite() && buf[9] > 0.0 { buf[9] } else { 1.0 };
    let (nl, nw) = (buf[10], buf[11]);
    let ini_lm = 12;
    let ini_w = ini_lm + if nl > 0.0 { nl as usize * PC } else { 0 };
    let es_corr = corregible(&t);
    let q = if quarter_only { cuarto_de_vuelta(&t) } else if es_corr { 0.0 } else { cuarto_de_vuelta(&t) };

    let aplicar = |buf: &mut [f64], g: &Giro| {
        if nl >= 0.0 {
            for i in 0..nl as usize {
                let k = ini_lm + i * PC;
                if buf[k] == 0.0 {
                    continue;
                }
                let (x, y) = g.lm(buf[k + 1], buf[k + 2]);
                buf[k + 1] = x;
                buf[k + 2] = y;
            }
        }
        if nw >= 0.0 {
            for i in 0..nw as usize {
                let k = ini_w + i * PC;
                if buf[k] == 0.0 {
                    continue;
                }
                let (x, y, z) = g.world(buf[k + 1], buf[k + 2], buf[k + 3]);
                buf[k + 1] = x;
                buf[k + 2] = y;
                buf[k + 3] = z;
            }
        }
    };

    if q != 0.0 {
        let roll = if quarter_only { q } else { numero(campo(&t, "roll")) };
        let mut signo = signo_previo;
        if signo == 0.0 {
            // La convención cambiada refleja el roll: decide la postura (una vez por inclinación; lo guarda JS).
            let puntaje = |r: f64| {
                let g = giro(aspect, r, None, pitch2d, fov);
                derechura(&|i| {
                    if nl < 0.0 || i >= nl as usize || buf[ini_lm + i * PC] == 0.0 {
                        return f64::NAN;
                    }
                    let k = ini_lm + i * PC;
                    g.lm(buf[k + 1], buf[k + 2]).1
                })
            };
            signo = if puntaje(-roll) > puntaje(roll) { -1.0 } else { 1.0 };
        }
        let g = giro(aspect, signo * roll, None, pitch2d, fov);
        aplicar(buf, &g);
        buf[0] = 2.0;
        buf[1] = signo;
        buf[2] = g.out_w / g.out_h;
        return;
    }
    if quarter_only || !es_corr {
        buf[0] = 0.0;
        return;
    }
    let pitch = fin_v(campo(&t, "pitch"));
    let g = giro(aspect, numero(campo(&t, "roll")), pitch, pitch2d, fov);
    aplicar(buf, &g);
    buf[0] = 1.0;
    buf[1] = 0.0;
    buf[2] = g.out_w / g.out_h;
}

pub struct Corrector;

impl crate::objetos::Objeto for Corrector {
    fn metodo(&mut self, m: &str, _a: &[Value]) -> Result<Value, String> {
        Err(format!("método desconocido: {m}"))
    }
    fn cuadro(&mut self, buf: &mut [f64]) -> Result<(), String> {
        corregir(buf);
        Ok(())
    }
}

/* ------------------------------------------------------------------ textos */

/// Estado corto para la interfaz: {level: 'ok'|'warn'|'bad', msg}.
pub fn describir(t: &Value) -> Value {
    let llenar = |k: &str, v: f64| msg(k).replacen("{n}", &texto_numero(redondear(v.abs())), 1);
    let r = |nivel: &str, m: String| json!({ "level": nivel, "msg": m });
    if !verdadero(t) || campo(t, "source").as_str() == Some("none") || fin_v(campo(t, "roll")).is_none() {
        return r("warn", msg("none"));
    }
    let roll = numero(campo(t, "roll")).abs();
    let pitch = fin_v(campo(t, "pitch")).unwrap_or(0.0);
    if pitch.abs() > FLAT_PITCH_DEG {
        return r("bad", msg("flat"));
    }
    if roll > SIDEWAYS_DEG {
        return if cuarto_de_vuelta(t) != 0.0 { r("ok", msg("quarter")) } else { r("bad", msg("sideways")) };
    }
    if campo(t, "still") == &json!(false) {
        return r("warn", msg("moving"));
    }
    if roll > MAX_AUTO_DEG {
        return r("bad", llenar("straighten", roll));
    }
    if pitch.abs() > PITCH_BAD_DEG {
        return r("bad", llenar("pitchBad", pitch));
    }
    if campo(t, "reason").as_str().is_some_and(|s| s.starts_with("conflict")) {
        return r("warn", msg("conflict"));
    }
    if roll > WARN_DEG {
        return r("warn", llenar("correctedWarn", roll));
    }
    if pitch.abs() > PITCH_WARN_DEG {
        return r("warn", llenar(if pitch > 0.0 { "pitchUp" } else { "pitchDown" }, pitch));
    }
    if redondear(roll) > OK_DEG {
        return r("ok", llenar("corrected", roll));
    }
    r("ok", msg("level"))
}

pub fn despachar(f: &str, a: &dyn Fn(usize) -> Value) -> Option<Result<Value, String>> {
    let n = |i: usize| fin_v(&a(i));
    Some(Ok(match f {
        "config" => config(),
        "wrapDeg" => valor_numero(wrap_deg(numero(&a(0)))),
        "resolveScreenAngle" => {
            let s = a(0);
            valor_numero(resolver_angulo(fin_v(campo(&s, "windowOrientation")), fin_v(campo(&s, "screenAngle"))))
        }
        "upFromEuler" => match (n(0), n(1)) {
            (Some(b), Some(g)) => arriba_euler(b, g).map_or(Value::Null, v3_json),
            _ => Value::Null,
        },
        "isCorrectable" => json!(corregible(&a(0))),
        "quarterTurn" => valor_numero(cuarto_de_vuelta(&a(0))),
        "deviceToImage" => {
            let v = a(1);
            vec3(&a(0))
                .and_then(|u| aparato_a_imagen(u, fin_v(campo(&v, "screenAngle")).unwrap_or(0.0), camara_de(campo(&v, "facing"))))
                .unwrap_or(Value::Null)
        }
        "fuseTilt" => fusionar(&a(0), &a(1)),
        "describeTilt" => describir(&a(0)),
        _ => return None,
    }))
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn camara_derecha_y_girada() {
        let t = aparato_a_imagen(V3 { x: 0.0, y: 1.0, z: 0.0 }, 0.0, Camara::Trasera).unwrap();
        assert_eq!(t["roll"], 0);
        assert_eq!(t["pitch"], 0);
        let r = 10f64.to_radians();
        let t = aparato_a_imagen(V3 { x: -r.sin(), y: r.cos(), z: 0.0 }, 0.0, Camara::Trasera).unwrap();
        assert!((numero(&t["roll"]) - 10.0).abs() < 1e-9, "{}", t["roll"]);
        assert_eq!(describir(&t)["msg"], "Inclinado 10°: lo corregimos");
    }

    #[test]
    fn fusion_convencion_180() {
        let s = json!({ "roll": 178, "pitch": 0, "source": "sensor", "confidence": 1, "still": true, "sideways": true, "down": {} });
        let i = json!({ "roll": 0, "pitch": null, "source": "image", "confidence": 0.9, "still": null, "sideways": false, "down": {} });
        assert_eq!(fusionar(&s, &i)["reason"], "sensor_convention_180");
    }
}
