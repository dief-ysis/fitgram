//! Reglas de JavaScript que la lógica portada necesita imitar al pie de la letra:
//! `Number(x)`, `String(x)`, verdad/falsedad, `Date.parse`, `toISOString`, `toFixed`.

use serde_json::{Map, Value};

/// `x?.k`: el campo si `x` es objeto, si no `null`.
pub fn campo<'a>(v: &'a Value, k: &str) -> &'a Value {
    v.get(k).unwrap_or(&Value::Null)
}

/// `x ?? otro`: `null` o ausente cuentan como vacío.
pub fn es_nulo(v: &Value) -> bool {
    v.is_null()
}

/// Verdad al estilo JS.
pub fn verdadero(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

/// `Number(x)`. Un campo ausente llega como `null`; quien distinga usa `numero_opt`.
pub fn numero(v: &Value) -> f64 {
    match v {
        Value::Null => 0.0,
        Value::Bool(b) => f64::from(u8::from(*b)),
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::String(s) => numero_texto(s),
        Value::Array(a) => match a.len() {
            0 => 0.0,
            1 => numero_texto(&texto(&a[0])),
            _ => f64::NAN,
        },
        Value::Object(_) => f64::NAN,
    }
}

/// `Number(r[k])` distinguiendo el campo ausente (`undefined` → NaN) de `null` (→ 0).
pub fn numero_campo(v: &Value, k: &str) -> f64 {
    match v.get(k) {
        None => f64::NAN,
        Some(x) => numero(x),
    }
}

fn numero_texto(s: &str) -> f64 {
    let t = s.trim();
    if t.is_empty() {
        return 0.0;
    }
    let (signo, cuerpo) = match t.as_bytes()[0] {
        b'-' => (-1.0, &t[1..]),
        b'+' => (1.0, &t[1..]),
        _ => (1.0, t),
    };
    if cuerpo == "Infinity" {
        return signo * f64::INFINITY;
    }
    for (pre, base) in [("0x", 16), ("0X", 16), ("0o", 8), ("0O", 8), ("0b", 2), ("0B", 2)] {
        if let Some(d) = t.strip_prefix(pre) {
            return u64::from_str_radix(d, base).map_or(f64::NAN, |n| n as f64);
        }
    }
    let valido = !cuerpo.is_empty()
        && cuerpo.bytes().all(|c| c.is_ascii_digit() || matches!(c, b'.' | b'e' | b'E' | b'+' | b'-'))
        && cuerpo.bytes().next().is_some_and(|c| c.is_ascii_digit() || c == b'.');
    if !valido {
        return f64::NAN;
    }
    cuerpo.parse::<f64>().map_or(f64::NAN, |x| signo * x)
}

/// Un número como lo escribe JS (`12`, `61.5`, `1e-7`, `1e+21`).
pub fn texto_numero(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x.is_infinite() {
        return if x > 0.0 { "Infinity".into() } else { "-Infinity".into() };
    }
    if x == 0.0 {
        return "0".into();
    }
    if x.fract() == 0.0 && x.abs() < 9.0e15 {
        return (x as i64).to_string();
    }
    let mut b = zmij::Buffer::new();
    let s = b.format_finite(x);
    // JS escribe en notación normal hasta 1e21 y desde 1e-6, y el exponente con signo.
    if let Some((m, e)) = s.split_once(['e', 'E']) {
        let exp: i32 = e.parse().unwrap_or(0);
        if (-6..21).contains(&exp) {
            return a_decimal(m, exp);
        }
        return format!("{m}e{}{exp}", if exp >= 0 { "+" } else { "" });
    }
    s.to_string()
}

/// `1.25` con exponente 3 → `1250`; con −2 → `0.0125`.
fn a_decimal(mantisa: &str, exp: i32) -> String {
    let (signo, m) = mantisa.strip_prefix('-').map_or(("", mantisa), |r| ("-", r));
    let (ent, dec) = m.split_once('.').unwrap_or((m, ""));
    let digitos = format!("{ent}{dec}");
    let punto = ent.len() as i32 + exp;
    let cuerpo = if punto <= 0 {
        format!("0.{}{digitos}", "0".repeat((-punto) as usize))
    } else if punto as usize >= digitos.len() {
        format!("{digitos}{}", "0".repeat(punto as usize - digitos.len()))
    } else {
        format!("{}.{}", &digitos[..punto as usize], &digitos[punto as usize..])
    };
    let cuerpo = cuerpo.trim_start_matches('0');
    let cuerpo = if cuerpo.starts_with('.') || cuerpo.is_empty() { format!("0{cuerpo}") } else { cuerpo.to_string() };
    format!("{signo}{cuerpo}")
}

/// `String(x)`.
pub fn texto(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.as_i64().map_or_else(|| texto_numero(n.as_f64().unwrap_or(f64::NAN)), |i| i.to_string()),
        Value::String(s) => s.clone(),
        Value::Array(a) => a.iter().map(|x| if x.is_null() { String::new() } else { texto(x) }).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}

/// Número JSON: entero si lo es (así se ve `12` y no `12.0`), si no decimal; NaN e infinito son `null`
/// (igual que `JSON.stringify`).
pub fn valor_numero(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() < 9.007_199_254_740_992e15 {
        Value::from(x as i64)
    } else {
        serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number)
    }
}

