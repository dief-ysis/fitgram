//! Historial de evaluaciones: cada prueba es una serie de resultados ordenada por fecha.
//!
//! Vocabulario:
//!   resultado  una corrida guardada: { value, date, invalid, profile, ... }
//!   serie      todos los resultados de una prueba, del más viejo al más nuevo
//!   historial  { pushup: serie, squat: serie, plank: serie }
//!   vuelta     la n-ésima vez que se hace cada prueba
//!
//! Los resultados son objetos JSON abiertos (la app les agrega campos); aquí se
//! leen los que importan y el resto se conserva tal cual.

use serde_json::{json, Map, Value};

use crate::js::{a_fijo, campo, es_nulo, fecha_ms, iso, numero, numero_campo, objeto, redondear, texto, texto_numero, valor_numero, verdadero};

/// Tope por prueba: localStorage ronda los 5 MB.
pub const MAX_POR_PRUEBA: usize = 50;
/// «Repítela cada 4 semanas.» ⚖️ José decide si pasa a 2 semanas.
pub const CICLO_DIAS: i64 = 28;
const DIA: f64 = 86_400_000.0;

/// Las pruebas en orden, tal como llegan de JS.
pub fn orden(v: &Value) -> Vec<String> {
    v.as_array().map(|a| a.iter().map(texto).collect()).unwrap_or_default()
}

pub fn es_resultado(r: &Value) -> bool {
    let (Some(_), v) = (r.as_object(), campo(r, "value")) else { return false };
    numero_campo(r, "value").is_finite() && !v.is_null() && v.as_str() != Some("") && fecha_ms(campo(r, "date")).is_some()
}

fn t(r: &Value) -> f64 {
    fecha_ms(campo(r, "date")).unwrap_or(f64::NAN)
}

fn serie<'a>(h: &'a Value, prueba: &str) -> &'a [Value] {
    h.get(prueba).and_then(Value::as_array).map_or(&[], Vec::as_slice)
}

pub fn historial_vacio(orden: &[String]) -> Value {
    Value::Object(orden.iter().map(|t| (t.clone(), json!([]))).collect())
}

/// Normaliza: descarta lo inválido, ordena por fecha, corta en el tope y deja el
/// log de repeticiones solo en la última entrada de cada prueba.
pub fn recortar(h: &Value, orden: &[String], max: usize) -> Value {
    let mut out = Map::new();
    for p in orden {
        let mut arr: Vec<Value> = serie(h, p).iter().filter(|r| es_resultado(r)).cloned().collect();
        arr.sort_by(|a, b| t(a).total_cmp(&t(b)));
        let arr = arr.split_off(arr.len().saturating_sub(max));
        let n = arr.len();
        let arr = arr
            .into_iter()
            .enumerate()
            .map(|(i, mut r)| {
                if i + 1 != n {
                    if let Some(o) = r.as_object_mut() {
                        if o.get("log").is_some_and(|l| !l.is_null()) {
                            o.shift_remove("log");
                        }
                    }
                }
                r
            })
            .collect();
        out.insert(p.clone(), Value::Array(arr));
    }
    Value::Object(out)
}

pub fn ultimo(h: &Value, prueba: &str) -> Value {
    serie(h, prueba).last().cloned().unwrap_or(Value::Null)
}

/// El último resultado de cada prueba.
pub fn ultimos(h: &Value, orden: &[String]) -> Value {
    Value::Object(orden.iter().filter_map(|p| serie(h, p).last().map(|r| (p.clone(), r.clone()))).collect())
}

/// Lee lo guardado en el teléfono, venga de la versión con serie o de la que
/// guardaba un solo resultado. Nadie pierde su medición al actualizar.
pub fn migrar(guardado: &Value, orden: &[String]) -> Value {
    let suelto = |p: &str| campo(campo(guardado, "results"), p).clone();
    let crudo = campo(guardado, "history");
    let h = if crudo.is_object() || crudo.is_array() {
        let mut h = recortar(crudo, orden, MAX_POR_PRUEBA);
        for p in orden {
            let ult = suelto(p);
            let fecha = campo(&ult, "date");
            if es_resultado(&ult) && !serie(&h, p).iter().any(|r| campo(r, "date") == fecha) {
                let mut s = serie(&h, p).to_vec();
                s.push(ult);
                let mut uno = recortar(&json!({ p.as_str(): s }), std::slice::from_ref(p), MAX_POR_PRUEBA);
                h[p.as_str()] = uno[p.as_str()].take();
            }
        }
        h
    } else {
        let mut h = historial_vacio(orden);
        for p in orden {
            let ult = suelto(p);
            if es_resultado(&ult) {
                h[p.as_str()] = json!([ult]);
            }
        }
        h
    };
    let r = ultimos(&h, orden);
    json!({ "history": h, "results": r })
}

