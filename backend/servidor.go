package main

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/bcrypt"
)

const (
	duracionSesion = 90 * 24 * time.Hour
	maxAvance      = 512 << 10 // 512 KB: el avance de una persona pesa unos pocos KB
	// El servidor está abierto a internet por Funnel: sin límite se puede probar claves sin parar o llenar el disco
	// de cuentas. Detrás de Funnel todas las peticiones llegan desde la misma dirección, así que se cuenta por apodo.
	ventanaIntentos = 15 * time.Minute
	maxFallos       = 10 // claves equivocadas por apodo en la ventana
	maxRegistros    = 30 // cuentas nuevas por hora, en total
)

var apodoValido = regexp.MustCompile(`^[a-zA-Z0-9_.-]{3,24}$`)

type Servidor struct {
	db      *sql.DB
	origen  string // origen permitido por CORS, ej. https://dief-ysis.github.io
	ahora   func() time.Time
	costoBC int

	mu        sync.Mutex
	fallos    map[string][]time.Time // apodo en minúsculas → claves equivocadas recientes
	registros []time.Time
}

func NuevoServidor(db *sql.DB, origen string) *Servidor {
	return &Servidor{db: db, origen: origen, ahora: time.Now, costoBC: bcrypt.DefaultCost, fallos: map[string][]time.Time{}}
}

func (s *Servidor) Rutas() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /api/salud", func(w http.ResponseWriter, r *http.Request) {
		responder(w, http.StatusOK, map[string]string{"estado": "ok"})
	})
	m.HandleFunc("POST /api/registro", s.registro)
	m.HandleFunc("POST /api/sesion", s.iniciarSesion)
	m.HandleFunc("DELETE /api/sesion", s.conSesion(s.cerrarSesion))
	m.HandleFunc("GET /api/avance", s.conSesion(s.leerAvance))
	m.HandleFunc("PUT /api/avance", s.conSesion(s.guardarAvance))
	m.HandleFunc("DELETE /api/cuenta", s.conSesion(s.borrarCuenta))
	return s.cors(m)
}

// ---------------------------------------------------------------- cuentas

type credenciales struct {
	Apodo string `json:"apodo"`
	Clave string `json:"clave"`
}

func (s *Servidor) registro(w http.ResponseWriter, r *http.Request) {
	var c credenciales
	if !leerJSON(w, r, &c) {
		return
	}
	if !apodoValido.MatchString(c.Apodo) {
		fallar(w, http.StatusBadRequest, "El apodo debe tener de 3 a 24 letras, números, punto, guion o guion bajo.")
		return
	}
	if len(c.Clave) < 8 || len(c.Clave) > 72 { // bcrypt ignora lo que pasa de 72 bytes
		fallar(w, http.StatusBadRequest, "La clave debe tener entre 8 y 72 caracteres.")
		return
	}
	if !s.cupoRegistro() {
		fallar(w, http.StatusTooManyRequests, "Se crearon muchas cuentas en poco rato. Intenta en una hora.")
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(c.Clave), s.costoBC)
	if err != nil {
		fallar(w, http.StatusInternalServerError, "No se pudo crear la cuenta.")
		return
	}
	res, err := s.db.Exec(`INSERT INTO usuarios (apodo, clave_hash, creado) VALUES (?, ?, ?)`, c.Apodo, hash, s.ahora().Unix())
	if err != nil {
		if strings.Contains(err.Error(), "UNIQUE") {
			fallar(w, http.StatusConflict, "Ese apodo ya está en uso.")
			return
		}
		fallar(w, http.StatusInternalServerError, "No se pudo crear la cuenta.")
		return
	}
	id, _ := res.LastInsertId()
	s.entregarSesion(w, http.StatusCreated, id)
}

