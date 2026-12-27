//! ¿Se puede confiar en esta medición? El temblor de los puntos del cuerpo.
//!
//! Se mide con la segunda diferencia de los puntos clave: un movimiento rápido
//! pero limpio tiene primera diferencia grande y segunda chica; el ruido invierte
//! la dirección cuadro a cuadro y dispara la segunda. Se toma la mediana de la
//! ventana para que un cuadro perdido no la dispare.
//!
//! Los umbrales salen de un barrido sintético y son PROVISORIOS: el estudio de
//! validación los va a calibrar, porque cada medición queda guardada con su temblor.

use serde_json::{json, Value};
use std::collections::VecDeque;

use crate::js::{campo, numero, redondear, texto_numero, verdadero};

/// Hombros, codos, muñecas, caderas, rodillas, tobillos.
pub const CLAVE: [usize; 12] = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
/// Hasta 0,025 el conteo es exacto en 12 de 12; desde 0,031 empieza a perder; 0,046 pierde casi siempre.
pub const DUDOSO: f64 = 0.030;
pub const MALO: f64 = 0.045;
/// Cuadros que hacen falta antes de decir algo.
pub const MIN_MUESTRAS: usize = 12;
/// El cartel grande, que se lee a 2,5 m, acepta hasta 44 caracteres.
pub const MAX_MENSAJE: usize = 44;
/// Segundos sin ver desde los que conviene decirlo (0,3 s no cuesta nada; 0,8 s ya cuesta repeticiones).
pub const SIN_VER_MIN: f64 = 0.5;

const MENSAJE_MALO: &str = "No te veo estable: más luz y ropa ajustada";
const RESULTADO_DUDOSO: &str = "La detección tuvo algo de temblor durante la prueba. El conteo puede quedarse corto en una repetición o dos.";
const RESULTADO_MALO: &str = "La detección estuvo inestable durante toda la prueba, y con ese nivel de temblor el conteo se queda corto. Conviene repetirla con más luz, ropa ajustada y el teléfono apoyado y quieto.";

pub fn constantes() -> Value {
    json!({
        "CLAVE": CLAVE, "UMBRAL": { "dudoso": DUDOSO, "malo": MALO }, "MIN_MUESTRAS": MIN_MUESTRAS,
        // Solo se avisa en vivo el nivel 'malo': un aviso que salta de más deja de leerse.
        "MENSAJE": { "malo": MENSAJE_MALO }, "MAX_MENSAJE": MAX_MENSAJE,
        "RESULTADO": { "dudoso": RESULTADO_DUDOSO, "malo": RESULTADO_MALO }, "SIN_VER_MIN": SIN_VER_MIN,
    })
}

pub fn nivel(t: f64) -> Option<&'static str> {
    if !t.is_finite() {
        None
    } else if t >= MALO {
        Some("malo")
    } else if t >= DUDOSO {
        Some("dudoso")
    } else {
        Some("bien")
    }
}

/// Mediana; NaN si no hay datos.
pub fn mediana(xs: &[f64]) -> f64 {
    if xs.is_empty() {
        return f64::NAN;
    }
    let mut a = xs.to_vec();
    a.sort_by(f64::total_cmp);
    let m = a.len() / 2;
    if a.len() % 2 == 1 { a[m] } else { (a[m - 1] + a[m]) / 2.0 }
}

/// Qué decir sobre el tiempo en que la app no estuvo mirando: si cortó la prueba,
/// si se perdieron repeticiones o (plancha) si el reloj siguió sin comprobar la posición.
pub fn sin_ver_texto(test: &str, seg: f64, termino: &Value) -> Option<String> {
    if !seg.is_finite() || seg < SIN_VER_MIN {
        return None;
    }
    let s = texto_numero(redondear(seg * 10.0) / 10.0).replacen('.', ",", 1);
    let cab = format!("Durante {s} s no te vi: alguien pasó por delante, se cortó la imagen o la cámara se quedó pegada.");
    Some(if termino.as_str() == Some("not_visible") {
        format!("{cab} La prueba se cortó ahí, así que el número es lo que alcancé a ver y no lo que hiciste. Conviene repetirla.")
    } else if matches!(test, "plank" | "sideplank" | "bridge" | "hang" | "glutebridge") {
        format!("{cab} El reloj siguió corriendo, así que esos segundos se contaron sin poder comprobar la posición.")
    } else {
        format!("{cab} Las repeticiones de ese rato no se contaron, así que el número puede quedarse corto.")
    })
}

type Puntos = Vec<(f64, f64)>;

