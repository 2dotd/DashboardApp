package server

import (
	"archive/zip"
	"bytes"
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"vcs-lifecycle-demo/internal/lifecycle"
	"vcs-lifecycle-demo/internal/vcs"
)

//go:embed web/*
var webFS embed.FS

type ExamplePreset struct {
	ID          string `json:"id"`
	AppName     string `json:"appName"`
	AppLabel    string `json:"appLabel"`
	Title       string `json:"title"`
	Note        string `json:"note"`
	DirPath     string `json:"dirPath"`
}

type Server struct {
	store       *vcs.Store
	sup         *lifecycle.Supervisor
	examplesDir string
	mux         *http.ServeMux
}

func NewServer(store *vcs.Store, sup *lifecycle.Supervisor, examplesDir string) *Server {
	s := &Server{
		store:       store,
		sup:         sup,
		examplesDir: examplesDir,
		mux:         http.NewServeMux(),
	}
	s.registerRoutes()
	return s
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mux.ServeHTTP(w, r)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeErr(w http.ResponseWriter, status int, err error) {
	writeJSON(w, status, map[string]any{
		"ok":    false,
		"error": err.Error(),
	})
}

func (s *Server) registerRoutes() {
	// Embedded single-page Dashboard UI
	subWeb, _ := fs.Sub(webFS, "web")
	s.mux.Handle("/", http.FileServer(http.FS(subWeb)))

	// Storage stats, GC & built-in demo presets
	s.mux.HandleFunc("GET /api/stats", s.handleStats)
	s.mux.HandleFunc("POST /api/gc", s.handleGC)

	// Apps listing & uploads
	s.mux.HandleFunc("GET /api/apps", s.handleListApps)
	s.mux.HandleFunc("POST /api/apps/upload", s.handleUploadMultipart)
	s.mux.HandleFunc("POST /api/apps/upload-local", s.handleUploadLocalDir)

	// Per-app lifecycle & version control operations
	s.mux.HandleFunc("GET /api/apps/{name}", s.handleGetApp)
	s.mux.HandleFunc("POST /api/apps/{name}/revert", s.handleRevert)
	s.mux.HandleFunc("POST /api/apps/{name}/forward", s.handleForward)
	s.mux.HandleFunc("POST /api/apps/{name}/checkout", s.handleCheckout)
	s.mux.HandleFunc("POST /api/apps/{name}/stop", s.handleStop)
	s.mux.HandleFunc("POST /api/apps/{name}/start", s.handleStart)
	s.mux.HandleFunc("GET /api/apps/{name}/versions/{ver}", s.handleGetVersionDetail)
	s.mux.HandleFunc("POST /api/apps/{name}/versions/{ver}/pin", s.handlePinVersion)
	s.mux.HandleFunc("GET /api/apps/{name}/versions/{ver}/file", s.handleReadVersionFile)

	// Reverse proxy to live running application process
	s.mux.HandleFunc("/live/{name}", func(w http.ResponseWriter, r *http.Request) {
		name := r.PathValue("name")
		target := "/live/" + name + "/"
		if r.URL.RawQuery != "" {
			target += "?" + r.URL.RawQuery
		}
		http.Redirect(w, r, target, http.StatusTemporaryRedirect)
	})
	s.mux.HandleFunc("/live/{name}/{rest...}", func(w http.ResponseWriter, r *http.Request) {
		name := r.PathValue("name")
		rest := r.PathValue("rest")
		s.sup.ProxyHTTP(name, w, r, "/"+rest)
	})
}

func (s *Server) discoverExamples() []ExamplePreset {
	if s.examplesDir == "" {
		return nil
	}
	entries, err := os.ReadDir(s.examplesDir)
	if err != nil {
		return nil
	}
	var names []string
	for _, e := range entries {
		if e.IsDir() {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)

	var presets []ExamplePreset
	for _, n := range names {
		dir := filepath.Join(s.examplesDir, n)
		preset := ExamplePreset{
			ID:       n,
			AppName:  "order-service",
			AppLabel: "Order Service (Go Full-Stack)",
			Title:    n,
			Note:     "Deploy preset " + n,
			DirPath:  dir,
		}
		// Allow optional preset.json metadata inside example dir
		if raw, err := os.ReadFile(filepath.Join(dir, "app.json")); err == nil {
			var meta struct {
				Name        string `json:"name"`
				Label       string `json:"label"`
				PresetTitle string `json:"presetTitle"`
				Note        string `json:"note"`
			}
			if json.Unmarshal(raw, &meta) == nil {
				if meta.Name != "" {
					preset.AppName = meta.Name
				}
				if meta.Label != "" {
					preset.AppLabel = meta.Label
				}
				if meta.PresetTitle != "" {
					preset.Title = meta.PresetTitle
				}
				if meta.Note != "" {
					preset.Note = meta.Note
				}
			}
		}
		presets = append(presets, preset)
	}
	return presets
}

func (s *Server) handleStats(w http.ResponseWriter, r *http.Request) {
	st, err := s.store.GetStorageStats()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":       true,
		"stats":    st,
		"examples": s.discoverExamples(),
	})
}

