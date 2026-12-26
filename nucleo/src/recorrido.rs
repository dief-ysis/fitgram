//! Medidor de recorrido (29-nov-2026, pedido de Elías): cuánto bajó la persona en la
//! repetición y dónde está la meta que la hace válida. La meta sale de los mismos
//! umbrales que usa el conteo (los manda JS desde EX_CONFIG): el medidor no decide nada.

use serde_json::Value;

use crate::js::{campo, valor_numero};

/// Brazos bien estirados: 0 % del recorrido.
const ARRIBA_CODO: f64 = 165.0;
/// De pie, la cadera queda ~0,9 muslos sobre la rodilla.
const ARRIBA_CADERA: f64 = -0.9;
const ARRIBA_RODILLA: f64 = 170.0;

fn fin(v: &Value) -> Option<f64> {
    v.as_f64().filter(|x| x.is_finite())
}

/// 0 = arriba, 1 = justo en la meta; puede pasar de 1. None si no hay recorrido o falta la señal.
/// `metas`: { bottomElbow (de la prueba), parallelTol, bottomKnee } de EX_CONFIG.
pub fn progreso(test: &str, m: &Value, metas: &Value) -> Option<f64> {
    if !m.is_object() {
        return None;
    }
    let max0 = |x: f64| if x.is_nan() { f64::NAN } else { x.max(0.0) };
    match test {
        "pushup" | "dip" => {
            let codo = fin(campo(m, "elbow"))?;
            let meta = fin(campo(metas, "bottomElbow")).unwrap_or(f64::NAN);
            Some(max0((ARRIBA_CODO - codo) / (ARRIBA_CODO - meta)))
        }
        "squat" => {
            let tol = fin(campo(metas, "parallelTol")).unwrap_or(f64::NAN);
            if let Some(hk) = fin(campo(m, "hipKnee")) {
                return Some(max0((hk - ARRIBA_CADERA) / (-tol - ARRIBA_CADERA)));
            }
            let rod = fin(campo(m, "knee"))?;
            let meta = fin(campo(metas, "bottomKnee")).unwrap_or(f64::NAN);
            Some(max0((ARRIBA_RODILLA - rod) / (ARRIBA_RODILLA - meta)))
        }
        _ => None,
    }
}

/// Lo más profundo de la repetición en curso; se reinicia al volver arriba.
#[derive(Default)]
pub struct Marca {
    max: f64,
}

impl crate::objetos::Objeto for Marca {
    fn metodo(&mut self, m: &str, _a: &[Value]) -> Result<Value, String> {
        match m {
            "reset" => {
                self.max = 0.0;
                Ok(Value::Null)
            }
            _ => Err(format!("método desconocido: {m}")),
        }
    }
    /// Búfer: [p] (NaN = sin dato). Responde [max].
    fn cuadro(&mut self, buf: &mut [f64]) -> Result<(), String> {
        let p = buf[0];
        if !p.is_nan() {
            if p < 0.15 && self.max > 0.4 {
                self.max = 0.0; // volvió arriba: empieza otra repetición
            }
            if p > self.max {
                self.max = p;
            }
        }
        buf[0] = self.max;
        Ok(())
    }
}

pub fn despachar(f: &str, a: &dyn Fn(usize) -> Value) -> Option<Result<Value, String>> {
    Some(Ok(match f {
        "progreso" => progreso(a(0).as_str().unwrap_or(""), &a(1), &a(2)).map_or(Value::Null, valor_numero),
        _ => return None,
    }))
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use serde_json::json;

    #[test]
    fn meta_y_marca() {
        let metas = json!({ "bottomElbow": 90, "parallelTol": 0.1, "bottomKnee": 100 });
        assert_eq!(progreso("pushup", &json!({ "elbow": 90 }), &metas), Some(1.0));
        assert_eq!(progreso("plank", &json!({ "elbow": 90 }), &metas), None);
        assert_eq!(progreso("squat", &json!({ "knee": 170 }), &metas), Some(0.0));
    }
}
