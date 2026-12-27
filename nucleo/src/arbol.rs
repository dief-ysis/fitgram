//! Árbol de habilidades (esquema de José Golborne, 1-dic-2026): 4 ramas, 6 niveles.
//! Un ejercicio se desbloquea al dominar todos sus requisitos; los COMBO piden
//! requisitos de dos ramas.
//!
//! ⚖️ Qué significa «dominar» cada ejercicio lo define José: el campo `meta` queda
//! vacío para que escriba el criterio sin tocar la lógica. `juego` dice qué
//! ejercicio del modo juego sirve para practicarlo.

use serde_json::{json, Value};
use std::collections::HashSet;

pub struct Rama {
    pub id: &'static str,
    pub nombre: &'static str,
    /// En minúscula, para «Fondos en paralelas (empuje)» (sin tablas Unicode).
    pub minuscula: &'static str,
    pub color: &'static str,
}

pub const RAMAS: [Rama; 4] = [
    Rama { id: "traccion", nombre: "Tracción", minuscula: "tracción", color: "#4A9EF0" },
    Rama { id: "empuje", nombre: "Empuje", minuscula: "empuje", color: "#EF6A4C" },
    Rama { id: "piernas", nombre: "Piernas", minuscula: "piernas", color: "#3DD68C" },
    Rama { id: "core", nombre: "Core", minuscula: "core", color: "#A57CF0" },
];

pub const NIVELES: [&str; 6] = ["Base", "Fundamentos", "Intermedio", "Avanzado", "Experto", "Maestría"];

pub struct Nodo {
    pub id: &'static str,
    pub nombre: &'static str,
    pub rama: &'static str,
    pub nivel: u8,
    pub req: &'static [&'static str],
    pub combo: bool,
    pub final_: bool,
    pub juego: Option<&'static str>,
    pub meta: &'static str,
    /// Prueba con la cámara que demuestra que se domina (si la app ya sabe medir el ejercicio).
    pub prueba: Option<Prueba>,
}

/// Una sesión que tiene que llegar a `meta` (repeticiones válidas o segundos) con el analizador `test`.
#[derive(Clone, Copy)]
pub struct Prueba {
    pub test: &'static str,
    pub meta: f64,
    /// Meta para mujeres cuando la fuente da otra (FitnessGram, USMC); si no, la misma.
    pub meta_f: f64,
    pub unidad: &'static str,
}

