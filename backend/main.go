// fitgram-api: cuentas y avance sincronizado de FitGram.
//
//	FITGRAM_DIR=./datos FITGRAM_ORIGEN=https://dief-ysis.github.io go run .
package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"
)

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func main() {
	dir := env("FITGRAM_DIR", "./datos")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		log.Fatal(err)
	}
	db, err := abrirDB(filepath.Join(dir, "fitgram.db"))
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()

	s := NuevoServidor(db, env("FITGRAM_ORIGEN", "https://dief-ysis.github.io"))
	srv := &http.Server{
		Addr:              env("FITGRAM_DIRECCION", "127.0.0.1:8080"),
		Handler:           s.Rutas(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      15 * time.Second,
	}

	// Borra sesiones vencidas una vez al día.
	go func() {
		for range time.Tick(24 * time.Hour) {
			db.Exec(`DELETE FROM sesiones WHERE expira < ?`, time.Now().Unix())
		}
	}()

	go func() {
		log.Printf("fitgram-api escuchando en %s", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatal(err)
		}
	}()
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	<-sig
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	srv.Shutdown(ctx)
}
