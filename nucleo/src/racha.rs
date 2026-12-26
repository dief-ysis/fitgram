//! Racha de días seguidos jugando. Las fechas son textos 'AAAA-MM-DD' en hora local.

use serde_json::{json, Value};
use std::collections::HashSet;

/// Número de día absoluto para una fecha civil (algoritmo de H. Hinnant).
pub fn dia_numero(txt: &str) -> Option<i64> {
    let b = txt.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let num = |r: std::ops::Range<usize>| -> Option<i64> {
        let s = &txt[r];
        s.bytes().all(|c| c.is_ascii_digit()).then(|| s.parse().ok()).flatten()
    };
    let (mut a, mes, d) = (num(0..4)?, num(5..7)?, num(8..10)?);
    if !(1..=12).contains(&mes) || !(1..=31).contains(&d) {
        return None;
    }
    a -= if mes <= 2 { 1 } else { 0 };
    let era = a.div_euclid(400);
    let ae = a - era * 400;
    let dda = (153 * (mes + if mes > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let dde = ae * 365 + ae / 4 - ae / 100 + dda;
    Some(era * 146097 + dde)
}

/// Igual que `dia_numero`, para un valor que puede no ser texto.
pub fn dia_numero_valor(v: &Value) -> Option<i64> {
    v.as_str().and_then(dia_numero)
}

/// Convierte el arreglo de fechas que manda JS (puede venir nulo).
pub fn lista(v: &Value) -> Vec<Value> {
    v.as_array().cloned().unwrap_or_default()
}

/// Días seguidos que terminan hoy o ayer.
pub fn racha(fechas: &[Value], hoy: &Value) -> i64 {
    let Some(h) = dia_numero_valor(hoy) else { return 0 };
    let dias: HashSet<i64> = fechas.iter().filter_map(dia_numero_valor).filter(|&n| n <= h).collect();
    let mut d = if dias.contains(&h) { h } else { h - 1 };
    let mut n = 0;
    while dias.contains(&d) {
        n += 1;
        d -= 1;
    }
    n
}

/// Lo que muestra la tarjeta «Juego de hoy».
pub fn estado_del_dia(fechas: &[Value], hoy: &Value) -> Value {
    let n = racha(fechas, hoy);
    let jugo_hoy = fechas.iter().any(|f| f == hoy);
    if jugo_hoy {
        let titulo = if n >= 2 { format!("🔥 {n} días seguidos") } else { "Jugaste hoy ✓".into() };
        return json!({ "racha": n, "jugoHoy": true, "titulo": titulo,
            "detalle": "Listo por hoy. Puedes jugar otra vez si quieres." });
    }
    if n > 0 {
        let dias = if n == 1 { "día" } else { "días" };
        return json!({ "racha": n, "jugoHoy": false, "titulo": format!("🔥 Racha de {n} {dias}"),
            "detalle": "Juega hoy para no cortarla." });
    }
    json!({ "racha": 0, "jugoHoy": false, "titulo": "Juego de hoy",
        "detalle": "Unos minutos con sentadillas, flexiones o press. Empieza tu racha." })
}

/// Cuándo toca la evaluación periódica. Recibe lo que da `Hist.dueInfo`.
pub fn aviso_evaluacion(info: &Value) -> Value {
    let since = info.get("sinceDays").filter(|v| !v.is_null());
    let Some(since) = since else {
        return json!({ "toca": true, "texto": "Todavía no te evalúas. Son 3 pruebas, unos 10 minutos." });
    };
    if info.get("due").is_some_and(verdadero) {
        return json!({ "toca": true, "texto": format!("Te toca evaluarte: tu última evaluación fue hace {} días.", texto(since)) });
    }
    let d = info.get("daysLeft").unwrap_or(&Value::Null);
    let dias = if d.as_f64() == Some(1.0) { "día" } else { "días" };
    json!({ "toca": false, "texto": format!("Próxima evaluación en {} {dias}. Mientras, entrena con el juego.", texto(d)) })
}

/// Verdad al estilo JS para los valores que llegan de `dueInfo`.
fn verdadero(v: &Value) -> bool {
    match v {
        Value::Bool(b) => *b,
        Value::Null => false,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

/// Un número como lo escribiría JS en una plantilla (`5`, no `5.0`).
fn texto(v: &Value) -> String {
    match v {
        Value::Number(n) => match n.as_f64() {
            Some(x) if x.fract() == 0.0 && x.abs() < 1e15 => format!("{}", x as i64),
            _ => n.to_string(),
        },
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        otro => otro.to_string(),
    }
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn f(v: &[&str]) -> Vec<Value> {
        v.iter().map(|s| json!(s)).collect()
    }

    #[test]
    fn racha_basica() {
        let hoy = json!("2026-12-08");
        assert_eq!(racha(&f(&[]), &hoy), 0);
        assert_eq!(racha(&f(&["2026-12-08", "2026-12-07", "2026-12-06"]), &hoy), 3);
        assert_eq!(racha(&f(&["2026-12-07"]), &hoy), 1);
        assert_eq!(racha(&f(&["2026-12-06"]), &hoy), 0);
    }

    #[test]
    fn cambio_de_anio_y_bisiesto() {
        assert_eq!(racha(&f(&["2024-02-28", "2024-02-29", "2024-03-01"]), &json!("2024-03-01")), 3);
        assert_eq!(racha(&f(&["2026-12-31", "2027-01-01"]), &json!("2027-01-01")), 2);
        assert_eq!(dia_numero("2026-13-01"), None);
        assert_eq!(dia_numero("hola"), None);
    }
}