/// El temblor de un cuadro dados los dos anteriores; NaN si no hay ningún punto clave.
pub fn temblor_cuadro(a: &[(f64, f64)], b: &[(f64, f64)], c: &[(f64, f64)]) -> f64 {
    let (mut suma, mut n) = (0.0, 0);
    for &k in &CLAVE {
        let (Some(pa), Some(pb), Some(pc)) = (a.get(k), b.get(k), c.get(k)) else { continue };
        let dx = pc.0 - 2.0 * pb.0 + pa.0;
        let dy = pc.1 - 2.0 * pb.1 + pa.1;
        if !dx.is_finite() || !dy.is_finite() {
            continue;
        }
        suma += crate::js::hypot(&[dx, dy]);
        n += 1;
    }
    if n > 0 { suma / n as f64 } else { f64::NAN }
}

/// Puntos JSON a pares (x, y); un punto que falta queda en NaN.
fn puntos_json(v: &Value) -> Option<Puntos> {
    v.as_array().map(|a| {
        a.iter()
            .map(|p| if verdadero(p) { (numero(campo(p, "x")), numero(campo(p, "y"))) } else { (f64::NAN, f64::NAN) })
            .collect()
    })
}

/// Sigue el temblor de una corrida: la ventana reciente para avisar en vivo, y
/// toda la corrida para el resumen que se guarda con el resultado.
pub struct Temblor {
    ventana: usize,
    prev2: Option<Puntos>,
    prev1: Option<Puntos>,
    recientes: VecDeque<f64>,
    todos: Vec<f64>,
}

impl Temblor {
    pub fn nuevo(op: &Value) -> Self {
        let ventana = campo(op, "ventana").as_u64().map_or(90, |v| v as usize);
        Temblor { ventana, prev2: None, prev1: None, recientes: VecDeque::new(), todos: vec![] }
    }

    pub fn empujar(&mut self, lm: Puntos) {
        let v = match (&self.prev2, &self.prev1) {
            (Some(a), Some(b)) => temblor_cuadro(a, b, &lm),
            _ => f64::NAN,
        };
        self.prev2 = self.prev1.take();
        self.prev1 = Some(lm);
        if !v.is_finite() {
            return;
        }
        self.recientes.push_back(v);
        if self.recientes.len() > self.ventana {
            self.recientes.pop_front();
        }
        self.todos.push(v);
    }

    fn reciente(&self) -> Option<f64> {
        (self.recientes.len() >= MIN_MUESTRAS).then(|| mediana(&self.recientes.iter().copied().collect::<Vec<_>>()))
    }
}

impl crate::objetos::Objeto for Temblor {
    fn metodo(&mut self, m: &str, a: &[Value]) -> Result<Value, String> {
        Ok(match m {
            "reset" => {
                *self = Temblor { ventana: self.ventana, prev2: None, prev1: None, recientes: VecDeque::new(), todos: vec![] };
                Value::Null
            }
            "push" => {
                if let Some(p) = a.first().and_then(puntos_json) {
                    self.empujar(p);
                }
                Value::Null
            }
            "temblor" => crate::js::valor_numero(self.reciente().unwrap_or(f64::NAN)),
            "nivel" => json!(self.reciente().and_then(nivel)),
            "resumen" => {
                if self.todos.len() < MIN_MUESTRAS {
                    return Ok(Value::Null);
                }
                let med = mediana(&self.todos);
                json!({ "temblor": crate::js::valor_numero(redondear(med * 1e4) / 1e4), "nivel": nivel(med), "cuadros": self.todos.len() })
            }
            _ => return Err(format!("método desconocido: {m}")),
        })
    }

    /// Búfer: [n, x0, y0, x1, y1, …]; un punto que falta va en NaN.
    fn cuadro(&mut self, buf: &mut [f64]) -> Result<(), String> {
        let n = buf.first().copied().unwrap_or(0.0) as usize;
        let lm = (0..n).map(|i| (buf.get(1 + 2 * i).copied().unwrap_or(f64::NAN), buf.get(2 + 2 * i).copied().unwrap_or(f64::NAN))).collect();
        self.empujar(lm);
        Ok(())
    }
}

pub fn despachar(f: &str, a: &dyn Fn(usize) -> Value) -> Option<Result<Value, String>> {
    Some(Ok(match f {
        "constantes" => constantes(),
        "nivelDe" => json!(nivel(if a(0).is_number() { numero(&a(0)) } else { f64::NAN })),
        "mediana" => crate::js::valor_numero(mediana(&a(0).as_array().map(|v| v.iter().map(numero).collect::<Vec<_>>()).unwrap_or_default())),
        "sinVerTexto" => json!(sin_ver_texto(&crate::js::texto(&a(0)), if a(1).is_number() { numero(&a(1)) } else { f64::NAN }, &a(2))),
        "temblorCuadro" => {
            let (p, q, r) = (puntos_json(&a(0)), puntos_json(&a(1)), puntos_json(&a(2)));
            match (p, q, r) {
                (Some(p), Some(q), Some(r)) => crate::js::valor_numero(temblor_cuadro(&p, &q, &r)),
                _ => Value::Null,
            }
        }
        _ => return None,
    }))
}