func (s *Servidor) iniciarSesion(w http.ResponseWriter, r *http.Request) {
	var c credenciales
	if !leerJSON(w, r, &c) {
		return
	}
	if s.bloqueado(c.Apodo) {
		fallar(w, http.StatusTooManyRequests, "Demasiados intentos con este apodo. Espera 15 minutos.")
		return
	}
	var id int64
	var hash []byte
	err := s.db.QueryRow(`SELECT id, clave_hash FROM usuarios WHERE apodo = ?`, c.Apodo).Scan(&id, &hash)
	if errors.Is(err, sql.ErrNoRows) {
		// Comparar igual contra un hash cualquiera, para no revelar por el tiempo de respuesta qué apodos existen.
		bcrypt.CompareHashAndPassword(hashFalso, []byte(c.Clave))
		s.anotarFallo(c.Apodo)
		fallar(w, http.StatusUnauthorized, "Apodo o clave incorrectos.")
		return
	}
	if err != nil {
		fallar(w, http.StatusInternalServerError, "Error del servidor.")
		return
	}
	if bcrypt.CompareHashAndPassword(hash, []byte(c.Clave)) != nil {
		s.anotarFallo(c.Apodo)
		fallar(w, http.StatusUnauthorized, "Apodo o clave incorrectos.")
		return
	}
	s.mu.Lock()
	delete(s.fallos, strings.ToLower(c.Apodo))
	s.mu.Unlock()
	s.entregarSesion(w, http.StatusOK, id)
}

// recientes deja solo los momentos dentro de la ventana.
func (s *Servidor) recientes(ts []time.Time, ventana time.Duration) []time.Time {
	desde := s.ahora().Add(-ventana)
	out := ts[:0]
	for _, t := range ts {
		if t.After(desde) {
			out = append(out, t)
		}
	}
	return out
}

func (s *Servidor) bloqueado(apodo string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := strings.ToLower(apodo)
	s.fallos[k] = s.recientes(s.fallos[k], ventanaIntentos)
	if len(s.fallos[k]) == 0 {
		delete(s.fallos, k)
	}
	return len(s.fallos[k]) >= maxFallos
}

func (s *Servidor) anotarFallo(apodo string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.fallos) > 10000 {
		// shortcut: con un ataque de miles de apodos distintos se olvidan todos los fallos; si pasa, guardar en SQLite.
		s.fallos = map[string][]time.Time{}
	}
	k := strings.ToLower(apodo)
	s.fallos[k] = append(s.fallos[k], s.ahora())
}

func (s *Servidor) cupoRegistro() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.registros = s.recientes(s.registros, time.Hour)
	if len(s.registros) >= maxRegistros {
		return false
	}
	s.registros = append(s.registros, s.ahora())
	return true
}

// borrarCuenta borra a la persona y, por ON DELETE CASCADE, sus sesiones y su avance (Ley 21.719).
func (s *Servidor) borrarCuenta(w http.ResponseWriter, r *http.Request, u ctxUsuario) {
	if _, err := s.db.Exec(`DELETE FROM usuarios WHERE id = ?`, u); err != nil {
		fallar(w, http.StatusInternalServerError, "No se pudo borrar la cuenta.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

var hashFalso, _ = bcrypt.GenerateFromPassword([]byte("clave-que-nadie-usa"), bcrypt.DefaultCost)

func (s *Servidor) entregarSesion(w http.ResponseWriter, codigo int, usuario int64) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		fallar(w, http.StatusInternalServerError, "Error del servidor.")
		return
	}
	token := base64.RawURLEncoding.EncodeToString(b)
	h := sha256.Sum256([]byte(token)) // en la base queda solo el hash: si se filtra, no sirve para entrar
	expira := s.ahora().Add(duracionSesion)
	if _, err := s.db.Exec(`INSERT INTO sesiones (token_hash, usuario_id, expira) VALUES (?, ?, ?)`, h[:], usuario, expira.Unix()); err != nil {
		fallar(w, http.StatusInternalServerError, "Error del servidor.")
		return
	}
	responder(w, codigo, map[string]any{"token": token, "expira": expira.UTC().Format(time.RFC3339)})
}

type ctxUsuario = int64

func (s *Servidor) conSesion(h func(http.ResponseWriter, *http.Request, ctxUsuario)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || token == "" {
			fallar(w, http.StatusUnauthorized, "Falta iniciar sesión.")
			return
		}
		hsum := sha256.Sum256([]byte(token))
		var id, expira int64
		err := s.db.QueryRow(`SELECT usuario_id, expira FROM sesiones WHERE token_hash = ?`, hsum[:]).Scan(&id, &expira)
		if err != nil || expira < s.ahora().Unix() {
			fallar(w, http.StatusUnauthorized, "La sesión expiró. Vuelve a iniciar sesión.")
			return
		}
		h(w, r, id)
	}
}