/// Agrega un resultado (devuelve un historial nuevo).
pub fn agregar(h: &Value, prueba: &str, r: &Value, orden: &[String], max: usize) -> Value {
    let mut base = Map::new();
    for p in orden {
        base.insert(p.clone(), Value::Array(serie(h, p).to_vec()));
    }
    let mut s = serie(&Value::Object(base.clone()), prueba).to_vec();
    s.push(r.clone());
    base.insert(prueba.to_string(), Value::Array(s));
    recortar(&Value::Object(base), orden, max)
}

pub fn mejor(h: &Value, prueba: &str) -> Value {
    let mut b: Option<&Value> = None;
    for r in serie(h, prueba) {
        if b.is_none_or(|b| numero_campo(r, "value") > numero_campo(b, "value")) {
            b = Some(r);
        }
    }
    b.cloned().unwrap_or(Value::Null)
}

/// Por qué dos mediciones no se pueden comparar: 'protocolo' (flexiones con
/// perfiles de distinto sexo: CSEP mide distinto) o 'reglas' (otra huella de conteo).
pub fn no_comparable(prueba: &str, prev: &Value, curr: &Value) -> Value {
    let (sp, sc) = (campo(campo(prev, "profile"), "sex"), campo(campo(curr, "profile"), "sex"));
    if prueba == "pushup" && verdadero(sp) && verdadero(sc) && sp != sc {
        return json!("protocolo");
    }
    let (rp, rc) = (campo(prev, "reglas"), campo(curr, "reglas"));
    if verdadero(rp) && verdadero(rc) && rp != rc {
        return json!("reglas");
    }
    Value::Null
}

/// Lo que cambió entre la última medición y la anterior; `null` la primera vez.
pub fn delta(h: &Value, prueba: &str) -> Value {
    let arr = serie(h, prueba);
    if arr.len() < 2 {
        return Value::Null;
    }
    let (prev, curr) = (&arr[arr.len() - 2], &arr[arr.len() - 1]);
    let diff = numero_campo(curr, "value") - numero_campo(prev, "value");
    let best = mejor(h, prueba);
    let es_mejor = best.is_null() || numero_campo(curr, "value") >= numero_campo(&best, "value");
    json!({
        "test": prueba, "prev": prev, "curr": curr, "diff": valor_numero(diff),
        "dir": if diff > 0.0 { "up" } else if diff < 0.0 { "down" } else { "same" },
        "days": valor_numero(redondear((t(curr) - t(prev)) / DIA)),
        "count": arr.len(),
        "isBest": es_mejor,
        "noComparable": no_comparable(prueba, prev, curr),
    })
}

/// Las evaluaciones agrupadas: la vuelta n toma la n-ésima medición de cada prueba.
pub fn vueltas(h: &Value, orden: &[String]) -> Value {
    let n = orden.iter().map(|p| serie(h, p).len()).max().unwrap_or(0);
    let mut out = vec![];
    for i in 0..n {
        let mut res = Map::new();
        let mut fecha = Value::Null;
        for p in orden {
            let Some(r) = serie(h, p).get(i) else { continue };
            res.insert(p.clone(), r.clone());
            if fecha.is_null() || t(r) > fecha_ms(&fecha).unwrap_or(f64::NAN) {
                fecha = campo(r, "date").clone();
            }
        }
        let completa = orden.iter().all(|p| res.contains_key(p));
        out.push(json!({ "n": i + 1, "date": fecha, "results": res, "complete": completa }));
    }
    json!(out)
}

/// Cuánto falta (o hace cuánto se pasó) para la siguiente evaluación.
pub fn cuando_toca(h: &Value, orden: &[String], ahora_ms: f64) -> Result<Value, String> {
    let fechas: Vec<f64> = orden.iter().filter_map(|p| serie(h, p).last()).map(t).collect();
    if fechas.is_empty() {
        return Ok(json!({ "due": false, "sinceDays": null, "daysLeft": null, "date": null, "cycleDays": CICLO_DIAS }));
    }
    let ult = if fechas.iter().any(|x| x.is_nan()) { f64::NAN } else { fechas.iter().copied().fold(f64::NEG_INFINITY, f64::max) };
    let desde = redondear((ahora_ms - ult) / DIA);
    Ok(json!({
        "due": desde >= CICLO_DIAS as f64,
        "sinceDays": valor_numero(desde),
        "daysLeft": valor_numero((CICLO_DIAS as f64 - desde).max(0.0)),
        "date": iso(ult).ok_or("Invalid time value")?,
        "cycleDays": CICLO_DIAS,
    }))
}

