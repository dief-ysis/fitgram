package main

import (
	"database/sql"
	"errors"
	"fmt"

	_ "modernc.org/sqlite" // SQLite en Go puro: compila sin cgo, también para el R430
)

// Esquema mínimo. Por la Ley 21.719 guardamos lo justo: un apodo y la clave
// cifrada, sin correo ni nombre real. El avance es un documento JSON opaco que
// arma la app (perfil, resultados, historial, árbol).
const esquema = `
CREATE TABLE IF NOT EXISTS usuarios (
	id         INTEGER PRIMARY KEY,
	apodo      TEXT NOT NULL UNIQUE COLLATE NOCASE,
	clave_hash BLOB NOT NULL,
	creado     INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sesiones (
	token_hash BLOB PRIMARY KEY,
	usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
	expira     INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS avances (
	usuario_id  INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
	version     INTEGER NOT NULL,
	datos       TEXT NOT NULL,
	actualizado INTEGER NOT NULL
);`

var (
	errNoEncontrado    = errors.New("no encontrado")
	errVersionAtrasada = errors.New("versión atrasada")
)

func abrirDB(ruta string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", ruta+"?_pragma=foreign_keys(1)&_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // SQLite escribe de a uno; evita "database is locked"
	if _, err := db.Exec(esquema); err != nil {
		db.Close()
		return nil, fmt.Errorf("creando esquema: %w", err)
	}
	return db, nil
}
