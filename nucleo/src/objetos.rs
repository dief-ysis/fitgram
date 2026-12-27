//! Objetos que viven dentro del núcleo entre llamada y llamada (un contador por
//! prueba, un estabilizador por dibujo…). JS recibe solo un número que los
//! identifica: así lo que se arrastra cuadro a cuadro no cruza la frontera.
//!
//! Las llamadas de control van por JSON (`obj.crear`, `obj.llamar`, `obj.soltar`);
//! el cuadro de la cámara va en binario por `cuadro` (abi.rs), en un búfer de f64.

use serde_json::{json, Value};
use std::cell::RefCell;

use crate::{calidad, ejercicios, estabilizar, orientacion, recorrido};

pub trait Objeto {
    /// Un método con argumentos JSON.
    fn metodo(&mut self, nombre: &str, args: &[Value]) -> Result<Value, String>;
    /// Un cuadro en binario: lee el búfer y escribe en él la respuesta.
    fn cuadro(&mut self, _buf: &mut [f64]) -> Result<(), String> {
        Err("este objeto no recibe cuadros".into())
    }
}

thread_local! {
    static OBJETOS: RefCell<Vec<Option<Box<dyn Objeto>>>> = const { RefCell::new(Vec::new()) };
}

fn crear(tipo: &str, opciones: &Value) -> Result<Box<dyn Objeto>, String> {
    match tipo {
        "calidad.temblor" => Ok(Box::new(calidad::Temblor::nuevo(opciones))),
        "estabilizar.estabilizador" => Ok(Box::new(estabilizar::Estabilizador::nuevo(opciones))),
        "estabilizar.largos" => Ok(Box::new(estabilizar::Largos::nuevo(opciones))),
        "orientacion.sensores" => Ok(Box::new(orientacion::EstimadorSensores::nuevo(opciones))),
        "orientacion.imagen" => Ok(Box::new(orientacion::EstimadorImagen::nuevo(opciones)?)),
        "orientacion.corrector" => Ok(Box::new(orientacion::Corrector)),
        "ejercicios.analizador" => Ok(Box::new(ejercicios::Analizador::nuevo(opciones)?)),
        "recorrido.marca" => Ok(Box::new(recorrido::Marca::default())),
        _ => Err(format!("tipo de objeto desconocido: {tipo}")),
    }
}

/// Guarda el objeto y devuelve su número (reusa los huecos de los soltados).
fn guardar(o: Box<dyn Objeto>) -> usize {
    OBJETOS.with_borrow_mut(|v| match v.iter().position(Option::is_none) {
        Some(i) => {
            v[i] = Some(o);
            i
        }
        None => {
            v.push(Some(o));
            v.len() - 1
        }
    })
}

pub fn con<T>(id: usize, f: impl FnOnce(&mut dyn Objeto) -> Result<T, String>) -> Result<T, String> {
    OBJETOS.with_borrow_mut(|v| match v.get_mut(id).and_then(Option::as_mut) {
        Some(o) => f(o.as_mut()),
        None => Err(format!("no existe el objeto {id}")),
    })
}

pub fn despachar(f: &str, a: &[Value]) -> Option<Result<Value, String>> {
    let id = || a.first().and_then(Value::as_u64).map(|x| x as usize).ok_or_else(|| "falta el número del objeto".to_string());
    Some(match f {
        "crear" => crear(a.first().and_then(Value::as_str).unwrap_or(""), a.get(1).unwrap_or(&Value::Null)).map(|o| json!(guardar(o))),
        "llamar" => id().and_then(|i| con(i, |o| o.metodo(a.get(1).and_then(Value::as_str).unwrap_or(""), a.get(2..).unwrap_or(&[])))),
        "soltar" => id().map(|i| {
            OBJETOS.with_borrow_mut(|v| {
                if let Some(x) = v.get_mut(i) {
                    *x = None;
                }
            });
            Value::Null
        }),
        "vivos" => Ok(json!(OBJETOS.with_borrow(|v| v.iter().filter(|x| x.is_some()).count()))),
        _ => return None,
    })
}
