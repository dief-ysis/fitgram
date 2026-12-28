//! Prepara lo que el núcleo mete adentro al compilar:
//! - baremos.json sin espacios (los mismos datos, menos bytes);
//! - la huella del código de conteo: src/ejercicios/*.rs sin comentarios ni espacios repetidos, con FNV-1a
//!   de 32 bits en base 36 (lo mismo que `huellaDe` en ejercicios.mjs). Cambiar una condición cambia la
//!   huella; un comentario o la indentación, no.
fn main() {
    println!("cargo:rerun-if-changed=src/baremos.json");
    println!("cargo:rerun-if-changed=src/ejercicios");
    let salida = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let texto = std::fs::read_to_string("src/baremos.json").expect("leer baremos.json");
    let v: serde_json::Value = serde_json::from_str(&texto).expect("baremos.json válido");
    std::fs::write(salida.join("baremos.min.json"), v.to_string()).expect("escribir baremos.min.json");

    // Todos los archivos de src/ejercicios/, en orden alfabético (mod.rs incluido).
    let mut archivos: Vec<_> = std::fs::read_dir("src/ejercicios").expect("leer src/ejercicios")
        .map(|e| e.expect("entrada").path()).filter(|p| p.extension().map_or(false, |x| x == "rs")).collect();
    archivos.sort();
    let fuente: String = archivos.iter().map(|p| {
        let t = std::fs::read_to_string(p).expect("leer un archivo de ejercicios");
        t.split("#[cfg(test)]").next().unwrap_or("").to_string()
    }).collect::<Vec<_>>().join("\n");
    std::fs::write(salida.join("codigo_conteo.txt"), huella(&normalizar(&fuente))).expect("escribir la huella");
}

/// Sin comentarios y con los espacios colapsados; lo que va entre comillas dobles queda tal cual.
fn normalizar(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    let (mut out, mut i) = (String::new(), 0);
    while i < c.len() {
        let (a, b) = (c[i], c.get(i + 1).copied());
        if a == '/' && b == Some('/') {
            while i < c.len() && c[i] != '\n' { i += 1; }
            continue;
        }
        if a == '/' && b == Some('*') {
            i += 2;
            while i + 1 < c.len() && !(c[i] == '*' && c[i + 1] == '/') { i += 1; }
            i += 2;
            continue;
        }
        if a == '"' {
            out.push(a);
            i += 1;
            while i < c.len() {
                if c[i] == '\\' {
                    out.push(c[i]);
                    if let Some(&d) = c.get(i + 1) { out.push(d); }
                    i += 2;
                    continue;
                }
                out.push(c[i]);
                i += 1;
                if c[i - 1] == '"' { break; }
            }
            continue;
        }
        if a.is_whitespace() {
            if !out.is_empty() && !out.ends_with(' ') { out.push(' '); }
            i += 1;
            continue;
        }
        out.push(a);
        i += 1;
    }
    out.trim().to_string()
}

fn huella(s: &str) -> String {
    let mut h: u32 = 0x811c9dc5;
    for u in s.encode_utf16() {
        h ^= u as u32;
        h = h.wrapping_mul(0x01000193);
    }
    let digitos = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut t = Vec::new();
    loop {
        t.push(digitos[(h % 36) as usize]);
        h /= 36;
        if h == 0 { break; }
    }
    while t.len() < 7 { t.push(b'0'); }
    t.reverse();
    String::from_utf8(t).unwrap()
}
