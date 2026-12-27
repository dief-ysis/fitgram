package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"
)

func nuevo(t *testing.T) (*Servidor, http.Handler) {
	t.Helper()
	db, err := abrirDB(filepath.Join(t.TempDir(), "t.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	s := NuevoServidor(db, "https://dief-ysis.github.io")
	s.costoBC = bcrypt.MinCost // pruebas rápidas
	return s, s.Rutas()
}

func pedir(t *testing.T, h http.Handler, metodo, ruta, token string, cuerpo any) (int, map[string]any) {
	t.Helper()
	var b bytes.Buffer
	if cuerpo != nil {
		json.NewEncoder(&b).Encode(cuerpo)
	}
	r := httptest.NewRequest(metodo, ruta, &b)
	if token != "" {
		r.Header.Set("Authorization", "Bearer "+token)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}

func registrar(t *testing.T, h http.Handler, apodo string) string {
	t.Helper()
	c, out := pedir(t, h, "POST", "/api/registro", "", credenciales{apodo, "clave-segura-1"})
	if c != http.StatusCreated {
		t.Fatalf("registro: %d %v", c, out)
	}
	return out["token"].(string)
}

func TestSalud(t *testing.T) {
	_, h := nuevo(t)
	if c, _ := pedir(t, h, "GET", "/api/salud", "", nil); c != 200 {
		t.Fatal(c)
	}
}

func TestRegistroYSesion(t *testing.T) {
	_, h := nuevo(t)
	registrar(t, h, "vector")

	if c, _ := pedir(t, h, "POST", "/api/registro", "", credenciales{"VECTOR", "otra-clave-99"}); c != http.StatusConflict {
		t.Errorf("apodo repetido (sin importar mayúsculas): %d", c)
	}
	if c, _ := pedir(t, h, "POST", "/api/registro", "", credenciales{"ab", "clave-segura-1"}); c != 400 {
		t.Errorf("apodo corto: %d", c)
	}
	if c, _ := pedir(t, h, "POST", "/api/registro", "", credenciales{"otro", "corta"}); c != 400 {
		t.Errorf("clave corta: %d", c)
	}
	if c, _ := pedir(t, h, "POST", "/api/sesion", "", credenciales{"vector", "mala-clave-00"}); c != 401 {
		t.Errorf("clave mala: %d", c)
	}
	if c, _ := pedir(t, h, "POST", "/api/sesion", "", credenciales{"nadie", "clave-segura-1"}); c != 401 {
		t.Errorf("apodo inexistente: %d", c)
	}
	c, out := pedir(t, h, "POST", "/api/sesion", "", credenciales{"vector", "clave-segura-1"})
	if c != 200 || out["token"] == "" {
		t.Fatalf("sesión: %d %v", c, out)
	}
}

func TestAvanceConVersiones(t *testing.T) {
	_, h := nuevo(t)
	tok := registrar(t, h, "jose")

	if c, _ := pedir(t, h, "GET", "/api/avance", "", nil); c != 401 {
		t.Errorf("sin token: %d", c)
	}
	c, out := pedir(t, h, "GET", "/api/avance", tok, nil)
	if c != 200 || out["version"].(float64) != 0 {
		t.Fatalf("avance vacío: %d %v", c, out)
	}

	datos := json.RawMessage(`{"arbol":["plancha"]}`)
	c, out = pedir(t, h, "PUT", "/api/avance", tok, avance{0, datos})
	if c != 200 || out["version"].(float64) != 1 {
		t.Fatalf("primer guardado: %d %v", c, out)
	}
	// Otro teléfono que todavía cree que es la versión 0 no pisa lo guardado.
	c, out = pedir(t, h, "PUT", "/api/avance", tok, avance{0, json.RawMessage(`{"arbol":[]}`)})
	if c != http.StatusConflict {
		t.Fatalf("conflicto esperado: %d %v", c, out)
	}
	if !strings.Contains(toJSON(out["actual"]), "plancha") {
		t.Errorf("el 409 debe traer lo último guardado: %v", out)
	}
	c, out = pedir(t, h, "PUT", "/api/avance", tok, avance{1, json.RawMessage(`{"arbol":["plancha","hollow"]}`)})
	if c != 200 || out["version"].(float64) != 2 {
		t.Fatalf("segundo guardado: %d %v", c, out)
	}
	if c, _ := pedir(t, h, "PUT", "/api/avance", tok, avance{2, json.RawMessage(`[1,2]`)}); c != 400 {
		t.Errorf("datos que no son objeto: %d", c)
	}

	// Cada persona ve solo lo suyo.
	otro := registrar(t, h, "elias")
	_, out = pedir(t, h, "GET", "/api/avance", otro, nil)
	if out["version"].(float64) != 0 {
		t.Errorf("fuga entre usuarios: %v", out)
	}
}

func TestSesionVenceYSeCierra(t *testing.T) {
	s, h := nuevo(t)
	tok := registrar(t, h, "david")
	if c, _ := pedir(t, h, "DELETE", "/api/sesion", tok, nil); c != http.StatusNoContent {
		t.Fatal(c)
	}
	if c, _ := pedir(t, h, "GET", "/api/avance", tok, nil); c != 401 {
		t.Errorf("token cerrado sigue sirviendo: %d", c)
	}
	tok = registrar(t, h, "david2")
	s.ahora = func() time.Time { return time.Now().Add(duracionSesion + time.Hour) }
	if c, _ := pedir(t, h, "GET", "/api/avance", tok, nil); c != 401 {
		t.Errorf("token vencido sigue sirviendo: %d", c)
	}
}

func TestCORSSoloOrigenPermitido(t *testing.T) {
	_, h := nuevo(t)
	for _, o := range []string{"https://dief-ysis.github.io", "https://malo.example"} {
		r := httptest.NewRequest("OPTIONS", "/api/avance", nil)
		r.Header.Set("Origin", o)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		got := w.Header().Get("Access-Control-Allow-Origin")
		if (o == "https://malo.example") != (got == "") {
			t.Errorf("origen %s → %q", o, got)
		}
	}
}

func toJSON(v any) string { b, _ := json.Marshal(v); return string(b) }

func TestBorrarCuentaBorraTodo(t *testing.T) {
	s, h := nuevo(t)
	tok := registrar(t, h, "borrame")
	pedir(t, h, "PUT", "/api/avance", tok, map[string]any{"version": 0, "datos": map[string]any{"x": 1}})
	if c, _ := pedir(t, h, "DELETE", "/api/cuenta", tok, nil); c != http.StatusNoContent {
		t.Fatal(c)
	}
	var n int
	s.db.QueryRow(`SELECT (SELECT COUNT(*) FROM usuarios) + (SELECT COUNT(*) FROM sesiones) + (SELECT COUNT(*) FROM avances)`).Scan(&n)
	if n != 0 {
		t.Fatalf("quedaron %d filas", n)
	}
	if c, _ := pedir(t, h, "GET", "/api/avance", tok, nil); c != http.StatusUnauthorized {
		t.Fatal("el token sigue sirviendo", c)
	}
	// El apodo queda libre otra vez.
	registrar(t, h, "borrame")
}

func TestLimiteDeIntentos(t *testing.T) {
	s, h := nuevo(t)
	registrar(t, h, "ana")
	for i := 0; i < maxFallos; i++ {
		if c, _ := pedir(t, h, "POST", "/api/sesion", "", credenciales{"ana", "equivocada"}); c != http.StatusUnauthorized {
			t.Fatal(i, c)
		}
	}
	// Bloqueado aunque ahora traiga la clave buena, y sin importar mayúsculas.
	if c, _ := pedir(t, h, "POST", "/api/sesion", "", credenciales{"ANA", "clave-segura-1"}); c != http.StatusTooManyRequests {
		t.Fatal(c)
	}
	// Pasada la ventana, vuelve a poder entrar.
	t0 := time.Now()
	s.ahora = func() time.Time { return t0.Add(ventanaIntentos + time.Minute) }
	if c, _ := pedir(t, h, "POST", "/api/sesion", "", credenciales{"ana", "clave-segura-1"}); c != http.StatusOK {
		t.Fatal(c)
	}
}

func TestLimiteDeRegistros(t *testing.T) {
	_, h := nuevo(t)
	for i := 1; i < maxRegistros; i++ { // 29 aquí y «ultimo» completan el cupo de la hora
		registrar(t, h, "usuario"+strconv.Itoa(i))
	}
	registrar(t, h, "ultimo")
	if c, _ := pedir(t, h, "POST", "/api/registro", "", credenciales{"sobra", "clave-segura-1"}); c != http.StatusTooManyRequests {
		t.Fatal(c)
	}
}
