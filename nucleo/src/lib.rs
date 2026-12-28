#![recursion_limit = "512"]
//! Núcleo de FitGram: la lógica pura (sin cámara, pantalla ni almacenamiento).
//!
//! Arquitectura:
//! - Cada área vive en su módulo (`racha`, …) con funciones Rust normales y sus pruebas.
//! - `abi` es la única puerta hacia JavaScript: recibe un nombre de función y sus
//!   argumentos en JSON, y devuelve JSON. Así el lado JS es un solo adaptador
//!   (`src/dominio/nucleo.mjs`) y agregar una función es una línea en `despachar`.

pub mod abi;
pub mod arbol;
pub mod baremos;
pub mod calidad;
pub mod ejercicios;
pub mod estabilizar;
pub mod historial;
pub mod js;
pub mod nube;
pub mod objetos;
pub mod orientacion;
pub mod racha;
pub mod recorrido;