/// `Math.hypot` tal como lo hace V8 (escala por el mayor y suma con compensación de Kahan),
/// para que distancias y ángulos salgan idénticos bit a bit a los de JS.
pub fn hypot(v: &[f64]) -> f64 {
    let mut max: f64 = 0.0;
    let mut nan = false;
    for &x in v {
        let a = x.abs();
        if a.is_nan() {
            nan = true;
        } else if a > max {
            max = a;
        }
    }
    if max == f64::INFINITY {
        return f64::INFINITY;
    }
    if nan {
        return f64::NAN;
    }
    if max == 0.0 {
        return 0.0;
    }
    let (mut suma, mut comp) = (0.0f64, 0.0f64);
    for &x in v {
        let n = x.abs() / max;
        let sumando = n * n - comp;
        let prel = suma + sumando;
        comp = (prel - suma) - sumando;
        suma = prel;
    }
    suma.sqrt() * max
}

/// `Math.round`: la mitad sube hacia +∞.
pub fn redondear(x: f64) -> f64 {
    let f = x.floor();
    if x - f >= 0.5 { f + 1.0 } else { f }
}

/// `x.toFixed(f)` para f ≤ 3: redondea el valor binario exacto y con empate elige
/// el número mayor, como dice la especificación de JS.
pub fn a_fijo(x: f64, f: usize) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x < 0.0 {
        return format!("-{}", a_fijo(-x, f));
    }
    if x >= 1e21 || x.is_infinite() || f > 3 {
        return texto_numero(x);
    }
    // x = m · 2^e exacto.
    let bits = x.to_bits();
    let (exp, frac) = (((bits >> 52) & 0x7ff) as i32, bits & ((1u64 << 52) - 1));
    let (m, e) = if exp == 0 { (frac, -1074) } else { (frac | (1u64 << 52), exp - 1075) };
    let escalado = u128::from(m) * 10u128.pow(f as u32);
    let q: u128 = if e >= 0 {
        escalado << e
    } else {
        let k = (-e) as u32;
        if k >= 127 {
            0
        } else {
            let (q, resto, mitad) = (escalado >> k, escalado & ((1u128 << k) - 1), 1u128 << (k - 1));
            if resto >= mitad { q + 1 } else { q }
        }
    };
    let s = format!("{q:0>w$}", w = f + 1);
    if f == 0 { s } else { format!("{}.{}", &s[..s.len() - f], &s[s.len() - f..]) }
}

const DIA_MS: i64 = 86_400_000;

/// Días desde 1970-01-01 para una fecha civil (H. Hinnant).
pub fn dias_desde_epoca(a: i64, m: i64, d: i64) -> i64 {
    let a = if m <= 2 { a - 1 } else { a };
    let era = a.div_euclid(400);
    let ae = a - era * 400;
    let dda = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let dde = ae * 365 + ae / 4 - ae / 100 + dda;
    era * 146_097 + dde - 719_468
}

