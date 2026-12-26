//! Baremos y clasificación para edades de 18 a 30 años.
//! Flexiones: CSEP/ACSM · Sentadillas: ACE (Mackenzie 2005) · Plancha: Strand et al. (2014) ·
//! Dominadas: China 2014 / USMC / Thomas 2020 · Fondos: Thomas 2020.
//!
//! Las tablas están en `baremos.json` (datos, no código): ⚖️ cambiarlas es una
//! decisión del equipo de ciencias del deporte. Aquí está solo la lógica.

use serde_json::{json, Value};
use std::sync::OnceLock;

use crate::js::{redondear, texto, texto_numero, valor_numero, verdadero};

fn todo() -> &'static Value {
    static B: OnceLock<Value> = OnceLock::new();
    B.get_or_init(|| serde_json::from_str(include_str!(concat!(env!("OUT_DIR"), "/baremos.min.json"))).expect("baremos.json válido"))
}

pub fn normas() -> &'static Value {
    &todo()["NORMS"]
}

fn rango() -> (f64, f64) {
    let r = &todo()["AGE_RANGE"];
    (num(&r["min"]), num(&r["max"]))
}

fn num(v: &Value) -> f64 {
    v.as_f64().unwrap_or(f64::NAN)
}

fn nums(v: &Value) -> Vec<f64> {
    v.as_array().map(|a| a.iter().map(num).collect()).unwrap_or_default()
}

fn n(x: f64) -> Value {
    valor_numero(x)
}

fn t(x: f64) -> String {
    texto_numero(x)
}

type R = Result<Value, String>;

fn rango_err(msg: impl Into<String>) -> String {
    format!("RangeError: {}", msg.into())
}

/// Edad entera dentro del rango de los baremos. Única fuente de verdad del rango.
pub fn cubre_edad(edad: &Value) -> bool {
    let Some(e) = edad.as_f64() else { return false };
    let (lo, hi) = rango();
    e.fract() == 0.0 && e >= lo && e <= hi
}

fn revisar_edad_sexo(edad: &Value, sexo: &Value) -> Result<(f64, &'static str), String> {
    if !cubre_edad(edad) {
        let (lo, hi) = rango();
        return Err(rango_err(format!("FitGram solo tiene baremos para personas de {} a {} años.", t(lo), t(hi))));
    }
    match sexo.as_str() {
        Some("M") => Ok((num(edad), "M")),
        Some("F") => Ok((num(edad), "F")),
        _ => Err(rango_err("El sexo debe ser \"M\" (hombre) o \"F\" (mujer).")),
    }
}

fn revisar_valor(v: &Value, que: &str) -> Result<f64, String> {
    match v.as_f64() {
        Some(x) if x.is_finite() && x >= 0.0 => Ok(x),
        _ => Err(rango_err(format!("{que} debe ser un número mayor o igual a 0."))),
    }
}

/// Índice de la categoría de `valor`, dados los límites inferiores de las categorías 1..n-1.
fn indice(valor: f64, mins: &[f64]) -> usize {
    mins.iter().take_while(|&&m| valor >= m).count()
}

#[derive(Clone, Copy)]
enum Estilo {
    /// ≤x / ≥y
    Le,
    /// <x / >y
    Lt,
    /// <x / ≥y
    Ge,
}

fn cats(test: &str) -> &'static Vec<Value> {
    normas()[test]["categories"].as_array().expect("categorías")
}

fn clave(c: &Value) -> &str {
    c[0].as_str().unwrap_or("")
}

fn etiqueta(c: &Value) -> &str {
    c[1].as_str().unwrap_or("")
}

/// Filas de la tabla (de menor a mayor) para puntajes enteros.
fn tabla_reps(cats: &[Value], mins: &[f64], estilo: Estilo) -> Value {
    let ult = cats.len() - 1;
    json!(cats
        .iter()
        .enumerate()
        .map(|(i, c)| {
            let min = if i == 0 { 0.0 } else { mins[i - 1] };
            let max = (i != ult).then(|| mins[i] - 1.0);
            let txt = if i == 0 {
                match estilo {
                    Estilo::Le => format!("≤{}", t(max.unwrap_or(f64::NAN))),
                    _ => format!("<{}", t(mins[0])),
                }
            } else if i == ult {
                match estilo {
                    Estilo::Lt => format!(">{}", t(min - 1.0)),
                    _ => format!("≥{}", t(min)),
                }
            } else {
                format!("{}–{}", t(min), t(max.unwrap_or(f64::NAN)))
            };
            json!({ "key": clave(c), "label": etiqueta(c), "min": n(min), "max": max.map(n), "text": txt })
        })
        .collect::<Vec<_>>())
}

