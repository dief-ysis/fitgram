//! Puente con JavaScript por memoria lineal y JSON.
//!
//! Protocolo: JS pide memoria con `reservar`, escribe ahí el nombre y los argumentos
//! (un arreglo JSON), llama a `llamar` y recibe `(puntero << 32) | largo` de la
//! respuesta: `{"ok": valor}` o `{"error": "texto"}`. Después libera todo con `liberar`.

use serde_json::{json, Value};

use crate::{arbol, baremos, calidad, ejercicios, historial, nube, objetos, orientacion, racha, recorrido};

/// Ejecuta una función del núcleo por su nombre. Pública para probarla sin WASM.
pub fn despachar(nombre: &str, args: &[Value]) -> Result<Value, String> {
    let a = |i: usize| args.get(i).unwrap_or(&Value::Null);
    match nombre {
        "racha.diaNumero" => Ok(json!(racha::dia_numero_valor(a(0)))),
        "racha.racha" => Ok(json!(racha::racha(&racha::lista(a(0)), a(1)))),
        "racha.estadoDelDia" => Ok(racha::estado_del_dia(&racha::lista(a(0)), a(1))),
        "racha.avisoEvaluacion" => Ok(racha::aviso_evaluacion(a(0))),
        _ => {
            let leer = |i: usize| a(i).clone();
            let r = match nombre.split_once('.') {
                Some(("arbol", f)) => arbol::despachar(f, &leer),
                Some(("historial", f)) => historial::despachar(f, &leer),
                Some(("baremos", f)) => baremos::despachar(f, &leer),
                Some(("nube", f)) => nube::despachar(f, &leer),
                Some(("calidad", f)) => calidad::despachar(f, &leer),
                Some(("ejercicios", f)) => ejercicios::despachar(f, &leer),
                Some(("orientacion", f)) => orientacion::despachar(f, &leer),
                Some(("recorrido", f)) => recorrido::despachar(f, &leer),
                Some(("obj", f)) => objetos::despachar(f, args),
                _ => None,
            };
            r.unwrap_or_else(|| Err(format!("función desconocida: {nombre}")))
        }
    }
}

/// Atiende una llamada completa en texto: lo que usa `llamar`.
pub fn atender(nombre: &str, args_json: &str) -> String {
    let r = serde_json::from_str::<Value>(args_json)
        .map_err(|e| format!("argumentos inválidos: {e}"))
        .and_then(|v| match v {
            Value::Array(a) => despachar(nombre, &a),
            _ => Err("los argumentos deben ser un arreglo".into()),
        });
    match r {
        Ok(v) => json!({ "ok": v }).to_string(),
        Err(e) => json!({ "error": e }).to_string(),
    }
}

#[no_mangle]
pub extern "C" fn reservar(largo: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(largo.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `p` y `largo` deben venir de `reservar` o de `llamar`.
#[no_mangle]
pub unsafe extern "C" fn liberar(p: *mut u8, largo: usize) {
    drop(Vec::from_raw_parts(p, 0, largo.max(1)));
}

/// # Safety
/// Los punteros deben apuntar a texto UTF-8 escrito por JS en memoria de `reservar`.
#[no_mangle]
pub unsafe extern "C" fn llamar(np: *const u8, nl: usize, ap: *const u8, al: usize) -> u64 {
    let nombre = std::str::from_utf8(std::slice::from_raw_parts(np, nl)).unwrap_or("");
    let args = std::str::from_utf8(std::slice::from_raw_parts(ap, al)).unwrap_or("");
    let mut salida = atender(nombre, args).into_bytes();
    salida.shrink_to_fit();
    let (p, l) = (salida.as_mut_ptr(), salida.len());
    std::mem::forget(salida);
    ((p as u64) << 32) | l as u64
}

/// Un cuadro en binario para el objeto `id`: el búfer (f64) se lee y se responde en el mismo lugar.
/// Devuelve 0 si salió bien, 1 si falló (el mensaje queda para `ultimo_error`).
///
/// # Safety
/// `p` debe apuntar a `n` f64 reservados con `reservar`.
#[no_mangle]
pub unsafe extern "C" fn cuadro(id: usize, p: *mut f64, n: usize) -> u32 {
    let buf = std::slice::from_raw_parts_mut(p, n);
    match objetos::con(id, |o| o.cuadro(buf)) {
        Ok(()) => 0,
        Err(e) => {
            ULTIMO_ERROR.with_borrow_mut(|u| *u = e);
            1
        }
    }
}

thread_local! {
    static ULTIMO_ERROR: std::cell::RefCell<String> = const { std::cell::RefCell::new(String::new()) };
}

/// El mensaje del último `cuadro` que falló, como respuesta JSON de `llamar`.
#[no_mangle]
pub extern "C" fn ultimo_error() -> u64 {
    let mut s = ULTIMO_ERROR.with_borrow(|u| json!({ "error": u }).to_string()).into_bytes();
    s.shrink_to_fit();
    let (p, l) = (s.as_mut_ptr(), s.len());
    std::mem::forget(s);
    ((p as u64) << 32) | l as u64
}

#[cfg(test)]
mod pruebas {
    use super::*;

    #[test]
    fn responde_ok_y_error() {
        assert_eq!(atender("racha.racha", r#"[["2026-12-08"],"2026-12-08"]"#), r#"{"ok":1}"#);
        assert!(atender("nada", "[]").contains("desconocida"));
        assert!(atender("racha.racha", "{").contains("inválidos"));
    }
}