const fn n(id: &'static str, nombre: &'static str, rama: &'static str, nivel: u8, req: &'static [&'static str]) -> Nodo {
    Nodo { id, nombre, rama, nivel, req, combo: false, final_: false, juego: None, meta: "", prueba: None }
}
const fn fin(x: Nodo) -> Nodo {
    Nodo { final_: true, ..x }
}
const fn combo(x: Nodo) -> Nodo {
    Nodo { combo: true, ..x }
}
const fn juego(x: Nodo, j: &'static str) -> Nodo {
    Nodo { juego: Some(j), ..x }
}
/// ⚖️ Las metas son PROVISORIAS (26-dic-2026): las define José. Están todas aquí para cambiarlas en un solo lugar.
const fn prueba(x: Nodo, test: &'static str, meta: f64, unidad: &'static str) -> Nodo {
    Nodo { prueba: Some(Prueba { test, meta, meta_f: meta, unidad }), ..x }
}
const fn mujeres(x: Nodo, meta_f: f64) -> Nodo {
    match x.prueba {
        Some(p) => Nodo { prueba: Some(Prueba { meta_f, ..p }), ..x },
        None => x,
    }
}

pub const NODOS: [Nodo; 45] = [
    // Tracción
    prueba(n("colgarse", "Colgarse en barra", "traccion", 1, &[]), "hang", 30.0, "s"),
    mujeres(prueba(n("dom-australiana", "Dominada australiana", "traccion", 2, &["colgarse"]), "row", 14.0, "reps"), 4.0),
    n("retraccion-escapular", "Retracción escapular", "traccion", 2, &["colgarse"]),
    n("dom-negativa", "Dominada negativa", "traccion", 3, &["dom-australiana", "retraccion-escapular"]),
    mujeres(prueba(n("dominada", "Dominada", "traccion", 4, &["dom-negativa"]), "pullup", 5.0, "reps"), 3.0),
    n("dom-arquero", "Dominada arquero", "traccion", 5, &["dominada"]),
    n("dom-explosiva", "Dominada explosiva", "traccion", 5, &["dominada"]),
    fin(n("dom-una-mano", "Dominada a una mano", "traccion", 6, &["dom-arquero"])),
    fin(combo(n("muscle-up", "Muscle up", "traccion", 6, &["dom-explosiva", "fondos-paralelas"]))),
    // Empuje
    prueba(n("fondos-banco", "Fondos en banco", "empuje", 1, &[]), "benchdip", 10.0, "reps"),
    prueba(n("flex-pared", "Flexión en pared", "empuje", 1, &[]), "wallpush", 15.0, "reps"),
    prueba(n("flex-inclinada", "Flexión inclinada", "empuje", 2, &["flex-pared"]), "inclinepush", 12.0, "reps"),
    prueba(n("fondos-paralelas", "Fondos en paralelas", "empuje", 3, &["fondos-banco"]), "dip", 13.0, "reps"),
    prueba(juego(n("flexion", "Flexión de brazos", "empuje", 3, &["flex-inclinada"]), "flexion"), "pushup", 10.0, "reps"),
    n("pike", "Pike push-up", "empuje", 3, &["flex-inclinada"]),
    n("flex-aplauso", "Flexión con aplauso", "empuje", 4, &["flexion"]),
    n("flex-diamante", "Flexión diamante", "empuje", 4, &["flexion"]),
    n("parada-pared", "Parada de manos en pared", "empuje", 4, &["pike"]),
    n("flex-doble-aplauso", "Flexión con doble aplauso", "empuje", 5, &["flex-aplauso"]),
    n("flex-arquero", "Flexión arquero", "empuje", 5, &["flex-diamante"]),
    n("parada-libre", "Parada de manos libre", "empuje", 5, &["parada-pared"]),
    fin(n("flex-una-mano", "Flexión a una mano", "empuje", 6, &["flex-arquero"])),
    fin(n("flex-parada", "Flexión en parada de manos", "empuje", 6, &["parada-libre"])),
    // Piernas
    prueba(n("sent-asistida", "Sentadilla asistida", "piernas", 1, &[]), "squat", 10.0, "reps"),
    prueba(n("puente-gluteo", "Puente de glúteo", "piernas", 1, &[]), "glutebridge", 30.0, "s"),
    prueba(juego(n("sentadilla", "Sentadilla", "piernas", 2, &["sent-asistida"]), "sentadilla"), "squat", 20.0, "reps"),
    prueba(n("puente-una-pierna", "Puente a una pierna", "piernas", 2, &["puente-gluteo"]), "bridge", 45.0, "s"),
    n("sent-salto", "Sentadilla con salto", "piernas", 3, &["sentadilla"]),
    n("zancada", "Zancada", "piernas", 3, &["sentadilla"]),
    combo(n("burpee", "Burpee", "piernas", 4, &["sent-salto", "flexion"])),
    n("bulgara", "Sentadilla búlgara", "piernas", 4, &["zancada"]),
    n("nordico-negativo", "Curl nórdico negativo", "piernas", 4, &["puente-una-pierna"]),
    n("pistol-asistido", "Pistol asistido", "piernas", 5, &["bulgara"]),
    n("nordico", "Curl nórdico", "piernas", 5, &["nordico-negativo"]),
    fin(n("pistol", "Pistol squat", "piernas", 6, &["pistol-asistido"])),
    // Core
    prueba(n("plancha", "Plancha", "core", 1, &[]), "plank", 30.0, "s"),
    n("hollow", "Hollow hold", "core", 2, &["plancha"]),
    prueba(n("plancha-lateral", "Plancha lateral", "core", 2, &["plancha"]), "sideplank", 45.0, "s"),
    n("elev-piernas", "Elevación de piernas", "core", 3, &["hollow"]),
    n("rodillas-pecho", "Rodillas al pecho colgado", "core", 3, &["plancha-lateral"]),
    n("l-sit", "L-sit", "core", 4, &["elev-piernas"]),
    n("toes-bar", "Toes to bar", "core", 4, &["rodillas-pecho"]),
    n("v-sit", "V-sit", "core", 5, &["l-sit"]),
    n("dragon-negativo", "Dragon flag negativo", "core", 5, &["toes-bar"]),
    fin(n("dragon-flag", "Dragon flag", "core", 6, &["v-sit", "dragon-negativo"])),
];

pub fn nodo(id: &str) -> Option<&'static Nodo> {
    NODOS.iter().find(|x| x.id == id)
}