fn categoria(cats: &[Value], i: usize) -> Value {
    json!({ "key": clave(&cats[i]), "label": etiqueta(&cats[i]), "index": i, "of": cats.len() })
}

fn siguiente(cats: &[Value], mins: &[f64], i: usize, valor: f64) -> Value {
    if i < cats.len() - 1 {
        json!({ "label": etiqueta(&cats[i + 1]), "needed": n(mins[i] - valor) })
    } else {
        Value::Null
    }
}

#[allow(clippy::too_many_arguments)]
fn resultado(test: &str, valor: f64, unidad: &str, banda: &str, i: usize, posicion: f64, percentil: Value, tabla: Value, sig: Value, marcas: Value) -> Value {
    json!({ "test": test, "value": n(valor), "unit": unidad, "band": banda, "category": categoria(cats(test), i),
        "position": n(posicion), "percentile": percentil, "table": tabla, "next": sig, "flags": marcas,
        "source": normas()[test]["source"].clone() })
}

fn pide(p: &Value, k: &str) -> Value {
    p.get(k).cloned().unwrap_or(Value::Null)
}

/// Banda CSEP/ACSM: 18–19 → '15–19', 20–29 → '20–29', 30 → '30–39'.
pub fn banda_flexiones(edad: &Value) -> Value {
    if !cubre_edad(edad) {
        return Value::Null;
    }
    let e = num(edad);
    json!(if e <= 19.0 { "15–19" } else if e <= 29.0 { "20–29" } else { "30–39" })
}

/// Banda ACE de sentadillas: 18–25 → '18–25', 26–30 → '26–35'.
pub fn banda_sentadillas(edad: &Value) -> Value {
    if !cubre_edad(edad) {
        return Value::Null;
    }
    let e = num(edad);
    normas()["squat"]["ageBands"]
        .as_array()
        .and_then(|b| b.iter().find(|f| e >= num(&f[0]) && e <= num(&f[1])))
        .map_or(Value::Null, |f| f[2].clone())
}

pub fn flexiones(p: &Value) -> R {
    let (edad, sexo) = revisar_edad_sexo(&pide(p, "age"), &pide(p, "sex"))?;
    let valor = revisar_valor(&pide(p, "reps"), "El número de flexiones")?.floor();
    let banda = banda_flexiones(&json!(edad));
    let tb = &normas()["pushup"]["bands"][banda.as_str().unwrap_or("")][sexo];
    let mins = nums(&tb["mins"]);
    let c = cats("pushup");
    let i = indice(valor, &mins);
    let sin_verificar = tb["unverified"].as_array().is_some_and(|u| u.iter().any(|x| x.as_str() == Some(clave(&c[i]))));
    let marcas = if sin_verificar { json!(["unverified_cut"]) } else { json!([]) };
    Ok(resultado("pushup", valor, "rep", banda.as_str().unwrap_or(""), i, redondear(i as f64 / 4.0 * 100.0), Value::Null,
        tabla_reps(c, &mins, Estilo::Le), siguiente(c, &mins, i, valor), marcas))
}

pub fn sentadillas(p: &Value) -> R {
    let (edad, sexo) = revisar_edad_sexo(&pide(p, "age"), &pide(p, "sex"))?;
    let valor = revisar_valor(&pide(p, "reps"), "El número de sentadillas")?.floor();
    let banda = banda_sentadillas(&json!(edad));
    let b = banda.as_str().unwrap_or("");
    let mins = nums(&normas()["squat"]["bands"][b][sexo]["mins"]);
    let c = cats("squat");
    let i = indice(valor, &mins);
    Ok(resultado("squat", valor, "rep", b, i, redondear(i as f64 / 6.0 * 100.0), Value::Null,
        tabla_reps(c, &mins, Estilo::Lt), siguiente(c, &mins, i, valor), json!(["questionable_source"])))
}

/// Percentil de un tiempo de plancha por interpolación lineal entre deciles (Strand 2014, Tabla 2).
pub fn percentil_plancha(seg: f64, sexo: &str) -> Result<(f64, bool), String> {
    let d = nums(&normas()["plank"]["deciles"][sexo]);
    if d.len() != 9 {
        return Err(format!("TypeError: sin deciles para el sexo {sexo:?}"));
    }
    if seg < d[0] {
        return Ok((10.0 * seg / d[0], true));
    }
    if seg > d[8] {
        return Ok((99f64.min(90.0 + 10.0 * (seg - d[8]) / (d[8] - d[7])), true));
    }
    for i in 0..8 {
        if seg <= d[i + 1] {
            return Ok((10.0 * (i + 1) as f64 + 10.0 * (seg - d[i]) / (d[i + 1] - d[i]), false));
        }
    }
    Ok((90.0, false))
}