func (s *Servidor) cerrarSesion(w http.ResponseWriter, r *http.Request, _ ctxUsuario) {
	token, _ := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	hsum := sha256.Sum256([]byte(token))
	s.db.Exec(`DELETE FROM sesiones WHERE token_hash = ?`, hsum[:])
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------- avance

// El avance usa una versión para no pisar cambios: el teléfono manda la versión
// que leyó; si otro dispositivo guardó entremedio, responde 409 con lo último y
// la app decide cómo combinar.
type avance struct {
	Version int64           `json:"version"`
	Datos   json.RawMessage `json:"datos"`
}

func (s *Servidor) leerAvance(w http.ResponseWriter, r *http.Request, u ctxUsuario) {
	a, err := s.avanceDe(u)
	if errors.Is(err, errNoEncontrado) {
		responder(w, http.StatusOK, avance{Version: 0, Datos: json.RawMessage("null")})
		return
	}
	if err != nil {
		fallar(w, http.StatusInternalServerError, "Error del servidor.")
		return
	}
	responder(w, http.StatusOK, a)
}

func (s *Servidor) guardarAvance(w http.ResponseWriter, r *http.Request, u ctxUsuario) {
	r.Body = http.MaxBytesReader(w, r.Body, maxAvance)
	var a avance
	if !leerJSON(w, r, &a) {
		return
	}
	if len(a.Datos) == 0 || !json.Valid(a.Datos) || a.Datos[0] != '{' {
		fallar(w, http.StatusBadRequest, "«datos» debe ser un objeto JSON.")
		return
	}
	nueva, err := s.escribirAvance(u, a.Version, a.Datos)
	if errors.Is(err, errVersionAtrasada) {
		actual, err := s.avanceDe(u)
		if err != nil {
			fallar(w, http.StatusInternalServerError, "Error del servidor.")
			return
		}
		responder(w, http.StatusConflict, map[string]any{"error": "Otro dispositivo guardó antes. Combina y vuelve a intentar.", "actual": actual})
		return
	}
	if err != nil {
		fallar(w, http.StatusInternalServerError, "Error del servidor.")
		return
	}
	responder(w, http.StatusOK, map[string]int64{"version": nueva})
}

func (s *Servidor) avanceDe(u int64) (avance, error) {
	var a avance
	var datos string
	err := s.db.QueryRow(`SELECT version, datos FROM avances WHERE usuario_id = ?`, u).Scan(&a.Version, &datos)
	if errors.Is(err, sql.ErrNoRows) {
		return a, errNoEncontrado
	}
	a.Datos = json.RawMessage(datos)
	return a, err
}

// escribirAvance guarda solo si `base` es la versión vigente (0 = todavía no hay nada).
func (s *Servidor) escribirAvance(u, base int64, datos []byte) (int64, error) {
	ahora := s.ahora().Unix()
	var res sql.Result
	var err error
	if base == 0 {
		res, err = s.db.Exec(`INSERT INTO avances (usuario_id, version, datos, actualizado) VALUES (?, 1, ?, ?) ON CONFLICT DO NOTHING`, u, string(datos), ahora)
	} else {
		res, err = s.db.Exec(`UPDATE avances SET version = version + 1, datos = ?, actualizado = ? WHERE usuario_id = ? AND version = ?`, string(datos), ahora, u, base)
	}
	if err != nil {
		return 0, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return 0, errVersionAtrasada
	}
	return base + 1, nil
}

// ---------------------------------------------------------------- utilidades

func (s *Servidor) cors(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if o := r.Header.Get("Origin"); o != "" && o == s.origen {
			w.Header().Set("Access-Control-Allow-Origin", o)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE")
			w.Header().Set("Access-Control-Max-Age", strconv.Itoa(3600))
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		h.ServeHTTP(w, r)
	})
}

func leerJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	if r.Body == nil {
		fallar(w, http.StatusBadRequest, "Falta el cuerpo de la petición.")
		return false
	}
	if r.ContentLength > maxAvance {
		fallar(w, http.StatusRequestEntityTooLarge, "La petición es demasiado grande.")
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxAvance))
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			fallar(w, http.StatusRequestEntityTooLarge, "La petición es demasiado grande.")
		} else {
			fallar(w, http.StatusBadRequest, "JSON inválido.")
		}
		return false
	}
	return true
}

func responder(w http.ResponseWriter, codigo int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(codigo)
	json.NewEncoder(w).Encode(v)
}

func fallar(w http.ResponseWriter, codigo int, msg string) {
	responder(w, codigo, map[string]string{"error": msg})
}