fn rama(id: &str) -> Option<&'static Rama> {
    RAMAS.iter().find(|r| r.id == id)
}

/// Lo dominado, tal como llega de JS (un arreglo de ids).
pub fn conjunto(v: &Value) -> HashSet<String> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
}

/// Lo dominado en el orden del árbol, para devolverlo a JS siempre igual.
fn en_orden(d: &HashSet<String>) -> Value {
    let mut v: Vec<&str> = NODOS.iter().map(|x| x.id).filter(|id| d.contains(*id)).collect();
    v.extend(d.iter().map(String::as_str).filter(|id| nodo(id).is_none()));
    json!(v)
}

fn desconocido(id: &str) -> String {
    format!("ejercicio desconocido: {id}")
}

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Estado {
    Dominado,
    Disponible,
    Bloqueado,
}

impl Estado {
    pub fn texto(self) -> &'static str {
        match self {
            Estado::Dominado => "dominado",
            Estado::Disponible => "disponible",
            Estado::Bloqueado => "bloqueado",
        }
    }
}

pub fn estado(id: &str, d: &HashSet<String>) -> Result<Estado, String> {
    if d.contains(id) {
        return Ok(Estado::Dominado);
    }
    let x = nodo(id).ok_or_else(|| desconocido(id))?;
    Ok(if x.req.iter().all(|r| d.contains(*r)) { Estado::Disponible } else { Estado::Bloqueado })
}

/// Marca o desmarca. Al desmarcar, también desmarca lo que dependía de él.
pub fn alternar(id: &str, d: &HashSet<String>) -> Result<HashSet<String>, String> {
    let mut d = d.clone();
    if d.contains(id) {
        let mut quitar = vec![id.to_string()];
        while let Some(x) = quitar.pop() {
            if !d.remove(&x) {
                continue;
            }
            quitar.extend(NODOS.iter().filter(|n| n.req.contains(&x.as_str())).map(|n| n.id.to_string()));
        }
    } else if estado(id, &d)? == Estado::Disponible {
        d.insert(id.to_string());
    }
    Ok(d)
}

fn nodo_json(x: &Nodo) -> Value {
    json!({ "id": x.id, "nombre": x.nombre, "rama": x.rama, "nivel": x.nivel, "req": x.req,
        "combo": x.combo, "final": x.final_, "juego": x.juego, "meta": x.meta,
        "prueba": x.prueba.map(|p| json!({ "test": p.test, "meta": p.meta, "metaF": p.meta_f, "unidad": p.unidad })) })
}

/// Los datos fijos del árbol, para que la pantalla los dibuje.
pub fn datos() -> Value {
    let ramas: serde_json::Map<String, Value> =
        RAMAS.iter().map(|r| (r.id.to_string(), json!({ "nombre": r.nombre, "color": r.color }))).collect();
    json!({ "ramas": ramas, "niveles": NIVELES, "nodos": NODOS.iter().map(nodo_json).collect::<Vec<_>>() })
}

pub fn nodos_de_rama(r: &str) -> Value {
    let mut v: Vec<&Nodo> = NODOS.iter().filter(|x| x.rama == r).collect();
    v.sort_by_key(|x| x.nivel);
    json!(v.into_iter().map(nodo_json).collect::<Vec<_>>())
}

pub fn resumen(d: &HashSet<String>) -> Value {
    json!({ "total": NODOS.len(), "hechos": NODOS.iter().filter(|x| d.contains(x.id)).count() })
}