pub fn plancha(p: &Value) -> R {
    let (_, sexo) = revisar_edad_sexo(&pide(p, "age"), &pide(p, "sex"))?;
    let seg = revisar_valor(&pide(p, "seconds"), "El tiempo de plancha")?;
    let d = nums(&normas()["plank"]["deciles"][sexo]);
    let cortes = [d[0], d[2], d[6], d[8]];
    let i = indice(seg, &cortes);
    let (pc, extrapolado) = percentil_plancha(seg, sexo)?;
    // Truncar (no redondear): apenas bajo P10 nunca dice «percentil 10» junto a «Muy bajo (<P10)».
    let pe = (pc + 1e-9).floor();
    let c = cats("plank");
    let ult = c.len() - 1;
    let tabla: Vec<Value> = c
        .iter()
        .enumerate()
        .map(|(k, x)| {
            let min = if k == 0 { 0.0 } else { cortes[k - 1] };
            let max = (k != ult).then(|| cortes[k] - 1.0);
            let txt = if k == 0 {
                format!("<{} s", t(cortes[0]))
            } else if k == ult {
                format!("≥{} s", t(min))
            } else {
                format!("{}–{} s", t(min), t(max.unwrap_or(f64::NAN)))
            };
            json!({ "key": clave(x), "label": etiqueta(x), "min": n(min), "max": max.map(n), "text": txt })
        })
        .collect();
    let sig = if i < ult { json!({ "label": etiqueta(&c[i + 1]), "needed": n((cortes[i] - seg).ceil().max(1.0)) }) } else { Value::Null };
    let pos = pe.clamp(5.0, 95.0);
    let banda = normas()["plank"]["band"].as_str().unwrap_or("");
    let marcas = if extrapolado { json!(["extrapolated"]) } else { json!([]) };
    Ok(resultado("plank", seg, "s", banda, i, pos, n(pe), json!(tabla), sig, marcas))
}

/* ---------------------------------------------------------------- pruebas con barra */

/// Función de error, Abramowitz y Stegun 7.1.26 (error máximo ≈ 1,5e-7).
fn erf(x: f64) -> f64 {
    let sg = if x < 0.0 { -1.0 } else { 1.0 };
    let a = x.abs();
    let t = 1.0 / (1.0 + 0.3275911 * a);
    let y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * (-a * a).exp();
    sg * y
}

/// Percentil (entero, 1..99) en una normal N(media, de).
fn percentil_normal(v: f64, media: f64, de: f64) -> f64 {
    redondear(50.0 * (1.0 + erf((v - media) / (de * std::f64::consts::SQRT_2)))).clamp(1.0, 99.0)
}

fn fuente(k: &str) -> Value {
    let test = match k {
        "china" => "pullup",
        _ => "dip",
    };
    if k == "usmc" {
        return json!({
            "short": "USMC (MCO 6100.13A)",
            "apa": "U.S. Marine Corps. (s.f.). Table 2-2: Hybrid pull-up/push-up test scoring tables (MCO 6100.13A).",
            "url": "https://www.fitness.marines.mil/Portals/211/Docs/PFT_CFT/PFT_CFT%20Standards/Table%202-2%20Hybrid%20Pull-up%20Push-up%20Test%20Scoring%20Tables.pdf",
        });
    }
    normas()[test]["source"].clone()
}

struct Usmc {
    etiqueta: String,
    min: f64,
    max: f64,
}

fn usmc_para(edad: f64, sexo: &str) -> Option<Usmc> {
    let u = &normas()["pullup"]["usmc"];
    let fila = u["ageBands"].as_array()?.iter().find(|f| edad >= num(&f[0]) && edad <= num(&f[1]))?;
    let et = fila[2].as_str()?.to_string();
    let b = &u["bands"][et.as_str()][sexo];
    Some(Usmc { min: num(&b["min"]), max: num(&b["max"]), etiqueta: et })
}