func (s *Server) handleGC(w http.ResponseWriter, r *http.Request) {
	var body struct {
		HotArtifactLimit int `json:"hotArtifactLimit"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	if body.HotArtifactLimit > 0 {
		s.store.SetHotArtifactLimit(body.HotArtifactLimit)
	}
	rep, err := s.store.PruneColdArtifactsAndGC()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	st, _ := s.store.GetStorageStats()
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":     true,
		"report": rep,
		"stats":  st,
	})
}

func (s *Server) handlePinVersion(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	verNum, err := strconv.Atoi(r.PathValue("ver"))
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid version number"))
		return
	}
	var body struct {
		Pinned bool `json:"pinned"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	if err := s.store.SetVersionPinned(name, verNum, body.Pinned); err != nil {
		writeErr(w, http.StatusNotFound, err)
		return
	}
	ver, _ := s.store.GetVersion(name, verNum)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": ver,
	})
}

func (s *Server) handleListApps(w http.ResponseWriter, r *http.Request) {
	apps, err := s.sup.ListAppViews()
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":   true,
		"apps": apps,
	})
}

func (s *Server) handleUploadMultipart(w http.ResponseWriter, r *http.Request) {
	// Allow uploads up to 100 MB
	if err := r.ParseMultipartForm(100 << 20); err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("parse multipart form: %w", err))
		return
	}

	appName := strings.TrimSpace(r.FormValue("appName"))
	label := strings.TrimSpace(r.FormValue("label"))
	note := strings.TrimSpace(r.FormValue("note"))

	fhs := r.MultipartForm.File["files"]
	paths := r.MultipartForm.Value["paths"]

	if len(fhs) == 0 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("no files uploaded"))
		return
	}

	filesMap := make(map[string][]byte)

	// Support single .zip archive upload seamlessly
	if len(fhs) == 1 && strings.HasSuffix(strings.ToLower(fhs[0].Filename), ".zip") {
		f, err := fhs[0].Open()
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		rawZip, err := io.ReadAll(f)
		_ = f.Close()
		if err != nil {
			writeErr(w, http.StatusBadRequest, err)
			return
		}
		zr, err := zip.NewReader(bytes.NewReader(rawZip), int64(len(rawZip)))
		if err != nil {
			writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid zip archive: %w", err))
			return
		}
		for _, zf := range zr.File {
			if zf.FileInfo().IsDir() {
				continue
			}
			rc, err := zf.Open()
			if err != nil {
				continue
			}
			data, err := io.ReadAll(rc)
			_ = rc.Close()
			if err == nil {
				filesMap[zf.Name] = data
			}
		}
	} else {
		for i, fh := range fhs {
			relPath := fh.Filename
			if i < len(paths) && strings.TrimSpace(paths[i]) != "" {
				relPath = paths[i]
			}
			f, err := fh.Open()
			if err != nil {
				writeErr(w, http.StatusBadRequest, err)
				return
			}
			data, err := io.ReadAll(f)
			_ = f.Close()
			if err != nil {
				writeErr(w, http.StatusBadRequest, err)
				return
			}
			filesMap[relPath] = data
		}
	}

	if appName == "" {
		appName = inferAppNameFromPaths(paths, fhs[0].Filename)
	}

	ver, deployErr := s.sup.DeployUpload(r.Context(), appName, label, note, filesMap)
	appView, _ := s.sup.GetAppView(appName)
	if deployErr != nil {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"ok":      false,
			"error":   deployErr.Error(),
			"version": ver,
			"app":     appView,
		})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": ver,
		"app":     appView,
	})
}

