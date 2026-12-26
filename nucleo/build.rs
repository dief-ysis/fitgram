//! Mete baremos.json en el WebAssembly sin espacios: los mismos datos, menos bytes.
fn main() {
    println!("cargo:rerun-if-changed=src/baremos.json");
    let texto = std::fs::read_to_string("src/baremos.json").expect("leer baremos.json");
    let v: serde_json::Value = serde_json::from_str(&texto).expect("baremos.json válido");
    let salida = std::path::Path::new(&std::env::var("OUT_DIR").unwrap()).join("baremos.min.json");
    std::fs::write(salida, v.to_string()).expect("escribir baremos.min.json");
}