/// Puntaje USMC aproximado: mínimo = 40 (hombres) / 60 (mujeres), máximo = 100, lineal; bajo el mínimo = 0.
fn puntos_usmc(reps: f64, sexo: &str, u: &Usmc) -> f64 {
    let x = &normas()["pullup"]["usmc"];
    let tope = num(&x["maxPoints"]);
    if reps < u.min {
        return 0.0;
    }
    if reps >= u.max {
        return tope;
    }
    let lo = num(&x["minPoints"][sexo]);
    redondear(lo + (tope - lo) * (reps - u.min) / (u.max - u.min))
}

fn linea_usmc(reps: f64, sexo: &str, u: &Usmc, clave: &str) -> Value {
    let cab = format!("Mínimo {} · máximo {}.", t(u.min), t(u.max));
    let txt = if reps < u.min { format!("{cab} Aún no llegas al mínimo.") } else { format!("{cab} Puntaje aproximado: {}.", t(puntos_usmc(reps, sexo, u))) };
    json!({ "key": clave, "label": format!("Infantería de Marina de EE. UU. (USMC), {} años", u.etiqueta), "text": txt })
}

#[allow(clippy::too_many_arguments)]
fn resultado_barra(test: &str, valor: f64, banda: &str, cats: &[Value], i: usize, pos: f64, pc: Value, tabla: Value, sig: Value, marcas: Vec<&str>, refs: Vec<Value>, fuentes: Vec<Value>) -> Value {
    json!({ "test": test, "value": n(valor), "unit": "rep", "band": banda, "category": categoria(cats, i), "position": n(pos),
        "percentile": pc, "table": tabla, "next": sig, "flags": marcas, "references": refs,
        "source": fuentes[0].clone(), "sources": fuentes })
}

pub fn dominadas(p: &Value) -> R {
    let (edad, sexo) = revisar_edad_sexo(&pide(p, "age"), &pide(p, "sex"))?;
    let valor = revisar_valor(&pide(p, "reps"), "El número de dominadas")?.floor();
    let pu = &normas()["pullup"];
    let th = &pu["thomas"]["M"];
    let ref_thomas = || json!({ "key": "thomas", "label": "Hombres que entrenan (Thomas et al., 2020)",
        "text": format!("Percentil estimado {} (n = {}).", t(percentil_normal(valor, num(&th["mean"]), num(&th["sd"]))), texto(&th["n"])) });
    let mut marcas = vec![];
    let mut refs = vec![];
    let fila = if sexo == "M" {
        pu["china"]["M"].as_array().and_then(|a| a.iter().find(|r| edad >= num(&r["from"]) && edad <= num(&r["to"])))
    } else {
        None
    };
    if let Some(fila) = fila {
        let mins = nums(&fila["mins"]);
        let c = cats("pullup");
        let i = indice(valor, &mins);
        if verdadero(&fila["outsideFrom"]) && edad >= num(&fila["outsideFrom"]) {
            marcas.push("age_outside_sample");
        }
        marcas.extend(["estimated_norm", "trained_sample"]);
        let u = usmc_para(edad, "M").ok_or("sin banda USMC")?;
        refs.push(linea_usmc(valor, "M", &u, "usmc"));
        refs.push(ref_thomas());
        return Ok(resultado_barra("pullup", valor, fila["band"].as_str().unwrap_or(""), c, i, redondear(i as f64 / 3.0 * 100.0), Value::Null,
            tabla_reps(c, &mins, Estilo::Le), siguiente(c, &mins, i, valor), marcas, refs,
            vec![fuente("china"), fuente("usmc"), fuente("thomas")]));
    }
    let u = usmc_para(edad, sexo).ok_or("sin banda USMC")?;
    let c = pu["usmc"]["categories"].as_array().expect("categorías USMC");
    let i = if valor < u.min { 0 } else if valor < u.max { 1 } else { 2 };
    let pos = match i {
        0 => redondear(25.0 * valor / u.min),
        1 => redondear(25.0 + 70.0 * (valor - u.min) / (u.max - u.min)),
        _ => 100.0,
    };
    let mins = [u.min, u.max];
    marcas.extend(["military_standard", "estimated_norm"]);
    refs.push(json!({ "key": "usmc_points", "label": format!("Puntaje USMC aproximado, {} años", u.etiqueta),
        "text": linea_usmc(valor, sexo, &u, "x")["text"].clone() }));
    let mut fuentes = vec![fuente("usmc")];
    if sexo == "M" {
        marcas.push("trained_sample");
        refs.push(ref_thomas());
        fuentes.push(fuente("thomas"));
    }
    Ok(resultado_barra("pullup", valor, &format!("USMC {}", u.etiqueta), c, i, pos, Value::Null,
        tabla_reps(c, &mins, Estilo::Ge), siguiente(c, &mins, i, valor), marcas, refs, fuentes))
}

