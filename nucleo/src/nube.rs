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

/// Combina lo del teléfono con lo del servidor. El historial se une, menos las mediciones borradas en cualquiera
/// de los dos (`borrados`: "prueba|fecha"). El árbol completo viene del lado que lo cambió último (`arbolEn`, ms);
/// unirlo haría volver los ejercicios desmarcados. Del perfil manda el del teléfono si tiene edad y sexo.
pub fn combinar(local: &Value, remoto: &Value, orden: &[String]) -> Value {
    let r = if remoto.is_object() { remoto } else { &Value::Null };
    let vacio = json!({});
    let o_vacio = |v: &'static str, x: &Value| -> Value { if verdadero(campo(x, v)) { campo(x, v).clone() } else { vacio.clone() } };
    let (lp, rp) = (o_vacio("profile", local), o_vacio("profile", r));
    let completo = |p: &Value| verdadero(campo(p, "age")) && verdadero(campo(p, "sex"));
    let perfil = if completo(&lp) { lp } else if completo(&rp) { rp } else { lp };
    let lista = |x: &Value, k: &str| -> Vec<Value> { campo(x, k).as_array().cloned().unwrap_or_default() };
    let unir = |a: Vec<Value>, b: Vec<Value>| -> Vec<Value> {
        let mut vistos = HashSet::new();
        a.into_iter().chain(b).filter(|x| vistos.insert(x.to_string())).collect()
    };
    let borrados = unir(lista(local, "borrados"), lista(r, "borrados"));
    let fuera: HashSet<&str> = borrados.iter().filter_map(Value::as_str).collect();
    let mut historia = juntar_historial(campo(local, "history"), campo(r, "history"), orden);
    for p in orden {
        if let Some(serie) = historia.get_mut(p.as_str()).and_then(Value::as_array_mut) {
            serie.retain(|x| campo(x, "date").as_str().is_none_or(|d| !fuera.contains(format!("{p}|{d}").as_str())));
        }
    }
    let en = |x: &Value| campo(x, "arbolEn").as_f64().unwrap_or(0.0);
    let (le, re) = (en(local), en(r));
    // Sin fecha en ninguno de los dos (datos de antes de este cambio): se unen como antes.
    let arbol = if le == 0.0 && re == 0.0 { unir(lista(local, "arbol"), lista(r, "arbol")) }
        else if le >= re { lista(local, "arbol") } else { lista(r, "arbol") };
    json!({ "profile": perfil, "history": historia, "arbol": arbol, "arbolEn": le.max(re), "borrados": borrados })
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

    #[test]
    fn lo_borrado_no_vuelve() {
        let o = vec!["pushup".to_string()];
        let d = "2026-11-01T00:00:00Z";
        // El teléfono borró la medición y desmarcó «plancha»; el servidor todavía tiene las dos.
        let l = json!({ "history": { "pushup": [] }, "borrados": [format!("pushup|{d}")], "arbol": [], "arbolEn": 2000 });
        let r = json!({ "history": { "pushup": [{ "value": 10, "date": d }] }, "arbol": ["plancha"], "arbolEn": 1000 });
        let c = combinar(&l, &r, &o);
        assert_eq!(c["history"]["pushup"], json!([]));
        assert_eq!(c["arbol"], json!([]));
        // Y al revés: otro teléfono que no sabe del borrado tampoco lo trae de vuelta.
        let c2 = combinar(&r, &c, &o);
        assert_eq!(c2["history"]["pushup"], json!([]));
        assert_eq!(c2["arbol"], json!([]));
        assert_eq!(c2["arbolEn"], json!(2000.0));
    }
}