/// Una línea con el cambio. Sin adjetivos: el número y los días.
pub fn texto_delta(d: &Value, prueba: &Value) -> String {
    if !verdadero(d) {
        return String::new();
    }
    let segs = campo(prueba, "unit").as_str() == Some("s");
    let diff = numero(campo(d, "diff"));
    let mag = a_fijo(diff.abs(), usize::from(segs)).replacen('.', ",", 1);
    let unidad = if segs { " s" } else if diff.abs() == 1.0 { " repetición" } else { " repeticiones" };
    let dias = match numero(campo(d, "days")) {
        x if x == 0.0 => "hoy mismo".to_string(),
        x if x == 1.0 => "hace 1 día".to_string(),
        _ => format!("hace {} días", texto(campo(d, "days"))),
    };
    match campo(d, "dir").as_str() {
        Some("same") => format!("Lo mismo que {dias}."),
        Some("up") => format!("Subiste +{mag}{unidad} respecto a {dias}."),
        _ => format!("Bajaste -{mag}{unidad} respecto a {dias}."),
    }
}

/// Puntos para el gráfico de una prueba: x repartido parejo, y según el valor.
pub fn puntos(h: &Value, prueba: &str, w: f64, alto: f64, pad: f64) -> Value {
    let arr = serie(h, prueba);
    if arr.len() < 2 {
        return json!([]);
    }
    let vals: Vec<f64> = arr.iter().map(|r| numero_campo(r, "value")).collect();
    let min_js = |a: f64, b: f64| if a.is_nan() || b.is_nan() { f64::NAN } else { a.min(b) };
    let max_js = |a: f64, b: f64| if a.is_nan() || b.is_nan() { f64::NAN } else { a.max(b) };
    let lo = vals.iter().copied().fold(f64::INFINITY, min_js);
    let hi = vals.iter().copied().fold(f64::NEG_INFINITY, max_js);
    let span = if hi - lo == 0.0 || (hi - lo).is_nan() { 1.0 } else { hi - lo };
    let ult = (arr.len() - 1) as f64;
    json!(arr
        .iter()
        .zip(&vals)
        .enumerate()
        .map(|(i, (r, &v))| json!({
            "x": valor_numero(pad + (i as f64 * (w - 2.0 * pad)) / ult),
            "y": valor_numero(alto - pad - ((v - lo) * (alto - 2.0 * pad)) / span),
            "value": valor_numero(v),
            "date": campo(r, "date"),
        }))
        .collect::<Vec<_>>())
}

/// Quita una medición (por prueba y fecha exacta).
pub fn quitar(h: &Value, prueba: &str, fecha: &Value) -> Value {
    let mut out = objeto(h);
    let s: Vec<Value> = serie(h, prueba).iter().filter(|r| campo(r, "date") != fecha).cloned().collect();
    out.insert(prueba.to_string(), Value::Array(s));
    Value::Object(out)
}

fn celda(v: &str) -> String {
    if v.contains([';', '"', '\n']) { format!("\"{}\"", v.replace('"', "\"\"")) } else { v.to_string() }
}

fn o_vacio(v: &Value) -> String {
    if es_nulo(v) { String::new() } else { texto(v) }
}

fn si_verdad(v: &Value) -> String {
    if verdadero(v) { texto(v) } else { String::new() }
}

fn numero_finito(v: &Value) -> Option<f64> {
    v.as_f64().filter(|x| x.is_finite())
}

