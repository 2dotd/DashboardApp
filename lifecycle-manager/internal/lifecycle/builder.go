package lifecycle

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const BuiltinStaticPrefix = "__builtin_static__:"
const maxArtifactFileBytes = 35 * 1024 * 1024

type AppManifest struct {
	Name       string `json:"name"`
	Label      string `json:"label"`
	Build      string `json:"build"`
	Run        string `json:"run"`
	HealthPath string `json:"healthPath"`
}

type BuildResult struct {
	OK         bool
	RunCommand string
	Log        string
	DurationMs int64
	Artifacts  map[string][]byte
	Manifest   AppManifest
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

func dirExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.IsDir()
}

func snapshotHashes(root string) map[string]string {
	out := make(map[string]string)
	_ = filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		rel, err := filepath.Rel(root, p)
		if err != nil || rel == "." {
			return nil
		}
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if d.Name() == "node_modules" || d.Name() == ".git" {
				return filepath.SkipDir
			}
			return nil
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return nil
		}
		sum := sha256.Sum256(data)
		out[rel] = hex.EncodeToString(sum[:])
		return nil
	})
	return out
}

func collectChangedArtifacts(root string, before map[string]string) map[string][]byte {
	artifacts := make(map[string][]byte)
	_ = filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		rel, err := filepath.Rel(root, p)
		if err != nil || rel == "." {
			return nil
		}
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if d.Name() == "node_modules" || d.Name() == ".git" {
				return filepath.SkipDir
			}
			return nil
		}
		info, err := d.Info()
		if err != nil || info.Size() > maxArtifactFileBytes {
			return nil
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return nil
		}
		sum := sha256.Sum256(data)
		sha := hex.EncodeToString(sum[:])
		if oldSHA, ok := before[rel]; !ok || oldSHA != sha {
			artifacts[rel] = data
		}
		return nil
	})
	return artifacts
}

func runShellStep(ctx context.Context, dir string, command string, logBuf *bytes.Buffer) error {
	fmt.Fprintf(logBuf, "$ %s\n", command)
	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		cmd = exec.CommandContext(ctx, "cmd", "/C", command)
	} else {
		cmd = exec.CommandContext(ctx, "sh", "-c", command)
	}
	cmd.Dir = dir
	cmd.Env = append(os.Environ(), "CI=true")
	cmd.Stdout = logBuf
	cmd.Stderr = logBuf
	return cmd.Run()
}

// detectBuildAndRun inspects app.json, Go files, Node package.json, or static HTML.
func detectBuildAndRun(dir string) (buildSteps []string, runCmd string, manifest AppManifest, err error) {
	manifestPath := filepath.Join(dir, "app.json")
	if fileExists(manifestPath) {
		raw, readErr := os.ReadFile(manifestPath)
		if readErr == nil {
			_ = json.Unmarshal(raw, &manifest)
		}
	}

	if strings.TrimSpace(manifest.Build) != "" || strings.TrimSpace(manifest.Run) != "" {
		if strings.TrimSpace(manifest.Build) != "" {
			buildSteps = append(buildSteps, manifest.Build)
		}
		runCmd = strings.TrimSpace(manifest.Run)
		if runCmd == "" {
			return nil, "", manifest, fmt.Errorf("app.json specifies build but no 'run' command")
		}
		return buildSteps, runCmd, manifest, nil
	}

	// 1. Auto-detect Go project (go.mod or *.go in root)
	binRel := ".vcs_bin/app"
	if runtime.GOOS == "windows" {
		binRel = ".vcs_bin/app.exe"
	}
	if fileExists(filepath.Join(dir, "go.mod")) {
		buildSteps = append(buildSteps, fmt.Sprintf("go build -o %s .", filepath.FromSlash(binRel)))
		return buildSteps, binRel, manifest, nil
	}
	goMatches, _ := filepath.Glob(filepath.Join(dir, "*.go"))
	if len(goMatches) > 0 {
		buildSteps = append(buildSteps, fmt.Sprintf("go build -o %s .", filepath.FromSlash(binRel)))
		// If there is no go.mod, initialize a temporary module or compile main.go directly
		if len(goMatches) == 1 {
			buildSteps = []string{fmt.Sprintf("go build -o %s %s", filepath.FromSlash(binRel), filepath.Base(goMatches[0]))}
		} else {
			buildSteps = []string{"go mod init temp_uploaded_app", fmt.Sprintf("go build -o %s .", filepath.FromSlash(binRel))}
		}
		return buildSteps, binRel, manifest, nil
	}

	// 2. Auto-detect Node.js project (package.json or server.js / index.js)
	pkgPath := filepath.Join(dir, "package.json")
	if fileExists(pkgPath) {
		var pkg struct {
			Main            string            `json:"main"`
			Scripts         map[string]string `json:"scripts"`
			Dependencies    map[string]string `json:"dependencies"`
			DevDependencies map[string]string `json:"devDependencies"`
		}
		if raw, err := os.ReadFile(pkgPath); err == nil {
			_ = json.Unmarshal(raw, &pkg)
		}
		if (len(pkg.Dependencies) > 0 || len(pkg.DevDependencies) > 0) && !dirExists(filepath.Join(dir, "node_modules")) {
			buildSteps = append(buildSteps, "npm install --no-audit --no-fund")
		}
		if strings.TrimSpace(pkg.Scripts["build"]) != "" {
			buildSteps = append(buildSteps, "npm run build")
		}

		switch {
		case strings.TrimSpace(pkg.Scripts["start"]) != "":
			runCmd = "npm start"
		case fileExists(filepath.Join(dir, "server", "index.mjs")):
			runCmd = "node server/index.mjs"
		case fileExists(filepath.Join(dir, "server", "index.js")):
			runCmd = "node server/index.js"
		case fileExists(filepath.Join(dir, "server.mjs")):
			runCmd = "node server.mjs"
		case fileExists(filepath.Join(dir, "server.js")):
			runCmd = "node server.js"
		case strings.TrimSpace(pkg.Main) != "" && fileExists(filepath.Join(dir, pkg.Main)):
			runCmd = "node " + pkg.Main
		case fileExists(filepath.Join(dir, "index.mjs")):
			runCmd = "node index.mjs"
		case fileExists(filepath.Join(dir, "index.js")):
			runCmd = "node index.js"
		default:
			// Static SPA build output (e.g. Vite / Rsbuild dist/)
			runCmd = BuiltinStaticPrefix + "dist"
		}
		return buildSteps, runCmd, manifest, nil
	}

	for _, candidate := range []string{"server.mjs", "server.js", "index.mjs", "index.js", "app.js"} {
		if fileExists(filepath.Join(dir, candidate)) {
			return nil, "node " + candidate, manifest, nil
		}
	}

	// 3. Pure static HTML folder
	if fileExists(filepath.Join(dir, "index.html")) {
		return nil, BuiltinStaticPrefix + ".", manifest, nil
	}
	if fileExists(filepath.Join(dir, "public", "index.html")) {
		return nil, BuiltinStaticPrefix + "public", manifest, nil
	}

	return nil, "", manifest, fmt.Errorf("could not auto-detect how to build/run project (add go.mod, main.go, package.json, server.js, index.html, or app.json)")
}