fn civil_desde_dias(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// `Date.parse` para el formato ISO que guarda la app: `AAAA-MM-DD` y
/// `AAAA-MM-DDTHH:MM[:SS[.sss]][Z|±HH:MM]`. Sin zona se toma como UTC
/// (JS usaría la hora local, pero la app siempre guarda con `Z`). Otro texto: `None`.
pub fn fecha_ms(v: &Value) -> Option<f64> {
    let s = v.as_str()?;
    let b = s.as_bytes();
    let n = |i: usize, l: usize| -> Option<i64> {
        let t = s.get(i..i + l)?;
        t.bytes().all(|c| c.is_ascii_digit()).then(|| t.parse().ok())?
    };
    if b.len() < 10 || b[4] != b'-' || b[7] != b'-' {
        return None;
    }
    let (a, m, d) = (n(0, 4)?, n(5, 2)?, n(8, 2)?);
    let largo_mes = [31, if (a % 4 == 0 && a % 100 != 0) || a % 400 == 0 { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if !(1..=12).contains(&m) || d < 1 || d > largo_mes[(m - 1) as usize] {
        return None;
    }
    let mut ms = dias_desde_epoca(a, m, d) * DIA_MS;
    if b.len() == 10 {
        return Some(ms as f64);
    }
    if b[10] != b'T' || b.len() < 16 || b[13] != b':' {
        return None;
    }
    let (h, mi) = (n(11, 2)?, n(14, 2)?);
    let mut i = 16;
    let mut seg = 0;
    let mut mil = 0;
    if b.get(i) == Some(&b':') {
        seg = n(i + 1, 2)?;
        i += 3;
        if b.get(i) == Some(&b'.') {
            let ini = i + 1;
            let mut j = ini;
            while j < b.len() && b[j].is_ascii_digit() {
                j += 1;
            }
            if j == ini {
                return None;
            }
            let frac = &s[ini..j];
            mil = format!("{frac:0<3}")[..3].parse().ok()?;
            i = j;
        }
    }
    if h > 24 || mi > 59 || seg > 59 || (h == 24 && (mi > 0 || seg > 0 || mil > 0)) {
        return None;
    }
    ms += ((h * 60 + mi) * 60 + seg) * 1000 + mil;
    match &s[i..] {
        "" | "Z" => {}
        zona => {
            let zb = zona.as_bytes();
            if zona.len() != 6 || !matches!(zb[0], b'+' | b'-') || zb[3] != b':' {
                return None;
            }
            let (zh, zm) = (zona[1..3].parse::<i64>().ok()?, zona[4..6].parse::<i64>().ok()?);
            let off = (zh * 60 + zm) * 60_000;
            ms -= if zb[0] == b'+' { off } else { -off };
        }
    }
    Some(ms as f64)
}

/// `new Date(ms).toISOString()`.
pub fn iso(ms: f64) -> Option<String> {
    if !ms.is_finite() {
        return None;
    }
    let ms = ms as i64;
    let (dias, resto) = (ms.div_euclid(DIA_MS), ms.rem_euclid(DIA_MS));
    let (a, m, d) = civil_desde_dias(dias);
    let (h, mi, s, mil) = (resto / 3_600_000, resto / 60_000 % 60, resto / 1000 % 60, resto % 1000);
    Some(format!("{a:04}-{m:02}-{d:02}T{h:02}:{mi:02}:{s:02}.{mil:03}Z"))
}

/// Copia de un objeto JSON, o vacío si no lo es.
pub fn objeto(v: &Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}

#[cfg(test)]
mod pruebas {
    use super::*;
    use serde_json::json;

    #[test]
    fn to_fixed_como_js() {
        assert_eq!(a_fijo(2.25, 1), "2.3");
        assert_eq!(a_fijo(1.005, 2), "1.00");
        assert_eq!(a_fijo(9.96, 1), "10.0");
        assert_eq!(a_fijo(4.0, 0), "4");
        assert_eq!(a_fijo(-0.04, 1), "-0.0");
        assert_eq!(a_fijo(12.0, 1), "12.0");
        assert_eq!(a_fijo(0.05, 1), "0.1");
        assert_eq!(a_fijo(0.15, 1), "0.1");
        assert_eq!(a_fijo(0.5, 0), "1");
    }

    #[test]
    fn fechas_ida_y_vuelta() {
        let ms = fecha_ms(&json!("2026-11-17T15:50:00.000Z")).unwrap();
        assert_eq!(iso(ms).unwrap(), "2026-11-17T15:50:00.000Z");
        assert_eq!(iso(fecha_ms(&json!("2026-10-01")).unwrap()).unwrap(), "2026-10-01T00:00:00.000Z");
        assert_eq!(fecha_ms(&json!("2026-11-17T12:50:00-03:00")), Some(ms));
        assert_eq!(fecha_ms(&json!("x")), None);
        assert_eq!(fecha_ms(&json!("2026-02-30")), None);
    }

    #[test]
    fn number_y_string() {
        assert!(numero(&json!("")) == 0.0 && numero(&json!(" 12 ")) == 12.0 && numero(&json!("1e3")) == 1000.0);
        assert!(numero(&json!("abc")).is_nan() && numero(&json!({})).is_nan());
        assert_eq!(texto(&json!(61.5)), "61.5");
        assert_eq!(texto(&json!(12.0)), "12");
        for (x, js) in [(0.30000000000000004, "0.30000000000000004"), (1e21, "1e+21"), (1.5e300, "1.5e+300"), (1e-7, "1e-7"), (1e-6, "0.000001"), (1.5e20, "150000000000000000000"),
            (123.456, "123.456"), (2.5e-5, "0.000025"), (1234567.125, "1234567.125"), (-4.5, "-4.5")] {
            assert_eq!(texto_numero(x), js);
        }
        assert_eq!(redondear(2.5), 3.0);
        assert_eq!(redondear(-2.5), -2.0);
    }
}