/// Requisitos que faltan para desbloquear un ejercicio; los de otra rama llevan la rama.
pub fn faltantes(id: &str, d: &HashSet<String>) -> Result<Vec<String>, String> {
    if estado(id, d)? != Estado::Bloqueado {
        return Ok(vec![]);
    }
    let x = nodo(id).ok_or_else(|| desconocido(id))?;
    Ok(x.req
        .iter()
        .filter(|r| !d.contains(**r))
        .filter_map(|r| nodo(r))
        .map(|q| {
            if q.rama == x.rama {
                q.nombre.to_string()
            } else {
                format!("{} ({})", q.nombre, rama(q.rama).map_or("", |r| r.minuscula))
            }
        })
        .collect())
}

/// Lee un respaldo de la pantalla de validación: el formato antiguo `[mediciones…]`
/// o el nuevo `{ mediciones, arbol }`. Del árbol quedan solo ids que existen, sin repetir.
pub fn separar_respaldo(datos: &Value) -> Value {
    match datos {
        Value::Array(_) => json!({ "mediciones": datos, "arbol": null }),
        Value::Object(o) => {
            let arbol = o.get("arbol").and_then(Value::as_array).map(|a| {
                let mut vistos = HashSet::new();
                a.iter()
                    .filter_map(Value::as_str)
                    .filter(|id| nodo(id).is_some() && vistos.insert(*id))
                    .map(|id| json!(id))
                    .collect::<Vec<_>>()
            });
            let med = o.get("mediciones").filter(|m| m.is_array()).cloned().unwrap_or(json!([]));
            json!({ "mediciones": med, "arbol": arbol })
        }
        _ => json!({ "mediciones": [], "arbol": null }),
    }
}

/// Junta lo dominado aquí con lo que llega, sin quitar nada; conserva el orden.
pub fn juntar(actual: &Value, entrante: &Value) -> Value {
    let mut vistos = HashSet::new();
    let todos = [actual, entrante].into_iter().filter_map(Value::as_array).flatten();
    json!(todos.filter(|x| vistos.insert(x.to_string())).cloned().collect::<Vec<_>>())
}

/// Atiende las llamadas `arbol.*` desde JS.
pub fn despachar(f: &str, a: &dyn Fn(usize) -> Value) -> Option<Result<Value, String>> {
    let id = || a(0).as_str().map(String::from).unwrap_or_default();
    Some(match f {
        "datos" => Ok(datos()),
        "estado" => estado(&id(), &conjunto(&a(1))).map(|e| json!(e.texto())),
        "alternar" => alternar(&id(), &conjunto(&a(1))).map(|d| en_orden(&d)),
        "nodosDeRama" => Ok(nodos_de_rama(a(0).as_str().unwrap_or(""))),
        "resumen" => Ok(resumen(&conjunto(&a(0)))),
        "faltantes" => faltantes(&id(), &conjunto(&a(1))).map(|v| json!(v)),
        "separarRespaldo" => Ok(separar_respaldo(&a(0))),
        "juntar" => Ok(juntar(&a(0), &a(1))),
        _ => return None,
    })
}

#[cfg(test)]
mod pruebas {
    use super::*;

    fn d(ids: &[&str]) -> HashSet<String> {
        ids.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn requisitos_existen_y_no_hay_repetidos() {
        let ids: HashSet<_> = NODOS.iter().map(|x| x.id).collect();
        assert_eq!(ids.len(), NODOS.len());
        for x in &NODOS {
            for r in x.req {
                assert!(ids.contains(r), "{} pide {r}", x.id);
            }
        }
    }

    #[test]
    fn combo_y_cascada() {
        assert_eq!(estado("muscle-up", &d(&["dom-explosiva"])).unwrap(), Estado::Bloqueado);
        assert_eq!(faltantes("muscle-up", &d(&["dom-explosiva"])).unwrap(), vec!["Fondos en paralelas (empuje)"]);
        let r = alternar("colgarse", &d(&["colgarse", "dom-australiana", "plancha"])).unwrap();
        assert_eq!(r, d(&["plancha"]));
        assert!(estado("nada", &d(&[])).is_err());
    }
}