// BuildWorkspace compiles the uploaded project and captures generated build artifacts.
func BuildWorkspace(parentCtx context.Context, dir string) BuildResult {
	return BuildWorkspaceWithCache(parentCtx, dir, "")
}

func computePackageDepsHash(dir string) string {
	h := sha256.New()
	found := false
	for _, name := range []string{"package.json", "package-lock.json"} {
		if raw, err := os.ReadFile(filepath.Join(dir, name)); err == nil {
			found = true
			h.Write([]byte(name))
			h.Write(raw)
		}
	}
	if !found {
		return ""
	}
	return hex.EncodeToString(h.Sum(nil))[:16]
}

// BuildWorkspaceWithCache compiles the project while reusing cached node_modules by package.json hash
// so subsequent JS/Rsbuild deploys finish in ~2-3 seconds without re-running npm install.
func BuildWorkspaceWithCache(parentCtx context.Context, dir string, npmCacheRoot string) BuildResult {
	start := time.Now()
	var logBuf bytes.Buffer

	// Reuse cached node_modules if package.json exists and cache root is configured
	var cacheNMDir string
	if npmCacheRoot != "" && fileExists(filepath.Join(dir, "package.json")) && !dirExists(filepath.Join(dir, "node_modules")) {
		if hash := computePackageDepsHash(dir); hash != "" {
			cacheNMDir = filepath.Join(npmCacheRoot, hash, "node_modules")
			if dirExists(cacheNMDir) {
				if err := os.Symlink(cacheNMDir, filepath.Join(dir, "node_modules")); err == nil {
					fmt.Fprintf(&logBuf, "[builder] reused cached node_modules (%s)\n", hash)
				}
			}
		}
	}

	buildSteps, runCmd, manifest, err := detectBuildAndRun(dir)
	if err != nil {
		fmt.Fprintf(&logBuf, "[builder] detection failed: %v\n", err)
		return BuildResult{
			OK:         false,
			Log:        logBuf.String(),
			DurationMs: time.Since(start).Milliseconds(),
			Manifest:   manifest,
		}
	}

	fmt.Fprintf(&logBuf, "[builder] detected run target: %s\n", runCmd)
	before := snapshotHashes(dir)

	if strings.Contains(runCmd, ".vcs_bin/") {
		_ = os.MkdirAll(filepath.Join(dir, ".vcs_bin"), 0o755)
	}

	ctx, cancel := context.WithTimeout(parentCtx, 3*time.Minute)
	defer cancel()

	for _, step := range buildSteps {
		if err := runShellStep(ctx, dir, step, &logBuf); err != nil {
			fmt.Fprintf(&logBuf, "\n[builder] step failed: %v\n", err)
			return BuildResult{
				OK:         false,
				RunCommand: runCmd,
				Log:        logBuf.String(),
				DurationMs: time.Since(start).Milliseconds(),
				Manifest:   manifest,
			}
		}
	}

	if len(buildSteps) == 0 {
		fmt.Fprintf(&logBuf, "[builder] no compile step required; ready to run.\n")
	} else {
		fmt.Fprintf(&logBuf, "[builder] build succeeded in %dms.\n", time.Since(start).Milliseconds())
	}

	artifacts := collectChangedArtifacts(dir, before)
	fmt.Fprintf(&logBuf, "[builder] captured %d built artifact file(s) into SQLite CAS.\n", len(artifacts))

	// Persist freshly installed node_modules into npmCacheRoot for future fast builds
	if cacheNMDir != "" && !dirExists(cacheNMDir) && dirExists(filepath.Join(dir, "node_modules")) {
		_ = os.MkdirAll(filepath.Dir(cacheNMDir), 0o755)
		if err := os.Rename(filepath.Join(dir, "node_modules"), cacheNMDir); err == nil {
			_ = os.Symlink(cacheNMDir, filepath.Join(dir, "node_modules"))
			fmt.Fprintf(&logBuf, "[builder] saved node_modules into shared cache for future fast builds.\n")
		}
	}

	return BuildResult{
		OK:         true,
		RunCommand: runCmd,
		Log:        logBuf.String(),
		DurationMs: time.Since(start).Milliseconds(),
		Artifacts:  artifacts,
		Manifest:   manifest,
	}
}
