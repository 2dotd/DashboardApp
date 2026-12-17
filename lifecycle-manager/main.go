package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"vcs-lifecycle-demo/internal/lifecycle"
	"vcs-lifecycle-demo/internal/server"
	"vcs-lifecycle-demo/internal/vcs"
)

func envOr(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func envIntOr(key string, fallback int) int {
	if v := os.Getenv(key); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			return n
		}
	}
	return fallback
}

func main() {
	addr := flag.String("addr", envOr("LIFECYCLE_ADDR", ":4000"), "HTTP listen address")
	dataDir := flag.String("data", envOr("LIFECYCLE_DATA_DIR", ".lifecycle-data"), "Directory for SQLite metadata, External CAS blobs, runtimes, and app data")
	examplesDir := flag.String("examples", envOr("LIFECYCLE_EXAMPLES_DIR", "examples"), "Directory containing sample code folders")
	hotArtifacts := flag.Int("hot-artifacts", envIntOr("LIFECYCLE_HOT_ARTIFACTS", 5), "Number of newest compiled artifacts to keep HOT per app")
	flag.Parse()

	absData, err := filepath.Abs(*dataDir)
	if err != nil {
		log.Fatalf("resolve data dir: %v", err)
	}
	dbPath := filepath.Join(absData, "lifecycle_vcs.db")
	blobsDir := filepath.Join(absData, "blobs")

	store, err := vcs.OpenStore(dbPath, blobsDir, *hotArtifacts)
	if err != nil {
		log.Fatalf("open sqlite store: %v", err)
	}
	defer store.Close()

	sup, err := lifecycle.NewSupervisor(store, absData)
	if err != nil {
		log.Fatalf("init supervisor: %v", err)
	}
	defer sup.Shutdown()

	sup.RestoreRunningApps(context.Background())

	absExamples, _ := filepath.Abs(*examplesDir)
	srvHandler := server.NewServer(store, sup, absExamples)

	httpSrv := &http.Server{
		Addr:    *addr,
		Handler: srvHandler,
	}

	go func() {
		sigCh := make(chan os.Signal, 1)
		signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
		<-sigCh
		fmt.Println("\n[lifecycle] shutting down server and child processes...")
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = httpSrv.Shutdown(ctx)
		sup.Shutdown()
	}()

	displayURL := *addr
	if len(displayURL) > 0 && displayURL[0] == ':' {
		displayURL = "http://localhost" + displayURL
	}
	fmt.Printf("====================================================================\n")
	fmt.Printf(" DashboardApp Core Lifecycle & Version Control Manager\n")
	fmt.Printf(" Service URL   : %s\n", displayURL)
	fmt.Printf(" SQLite Index  : %s\n", dbPath)
	fmt.Printf(" External CAS  : %s (FastCDC + Zstd)\n", blobsDir)
	fmt.Printf(" Hot Retention : keep latest %d compiled artifact(s) + pinned\n", *hotArtifacts)
	fmt.Printf("====================================================================\n")

	if err := httpSrv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatalf("listen: %v", err)
	}
}