pub fn fondos(p: &Value) -> R {
    let (_, sexo) = revisar_edad_sexo(&pide(p, "age"), &pide(p, "sex"))?;
    let valor = revisar_valor(&pide(p, "reps"), "El número de fondos")?.floor();
    let d = &normas()["dip"];
    if sexo == "F" {
        return Ok(json!({
            "test": "dip", "value": n(valor), "unit": "rep", "band": d["noNormBand"], "category": null, "position": null, "percentile": null,
            "table": [], "next": null, "flags": ["no_norm"],
            "references": [{ "key": "no_norm", "label": "Sin baremo publicado",
                "text": "Aún no existe un baremo publicado de fondos para mujeres. FitGram guarda tu marca para comparar tu avance." }],
            "source": fuente("thomas"), "sources": [fuente("thomas")],
        }));
    }
    let th = &d["thomas"]["M"];
    let mins = nums(&th["mins"]);
    let c = cats("dip");
    let i = indice(valor, &mins);
    let pc = percentil_normal(valor, num(&th["mean"]), num(&th["sd"]));
    Ok(resultado_barra("dip", valor, d["band"].as_str().unwrap_or(""), c, i, pc.clamp(5.0, 95.0), n(pc),
        tabla_reps(c, &mins, Estilo::Le), siguiente(c, &mins, i, valor), vec!["estimated_norm", "trained_sample"], vec![], vec![fuente("thomas")]))
}

/// Índice FitGram exploratorio: promedio de las posiciones de las pruebas disponibles (0–100).
pub fn perfil(p: &Value) -> Value {
    let partes: Vec<Value> = ["pushup", "squat", "plank"]
        .iter()
        .map(|k| p.get(*k).unwrap_or(&Value::Null))
        .filter(|r| verdadero(r))
        .map(|r| json!({ "test": r["test"], "position": r["position"], "label": r["category"]["label"] }))
        .collect();
    let nota = "Índice exploratorio de FitGram: promedia posiciones de baremos distintos; no es un puntaje validado.";
    if partes.is_empty() {
        return json!({ "position": null, "label": null, "parts": partes, "note": nota });
    }
    let suma: f64 = partes.iter().map(|x| crate::js::numero(&x["position"])).sum();
    let pos = redondear(suma / partes.len() as f64);
    let et = if pos < 20.0 { "Muy bajo" } else if pos < 40.0 { "Bajo" } else if pos < 60.0 { "Medio" } else if pos < 80.0 { "Alto" } else { "Muy alto" };
    json!({ "position": n(pos), "label": et, "parts": partes, "note": nota })
}

/// Atiende las llamadas `baremos.*` desde JS.
pub fn despachar(f: &str, a: &dyn Fn(usize) -> Value) -> Option<R> {
    Some(match f {
        "datos" => Ok(todo().clone()),
        "coversAge" => Ok(json!(cubre_edad(&a(0)))),
        "ageBandPushups" => Ok(banda_flexiones(&a(0))),
        "ageBandSquats" => Ok(banda_sentadillas(&a(0))),
        "classifyPushups" => flexiones(&a(0)),
        "classifySquats" => sentadillas(&a(0)),
        "classifyPlank" => plancha(&a(0)),
        "classifyPullups" => dominadas(&a(0)),
        "classifyDips" => fondos(&a(0)),
        "plankPercentile" => {
            let s = a(1).as_str().unwrap_or("").to_string();
            percentil_plancha(crate::js::numero(&a(0)), &s).map(|(p, e)| json!({ "percentile": n(p), "extrapolated": e }))
        }
        "fitnessProfile" => Ok(perfil(&a(0))),
        _ => return None,
    })
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn flexiones_y_errores() {
        let r = flexiones(&json!({ "age": 20, "sex": "M", "reps": 25 })).unwrap();
        assert_eq!(r["band"], "20–29");
        assert_eq!(r["category"]["label"], "Bueno");
        assert_eq!(r["next"]["needed"], 4);
        assert!(flexiones(&json!({ "age": 45, "sex": "M", "reps": 20 })).unwrap_err().starts_with("RangeError: "));
        assert!(flexiones(&json!({ "age": 20, "sex": "X", "reps": 20 })).is_err());
    }

    #[test]
    fn plancha_percentil() {
        let r = plancha(&json!({ "age": 20, "sex": "M", "seconds": 110 })).unwrap();
        assert_eq!(r["percentile"], 50);
        assert_eq!(r["category"]["label"], "Promedio");
    }
}