func inferAppNameFromPaths(paths []string, fallback string) string {
	candidate := fallback
	if len(paths) > 0 && paths[0] != "" {
		parts := strings.Split(strings.ReplaceAll(paths[0], "\\", "/"), "/")
		if len(parts) > 1 {
			candidate = parts[0]
		}
	}
	candidate = strings.TrimSuffix(candidate, filepath.Ext(candidate))
	var b strings.Builder
	for _, r := range strings.ToLower(candidate) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		} else if r == ' ' {
			b.WriteRune('-')
		}
	}
	out := strings.Trim(b.String(), "-_")
	if out == "" {
		return "my-app"
	}
	return out
}

func readLocalFolder(dir string) (map[string][]byte, error) {
	info, err := os.Stat(dir)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, fmt.Errorf("%s is not a directory", dir)
	}
	files := make(map[string][]byte)
	err = filepath.WalkDir(dir, func(p string, d os.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if d.IsDir() {
			switch d.Name() {
			case ".git", "node_modules", ".vcs_bin", "__pycache__":
				return filepath.SkipDir
			}
			return nil
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return err
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		files[filepath.ToSlash(rel)] = data
		return nil
	})
	return files, err
}

func (s *Server) handleUploadLocalDir(w http.ResponseWriter, r *http.Request) {
	var body struct {
		AppName string `json:"appName"`
		Label   string `json:"label"`
		Note    string `json:"note"`
		DirPath string `json:"dirPath"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	files, err := readLocalFolder(body.DirPath)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	appName := strings.TrimSpace(body.AppName)
	if appName == "" {
		appName = inferAppNameFromPaths(nil, filepath.Base(body.DirPath))
	}

	ver, deployErr := s.sup.DeployUpload(r.Context(), appName, body.Label, body.Note, files)
	appView, _ := s.sup.GetAppView(appName)
	if deployErr != nil {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"ok":      false,
			"error":   deployErr.Error(),
			"version": ver,
			"app":     appView,
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": ver,
		"app":     appView,
	})
}

func (s *Server) handleGetApp(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	view, err := s.sup.GetAppView(name)
	if err != nil {
		writeErr(w, http.StatusNotFound, err)
		return
	}
	versions, err := s.store.ListVersions(name)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":       true,
		"app":      view,
		"versions": versions,
	})
}

func (s *Server) handleRevert(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	ver, err := s.sup.Revert(r.Context(), name)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	view, _ := s.sup.GetAppView(name)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": ver,
		"app":     view,
	})
}

func (s *Server) handleForward(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	ver, err := s.sup.Forward(r.Context(), name)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	view, _ := s.sup.GetAppView(name)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": ver,
		"app":     view,
	})
}

func (s *Server) handleCheckout(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	var body struct {
		Version int `json:"version"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.Version <= 0 {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("valid 'version' integer is required"))
		return
	}
	ver, err := s.sup.Checkout(r.Context(), name, body.Version)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	view, _ := s.sup.GetAppView(name)
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": ver,
		"app":     view,
	})
}

func (s *Server) handleStop(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if err := s.sup.StopApp(name); err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	view, _ := s.sup.GetAppView(name)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "app": view})
}

func (s *Server) handleStart(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	ver, err := s.sup.StartApp(r.Context(), name)
	if err != nil {
		writeErr(w, http.StatusBadRequest, err)
		return
	}
	view, _ := s.sup.GetAppView(name)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "version": ver, "app": view})
}

func (s *Server) handleGetVersionDetail(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	verNum, err := strconv.Atoi(r.PathValue("ver"))
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid version number"))
		return
	}
	ver, err := s.store.GetVersion(name, verNum)
	if err != nil {
		writeErr(w, http.StatusNotFound, err)
		return
	}
	changes, err := s.store.GetVersionChanges(name, verNum)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	files, err := s.store.ListVersionFiles(name, verNum)
	if err != nil {
		writeErr(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"version": ver,
		"changes": changes,
		"files":   files,
	})
}

func (s *Server) handleReadVersionFile(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	verNum, err := strconv.Atoi(r.PathValue("ver"))
	if err != nil {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("invalid version number"))
		return
	}
	filePath := r.URL.Query().Get("path")
	if filePath == "" {
		writeErr(w, http.StatusBadRequest, fmt.Errorf("missing ?path= parameter"))
		return
	}
	data, err := s.store.ReadVersionFile(name, verNum, filePath)
	if err != nil {
		writeErr(w, http.StatusNotFound, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"path":    filePath,
		"version": verNum,
		"content": string(data),
	})
}