/// El historial en CSV (separador ;, coma decimal: Excel en Chile).
/// `desc[prueba][i]` trae {categoria, tabla, banda, unidad}: lo calcula la app,
/// que es la que sabe clasificar.
pub fn a_csv(h: &Value, orden: &[String], desc: &Value) -> String {
    let cab = ["fecha", "prueba", "valor", "unidad", "no_validas", "categoria", "tabla", "banda", "edad", "sexo", "termino",
        "calidad", "inclinacion", "inclinacion_fuente", "telefono_movido", "cuadros_por_segundo", "modelo", "modo"];
    let mut filas = vec![];
    for p in orden {
        for (i, r) in serie(h, p).iter().enumerate() {
            let d = desc.get(p.as_str()).and_then(|x| x.get(i)).unwrap_or(&Value::Null);
            let cap = campo(r, "captura");
            let ren = campo(r, "rendimiento");
            let prof = campo(r, "profile");
            let fecha: String = si_verdad(campo(r, "date")).chars().take(16).collect::<String>().replacen('T', " ", 1);
            let roll = if verdadero(cap) { numero_finito(campo(cap, "roll")).map(|x| texto_numero(x).replacen('.', ",", 1)) } else { None };
            let fps = numero_finito(campo(ren, "fps")).map(|x| texto_numero(x).replacen('.', ",", 1));
            let movido = if verdadero(cap) { if verdadero(campo(cap, "movido")) { "sí" } else { "no" } } else { "" };
            let fila = [
                fecha,
                p.clone(),
                o_vacio(campo(r, "value")).replacen('.', ",", 1),
                si_verdad(campo(d, "unidad")),
                o_vacio(campo(r, "invalid")),
                si_verdad(campo(d, "categoria")),
                si_verdad(campo(d, "tabla")),
                si_verdad(campo(d, "banda")),
                o_vacio(campo(prof, "age")),
                o_vacio(campo(prof, "sex")),
                si_verdad(campo(r, "endReason")),
                si_verdad(campo(campo(r, "calidad"), "nivel")),
                roll.unwrap_or_default(),
                si_verdad(campo(cap, "fuente")),
                movido.into(),
                fps.unwrap_or_default(),
                si_verdad(campo(ren, "modelo")),
                si_verdad(campo(r, "mode")),
            ];
            filas.push(fila.iter().map(|c| celda(c)).collect::<Vec<_>>().join(";"));
        }
    }
    filas.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
    let mut s = cab.join(";");
    for f in filas {
        s.push('\n');
        s.push_str(&f);
    }
    s.push('\n');
    s
}

/// Atiende las llamadas `historial.*` desde JS.
pub fn despachar(f: &str, a: &dyn Fn(usize) -> Value) -> Option<Result<Value, String>> {
    let s = |i: usize| texto(&a(i));
    let max = |i: usize| a(i).as_u64().map_or(MAX_POR_PRUEBA, |m| m as usize);
    Some(Ok(match f {
        "constantes" => json!({ "MAX_PER_TEST": MAX_POR_PRUEBA, "CYCLE_DAYS": CICLO_DIAS }),
        "emptyHistory" => historial_vacio(&orden(&a(0))),
        "trim" => recortar(&a(0), &orden(&a(1)), max(2)),
        "latestOf" => ultimo(&a(0), &s(1)),
        "latestMap" => ultimos(&a(0), &orden(&a(1))),
        "migrateStore" => migrar(&a(0), &orden(&a(1))),
        "pushResult" => agregar(&a(0), &s(1), &a(2), &orden(&a(3)), max(4)),
        "bestOf" => mejor(&a(0), &s(1)),
        "deltaOf" => delta(&a(0), &s(1)),
        "noComparable" => no_comparable(&s(0), &a(1), &a(2)),
        "roundsOf" => vueltas(&a(0), &orden(&a(1))),
        "dueInfo" => return Some(cuando_toca(&a(0), &orden(&a(1)), numero(&a(2)))),
        "deltaText" => json!(texto_delta(&a(0), &a(1))),
        "sparkPoints" => puntos(&a(0), &s(1), numero(&a(2)), numero(&a(3)), a(4).as_f64().unwrap_or(3.0)),
        "removeResult" => quitar(&a(0), &s(1), &a(2)),
        "toCSV" => json!(a_csv(&a(0), &orden(&a(1)), &a(2))),
        _ => return None,
    }))
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn o() -> Vec<String> {
        ["pushup", "squat", "plank"].map(String::from).to_vec()
    }

    #[test]
    fn recorta_ordena_y_quita_log() {
        let h = json!({ "pushup": [
            { "value": 30, "date": "2026-11-02T00:00:00Z", "log": [1] },
            { "value": 20, "date": "2026-11-01T00:00:00Z", "log": [2] },
            { "value": null, "date": "2026-11-03T00:00:00Z" }] });
        let r = recortar(&h, &o(), 50);
        assert_eq!(r["pushup"].as_array().unwrap().len(), 2);
        assert_eq!(r["pushup"][0]["value"], 20);
        assert!(r["pushup"][0].get("log").is_none());
        assert_eq!(r["pushup"][1]["log"], json!([1]));
    }

    #[test]
    fn delta_y_texto() {
        let h = json!({ "plank": [
            { "value": 60, "date": "2026-10-01T00:00:00Z" },
            { "value": 62.25, "date": "2026-10-29T00:00:00Z" }] });
        let d = delta(&h, "plank");
        assert_eq!(d["days"], 28);
        assert_eq!(texto_delta(&d, &json!({ "unit": "s" })), "Subiste +2,3 s respecto a hace 28 días.");
    }
}
