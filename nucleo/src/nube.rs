//! Combinar el avance del teléfono con el del servidor sin perder nada.
//! (El cliente HTTP y el reintento por 409 quedan en JS: son red, no lógica.)

use serde_json::{json, Map, Value};
use std::collections::HashSet;

use crate::historial::{orden, recortar, MAX_POR_PRUEBA};
use crate::js::{campo, verdadero};

/// Junta dos historiales: une las series sin repetir resultados de la misma fecha.
pub fn juntar_historial(a: &Value, b: &Value, orden: &[String]) -> Value {
    let mut h = Map::new();
    for p in orden {
        let mut vistas = HashSet::new();
        let serie = |x: &Value| campo(x, p).as_array().cloned().unwrap_or_default();
        let juntos: Vec<Value> = serie(a)
            .into_iter()
            .chain(serie(b))
            .filter(|r| verdadero(r) && verdadero(campo(r, "date")) && vistas.insert(campo(r, "date").to_string()))
            .collect();
        h.insert(p.clone(), Value::Array(juntos));
    }
    recortar(&Value::Object(h), orden, MAX_POR_PRUEBA)
}

/// Combina lo del teléfono con lo del servidor: historial y árbol se unen; del
/// perfil manda el del teléfono si tiene edad y sexo.
pub fn combinar(local: &Value, remoto: &Value, orden: &[String]) -> Value {
    let r = if remoto.is_object() { remoto } else { &Value::Null };
    let vacio = json!({});
    let o_vacio = |v: &'static str, x: &Value| -> Value { if verdadero(campo(x, v)) { campo(x, v).clone() } else { vacio.clone() } };
    let (lp, rp) = (o_vacio("profile", local), o_vacio("profile", r));
    let completo = |p: &Value| verdadero(campo(p, "age")) && verdadero(campo(p, "sex"));
    let perfil = if completo(&lp) { lp } else if completo(&rp) { rp } else { lp };
    let mut vistos = HashSet::new();
    let arbol: Vec<Value> = campo(local, "arbol")
        .as_array()
        .into_iter()
        .flatten()
        .chain(campo(r, "arbol").as_array().into_iter().flatten())
        .filter(|x| vistos.insert(x.to_string()))
        .cloned()
        .collect();
    json!({ "profile": perfil, "history": juntar_historial(campo(local, "history"), campo(r, "history"), orden), "arbol": arbol })
}

pub fn despachar(f: &str, a: &dyn Fn(usize) -> Value) -> Option<Result<Value, String>> {
    Some(Ok(match f {
        "juntarHistorial" => juntar_historial(&a(0), &a(1), &orden(&a(2))),
        "combinar" => combinar(&a(0), &a(1), &orden(&a(2))),
        _ => return None,
    }))
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn une_sin_repetir_y_respeta_perfil_local() {
        let o = vec!["pushup".to_string()];
        let l = json!({ "profile": { "age": 20, "sex": "M" }, "arbol": ["colgarse"],
            "history": { "pushup": [{ "value": 10, "date": "2026-11-01T00:00:00Z" }] } });
        let r = json!({ "profile": { "age": 25, "sex": "F" }, "arbol": ["colgarse", "plancha"],
            "history": { "pushup": [{ "value": 10, "date": "2026-11-01T00:00:00Z" }, { "value": 12, "date": "2026-12-01T00:00:00Z" }] } });
        let c = combinar(&l, &r, &o);
        assert_eq!(c["profile"]["age"], 20);
        assert_eq!(c["arbol"], json!(["colgarse", "plancha"]));
        assert_eq!(c["history"]["pushup"].as_array().unwrap().len(), 2);
    }
}
