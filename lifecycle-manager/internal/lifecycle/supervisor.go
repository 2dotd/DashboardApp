package lifecycle

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"vcs-lifecycle-demo/internal/vcs"
)

const (
	StateStopped  = "stopped"
	StateBuilding = "building"
	StateStarting = "starting"
	StateOnline   = "online"
	StateCrashed  = "crashed"
)

type AppRuntimeView struct {
	vcs.AppRecord
	RuntimeState    string   `json:"runtimeState"`
	PID             int      `json:"pid"`
	Port            int      `json:"port"`
	LiveURL         string   `json:"liveUrl"`
	StartedAt       int64    `json:"startedAt,omitempty"`
	LastHealthCheck int64    `json:"lastHealthCheck,omitempty"`
	LastError       string   `json:"lastError,omitempty"`
	RecentLogs      []string `json:"recentLogs,omitempty"`
}

type procInstance struct {
	versionNum int
	port       int
	pid        int
	runDir     string
	cmd        *exec.Cmd
	staticSrv  *http.Server
	doneCh     chan error
	stopOnce   sync.Once
	stopped    bool
	mu         sync.Mutex
}

func (p *procInstance) markStopped() {
	p.mu.Lock()
	p.stopped = true
	p.mu.Unlock()
}

func (p *procInstance) wasStoppedIntentionally() bool {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.stopped
}

func (p *procInstance) stop() {
	p.stopOnce.Do(func() {
		p.markStopped()
		if p.staticSrv != nil {
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			_ = p.staticSrv.Shutdown(ctx)
			cancel()
		}
		if p.cmd != nil && p.cmd.Process != nil {
			killProcessTree(p.cmd.Process)
			select {
			case <-p.doneCh:
			case <-time.After(3 * time.Second):
			}
		}
		if p.runDir != "" {
			for i := 0; i < 15; i++ {
				if err := os.RemoveAll(p.runDir); err == nil {
					break
				}
				time.Sleep(100 * time.Millisecond)
			}
		}
	})
}

func killProcessTree(proc *os.Process) {
	if proc == nil || proc.Pid <= 0 {
		return
	}
	if runtime.GOOS == "windows" {
		// Best-effort tree kill for sub-children, plus direct Win32 TerminateProcess via handle.
		_ = exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(proc.Pid)).Run()
		_ = proc.Kill()
		return
	}
	_ = proc.Signal(os.Interrupt)
	time.Sleep(150 * time.Millisecond)
	_ = proc.Kill()
}

type appRuntime struct {
	mu              sync.Mutex // serializes deploy / revert / forward / start / stop per app
	stateMu         sync.RWMutex
	state           string
	buildingVer     int
	activeVersion   int
	port            int
	pid             int
	startedAt       int64
	lastHealthCheck int64
	lastError       string
	activeProc      *procInstance
	logs            []string
}

func (rt *appRuntime) appendLog(prefix, line string) {
	rt.stateMu.Lock()
	defer rt.stateMu.Unlock()
	entry := fmt.Sprintf("[%s] %s %s", time.Now().Format("15:04:05"), prefix, line)
	rt.logs = append(rt.logs, entry)
	if len(rt.logs) > 250 {
		rt.logs = rt.logs[len(rt.logs)-250:]
	}
}

type Supervisor struct {
	store      *vcs.Store
	baseDir    string
	mu         sync.RWMutex
	runtimes   map[string]*appRuntime
	stopCh     chan struct{}
	httpClient *http.Client
}

func NewSupervisor(store *vcs.Store, baseDir string) (*Supervisor, error) {
	for _, sub := range []string{"workspaces", "runtimes", "app-data"} {
		if err := os.MkdirAll(filepath.Join(baseDir, sub), 0o755); err != nil {
			return nil, err
		}
	}
	sup := &Supervisor{
		store:    store,
		baseDir:  baseDir,
		runtimes: make(map[string]*appRuntime),
		stopCh:   make(chan struct{}),
		httpClient: &http.Client{
			Timeout: 1500 * time.Millisecond,
		},
	}
	go sup.healthWatchLoop()
	return sup, nil
}

func (s *Supervisor) getOrCreateRuntime(appName string) *appRuntime {
	s.mu.Lock()
	defer s.mu.Unlock()
	rt, ok := s.runtimes[appName]
	if !ok {
		rt = &appRuntime{state: StateStopped}
		s.runtimes[appName] = rt
	}
	return rt
}

func pickFreePort() (int, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()
	return ln.Addr().(*net.TCPAddr).Port, nil
}

// RestoreRunningApps restarts apps that were marked 'running' in SQLite before server restart.
func (s *Supervisor) RestoreRunningApps(ctx context.Context) {
	apps, err := s.store.ListApps()
	if err != nil {
		return
	}
	for _, a := range apps {
		if a.DesiredState == "running" && a.ActiveVersion > 0 {
			appName := a.Name
			ver := a.ActiveVersion
			go func() {
				rt := s.getOrCreateRuntime(appName)
				rt.mu.Lock()
				defer rt.mu.Unlock()
				_ = s.activateVersionLocked(ctx, appName, ver)
			}()
		}
	}
}

// DeployUpload stores a new version (+1) in SQLite with computed diffs, compiles it, and blue/green runs it.
func (s *Supervisor) DeployUpload(ctx context.Context, appName, label, note string, files map[string][]byte) (*vcs.VersionRecord, error) {
	if err := vcs.ValidateAppName(appName); err != nil {
		return nil, err
	}
	rt := s.getOrCreateRuntime(appName)
	rt.mu.Lock()
	defer rt.mu.Unlock()

	ver, err := s.store.CreateVersionFromFiles(appName, label, note, files)
	if err != nil {
		return nil, err
	}

	rt.stateMu.Lock()
	prevState := rt.state
	if rt.activeProc == nil {
		rt.state = StateBuilding
	}
	rt.buildingVer = ver.VersionNum
	rt.stateMu.Unlock()

	rt.appendLog("[vcs]", fmt.Sprintf("Stored v%d in SQLite (parent: v%d, +%d ~%d -%d files)",
		ver.VersionNum, ver.ParentVersionNum, ver.FilesAdded, ver.FilesModified, ver.FilesDeleted))

	buildDir := filepath.Join(s.baseDir, "workspaces", appName, fmt.Sprintf("build-v%d", ver.VersionNum))
	defer func() { _ = os.RemoveAll(buildDir) }()

	if _, _, err := s.store.MaterializeVersion(appName, ver.VersionNum, buildDir, false); err != nil {
		_ = s.store.SaveBuildResult(appName, ver.VersionNum, false, "", err.Error(), 0, nil)
		rt.restoreStateAfterFailedBuild(prevState, err.Error())
		return nil, err
	}

	rt.appendLog("[build]", fmt.Sprintf("Building %s v%d...", appName, ver.VersionNum))
	res := BuildWorkspaceWithCache(ctx, buildDir, filepath.Join(s.baseDir, "npm-cache"))
	for _, line := range strings.Split(strings.TrimSpace(res.Log), "\n") {
		if strings.TrimSpace(line) != "" {
			rt.appendLog("[build]", line)
		}
	}

	if err := s.store.SaveBuildResult(appName, ver.VersionNum, res.OK, res.RunCommand, res.Log, res.DurationMs, res.Artifacts); err != nil {
		rt.restoreStateAfterFailedBuild(prevState, err.Error())
		return nil, err
	}

	if !res.OK {
		errMsg := fmt.Sprintf("v%d build failed (previous running version kept untouched)", ver.VersionNum)
		rt.restoreStateAfterFailedBuild(prevState, errMsg)
		updated, _ := s.store.GetVersion(appName, ver.VersionNum)
		if updated != nil {
			return updated, errors.New(errMsg)
		}
		return ver, errors.New(errMsg)
	}

	if err := s.activateVersionLocked(ctx, appName, ver.VersionNum); err != nil {
		updated, _ := s.store.GetVersion(appName, ver.VersionNum)
		return updated, err
	}

	return s.store.GetVersion(appName, ver.VersionNum)
}

func (rt *appRuntime) restoreStateAfterFailedBuild(prevState, errMsg string) {
	rt.stateMu.Lock()
	rt.buildingVer = 0
	if rt.activeProc != nil {
		rt.state = prevState
	} else {
		rt.state = StateCrashed
	}
	rt.lastError = errMsg
	rt.stateMu.Unlock()
	rt.appendLog("[error]", errMsg)
}

// Revert steps back to the immediately preceding 'ready' version and runs it.
func (s *Supervisor) Revert(ctx context.Context, appName string) (*vcs.VersionRecord, error) {
	rt := s.getOrCreateRuntime(appName)
	rt.mu.Lock()
	defer rt.mu.Unlock()

	target, err := s.store.ResolveStepVersion(appName, -1)
	if err != nil {
		return nil, err
	}
	rt.appendLog("[vcs]", fmt.Sprintf("Reverting %s -> v%d", appName, target.VersionNum))
	if err := s.activateVersionLocked(ctx, appName, target.VersionNum); err != nil {
		return nil, err
	}
	return s.store.GetVersion(appName, target.VersionNum)
}

// Forward steps forward to the next newer 'ready' version and runs it.
func (s *Supervisor) Forward(ctx context.Context, appName string) (*vcs.VersionRecord, error) {
	rt := s.getOrCreateRuntime(appName)
	rt.mu.Lock()
	defer rt.mu.Unlock()

	target, err := s.store.ResolveStepVersion(appName, +1)
	if err != nil {
		return nil, err
	}
	rt.appendLog("[vcs]", fmt.Sprintf("Advancing %s -> v%d", appName, target.VersionNum))
	if err := s.activateVersionLocked(ctx, appName, target.VersionNum); err != nil {
		return nil, err
	}
	return s.store.GetVersion(appName, target.VersionNum)
}

// Checkout switches directly to a chosen 'ready' version number.
func (s *Supervisor) Checkout(ctx context.Context, appName string, versionNum int) (*vcs.VersionRecord, error) {
	rt := s.getOrCreateRuntime(appName)
	rt.mu.Lock()
	defer rt.mu.Unlock()

	ver, err := s.store.GetVersion(appName, versionNum)
	if err != nil {
		return nil, err
	}
	if ver.BuildStatus != "ready" {
		return nil, fmt.Errorf("cannot switch to v%d because its build status is %q", versionNum, ver.BuildStatus)
	}
	rt.appendLog("[vcs]", fmt.Sprintf("Checking out %s@v%d", appName, versionNum))
	if err := s.activateVersionLocked(ctx, appName, versionNum); err != nil {
		return nil, err
	}
	return s.store.GetVersion(appName, versionNum)
}

func (s *Supervisor) StopApp(appName string) error {
	rt := s.getOrCreateRuntime(appName)
	rt.mu.Lock()
	defer rt.mu.Unlock()

	rt.stateMu.Lock()
	old := rt.activeProc
	rt.activeProc = nil
	rt.state = StateStopped
	rt.port = 0
	rt.pid = 0
	rt.lastError = ""
	rt.stateMu.Unlock()

	if old != nil {
		old.stop()
	}
	rt.appendLog("[lifecycle]", "Stopped application process.")
	return s.store.SetDesiredState(appName, "stopped")
}

func (s *Supervisor) StartApp(ctx context.Context, appName string) (*vcs.VersionRecord, error) {
	rt := s.getOrCreateRuntime(appName)
	rt.mu.Lock()
	defer rt.mu.Unlock()

	app, err := s.store.GetApp(appName)
	if err != nil {
		return nil, err
	}
	targetVer := app.ActiveVersion
	if targetVer <= 0 {
		targetVer = app.LatestVersion
	}
	if targetVer <= 0 {
		return nil, errors.New("no version available to start")
	}
	if err := s.activateVersionLocked(ctx, appName, targetVer); err != nil {
		return nil, err
	}
	return s.store.GetVersion(appName, targetVer)
}

func (s *Supervisor) activateVersionLocked(ctx context.Context, appName string, versionNum int) error {
	rt := s.getOrCreateRuntime(appName)

	runDir := filepath.Join(s.baseDir, "runtimes", appName, fmt.Sprintf("v%d-%d", versionNum, time.Now().UnixMilli()))
	ver, hasArtifacts, err := s.store.MaterializeVersion(appName, versionNum, runDir, true)
	if err != nil {
		return err
	}

	runCmd := ver.RunCommand
	// Cold-version auto-rebuild: if compiled artifacts were pruned by Hot/Cold retention,
	// transparently rebuild from the preserved 'source' layer and re-cache them as HOT!
	needsRebuild := runCmd == ""
	if !needsRebuild && !hasArtifacts {
		if steps, _, _, detErr := detectBuildAndRun(runDir); detErr == nil && len(steps) > 0 {
			needsRebuild = true
		} else if strings.Contains(runCmd, ".vcs_bin/") {
			needsRebuild = true
		}
	}
	if needsRebuild {
		rt.appendLog("[cold-rebuild]", fmt.Sprintf("v%d is COLD (artifacts pruned); rebuilding from stored source...", versionNum))
		res := BuildWorkspaceWithCache(ctx, runDir, filepath.Join(s.baseDir, "npm-cache"))
		if !res.OK {
			_ = os.RemoveAll(runDir)
			return fmt.Errorf("rebuild v%d failed: %s", versionNum, res.Log)
		}
		runCmd = res.RunCommand
		_ = s.store.SaveBuildResult(appName, versionNum, true, runCmd, res.Log, res.DurationMs, res.Artifacts)
		rt.appendLog("[cold-rebuild]", fmt.Sprintf("v%d rebuilt in %dms and re-cached as HOT.", versionNum, res.DurationMs))
	}

	port, err := pickFreePort()
	if err != nil {
		_ = os.RemoveAll(runDir)
		return err
	}

	dataDir, err := filepath.Abs(filepath.Join(s.baseDir, "app-data", appName))
	if err != nil {
		_ = os.RemoveAll(runDir)
		return err
	}
	_ = os.MkdirAll(dataDir, 0o755)

	rt.stateMu.Lock()
	prevProc := rt.activeProc
	if prevProc == nil {
		rt.state = StateStarting
	}
	rt.buildingVer = 0
	rt.stateMu.Unlock()

	proc, err := s.spawnInstance(appName, versionNum, port, runDir, dataDir, runCmd, rt)
	if err != nil {
		_ = os.RemoveAll(runDir)
		if prevProc == nil {
			rt.stateMu.Lock()
			rt.state = StateCrashed
			rt.lastError = err.Error()
			rt.stateMu.Unlock()
		}
		return err
	}

	if err := s.waitForHealthy(ctx, port, proc.doneCh); err != nil {
		proc.stop()
		errMsg := fmt.Sprintf("v%d failed startup health check: %v", versionNum, err)
		rt.appendLog("[error]", errMsg)
		if prevProc == nil {
			rt.stateMu.Lock()
			rt.state = StateCrashed
			rt.lastError = errMsg
			rt.stateMu.Unlock()
		}
		return errors.New(errMsg)
	}

	now := time.Now().UnixMilli()
	rt.stateMu.Lock()
	rt.activeProc = proc
	rt.activeVersion = versionNum
	rt.state = StateOnline
	rt.port = port
	rt.pid = proc.pid
	rt.startedAt = now
	rt.lastHealthCheck = now
	rt.lastError = ""
	rt.stateMu.Unlock()

	if err := s.store.SetActiveVersion(appName, versionNum, "running"); err != nil {
		rt.appendLog("[warn]", fmt.Sprintf("SQLite pointer update warning: %v", err))
	}

	rt.appendLog("[lifecycle]", fmt.Sprintf("v%d is ONLINE on 127.0.0.1:%d (PID %d)", versionNum, port, proc.pid))

	// Blue/Green: drain & terminate old process AFTER new version is confirmed healthy!
	if prevProc != nil {
		prevProc.stop()
	}

	// If this is a Module Federation remote (has remote.meta.json + dist/mf-manifest.json),
	// automatically publish the active version's bundle to Dashboard Host so no docker compose rebuild is needed!
	s.syncMFRemoteToDashboard(runDir, versionNum, rt)

	// Run automatic Hot/Cold artifact retention + Mark-and-Sweep GC in background or inline
	if rep, gcErr := s.store.PruneColdArtifactsAndGC(); gcErr == nil && (rep.ArtifactsPruned > 0 || rep.ChunksSwept > 0) {
		rt.appendLog("[gc]", fmt.Sprintf("Pruned %d cold artifact(s), swept %d chunk(s), reclaimed %d bytes",
			rep.ArtifactsPruned, rep.ChunksSwept, rep.BytesReclaimed))
	}
	return nil
}

func (s *Supervisor) spawnInstance(appName string, versionNum, port int, runDir, dataDir, runCmd string, rt *appRuntime) (*procInstance, error) {
	inst := &procInstance{
		versionNum: versionNum,
		port:       port,
		runDir:     runDir,
		doneCh:     make(chan error, 1),
	}

	// Built-in static file host for pure frontend / HTML uploads
	if strings.HasPrefix(runCmd, BuiltinStaticPrefix) {
		sub := strings.TrimPrefix(runCmd, BuiltinStaticPrefix)
		serveRoot := filepath.Join(runDir, filepath.FromSlash(sub))
		mux := http.NewServeMux()
		mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_, _ = fmt.Fprintf(w, `{"ok":true,"app":%q,"version":%d}`, appName, versionNum)
		})
		mux.Handle("/", http.FileServer(http.Dir(serveRoot)))

		srv := &http.Server{
			Addr:    fmt.Sprintf("127.0.0.1:%d", port),
			Handler: mux,
		}
		inst.staticSrv = srv
		inst.pid = os.Getpid()
		go func() {
			err := srv.ListenAndServe()
			if errors.Is(err, http.ErrServerClosed) {
				err = nil
			}
			inst.doneCh <- err
			close(inst.doneCh)
		}()
		return inst, nil
	}

	var cmd *exec.Cmd
	directBin := filepath.Join(runDir, filepath.FromSlash(runCmd))
	if !strings.ContainsAny(runCmd, " \t") && fileExists(directBin) {
		cmd = exec.Command(directBin)
	} else if runtime.GOOS == "windows" {
		cmd = exec.Command("cmd", "/C", runCmd)
	} else {
		cmd = exec.Command("sh", "-c", runCmd)
	}

	cmd.Dir = runDir
	cmd.Env = append(os.Environ(),
		fmt.Sprintf("PORT=%d", port),
		"HOST=127.0.0.1",
		fmt.Sprintf("APP_NAME=%s", appName),
		fmt.Sprintf("APP_VERSION=%d", versionNum),
		fmt.Sprintf("APP_DATA_DIR=%s", dataDir),
	)

	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}

	if err := cmd.Start(); err != nil {
		return nil, err
	}
	inst.cmd = cmd
	inst.pid = cmd.Process.Pid

	streamLogs := func(tag string, r io.Reader) {
		sc := bufio.NewScanner(r)
		for sc.Scan() {
			rt.appendLog(fmt.Sprintf("[v%d %s]", versionNum, tag), sc.Text())
		}
	}
	go streamLogs("out", stdout)
	go streamLogs("err", stderr)

	go func() {
		waitErr := cmd.Wait()
		inst.doneCh <- waitErr
		close(inst.doneCh)

		if !inst.wasStoppedIntentionally() {
			rt.stateMu.Lock()
			if rt.activeProc == inst {
				rt.state = StateCrashed
				rt.port = 0
				if waitErr != nil {
					rt.lastError = fmt.Sprintf("process exited unexpectedly: %v", waitErr)
				} else {
					rt.lastError = "process exited unexpectedly with code 0"
				}
			}
			rt.stateMu.Unlock()
			rt.appendLog("[crash]", fmt.Sprintf("v%d process exited unexpectedly (%v)", versionNum, waitErr))
		}
	}()

	return inst, nil
}

func (s *Supervisor) probePort(port int) bool {
	for _, ep := range []string{"/health", "/"} {
		resp, err := s.httpClient.Get(fmt.Sprintf("http://127.0.0.1:%d%s", port, ep))
		if err == nil {
			_ = resp.Body.Close()
			if resp.StatusCode < 500 {
				return true
			}
		}
	}
	return false
}

func (s *Supervisor) waitForHealthy(ctx context.Context, port int, doneCh <-chan error) error {
	deadline := time.Now().Add(12 * time.Second)
	for time.Now().Before(deadline) {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case err := <-doneCh:
			return fmt.Errorf("process exited before becoming healthy (%v)", err)
		default:
		}
		if s.probePort(port) {
			return nil
		}
		time.Sleep(120 * time.Millisecond)
	}
	return fmt.Errorf("timed out waiting for HTTP response on 127.0.0.1:%d", port)
}

func (s *Supervisor) healthWatchLoop() {
	ticker := time.NewTicker(3 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-s.stopCh:
			return
		case <-ticker.C:
			s.mu.RLock()
			list := make([]*appRuntime, 0, len(s.runtimes))
			for _, rt := range s.runtimes {
				list = append(list, rt)
			}
			s.mu.RUnlock()

			for _, rt := range list {
				rt.stateMu.RLock()
				state := rt.state
				port := rt.port
				proc := rt.activeProc
				rt.stateMu.RUnlock()

				if state != StateOnline || port <= 0 || proc == nil {
					continue
				}
				ok := s.probePort(port)
				rt.stateMu.Lock()
				if rt.activeProc == proc {
					rt.lastHealthCheck = time.Now().UnixMilli()
					if !ok && !proc.wasStoppedIntentionally() {
						rt.lastError = "health check HTTP probe failed"
					} else if ok {
						rt.lastError = ""
					}
				}
				rt.stateMu.Unlock()
			}
		}
	}
}

func (s *Supervisor) enrichView(a vcs.AppRecord) AppRuntimeView {
	rt := s.getOrCreateRuntime(a.Name)
	rt.stateMu.RLock()
	defer rt.stateMu.RUnlock()

	state := rt.state
	if state == "" {
		state = StateStopped
	}
	logsCopy := make([]string, len(rt.logs))
	copy(logsCopy, rt.logs)

	return AppRuntimeView{
		AppRecord:       a,
		RuntimeState:    state,
		PID:             rt.pid,
		Port:            rt.port,
		LiveURL:         fmt.Sprintf("/live/%s/", a.Name),
		StartedAt:       rt.startedAt,
		LastHealthCheck: rt.lastHealthCheck,
		LastError:       rt.lastError,
		RecentLogs:      logsCopy,
	}
}

func (s *Supervisor) ListAppViews() ([]AppRuntimeView, error) {
	apps, err := s.store.ListApps()
	if err != nil {
		return nil, err
	}
	views := make([]AppRuntimeView, 0, len(apps))
	for _, a := range apps {
		views = append(views, s.enrichView(a))
	}
	return views, nil
}

func (s *Supervisor) GetAppView(appName string) (*AppRuntimeView, error) {
	a, err := s.store.GetApp(appName)
	if err != nil {
		return nil, err
	}
	v := s.enrichView(*a)
	return &v, nil
}

// ProxyHTTP forwards traffic from /live/<appName>/<subPath> to the active running version's localhost port.
func (s *Supervisor) ProxyHTTP(appName string, w http.ResponseWriter, r *http.Request, subPath string) {
	rt := s.getOrCreateRuntime(appName)
	rt.stateMu.RLock()
	state := rt.state
	port := rt.port
	ver := rt.activeVersion
	lastErr := rt.lastError
	rt.stateMu.RUnlock()

	if state != StateOnline || port <= 0 {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = fmt.Fprintf(w, `<!doctype html><html><body style="font-family:system-ui,sans-serif;padding:2rem;background:#0f172a;color:#e2e8f0">
			<h2>App %q is currently <span style="color:#f59e0b">%s</span></h2>
			<p>%s</p>
		</body></html>`, appName, strings.ToUpper(state), lastErr)
		return
	}

	targetURL, _ := url.Parse(fmt.Sprintf("http://127.0.0.1:%d", port))
	proxy := httputil.NewSingleHostReverseProxy(targetURL)
	origDirector := proxy.Director
	proxy.Director = func(req *http.Request) {
		origDirector(req)
		if !strings.HasPrefix(subPath, "/") {
			subPath = "/" + subPath
		}
		req.URL.Path = subPath
		req.URL.RawPath = ""
		req.Header.Set("X-Forwarded-Prefix", "/live/"+appName)
		req.Header.Set("X-VCS-Active-Version", strconv.Itoa(ver))
	}
	proxy.ErrorHandler = func(rw http.ResponseWriter, req *http.Request, err error) {
		rw.WriteHeader(http.StatusBadGateway)
		_, _ = fmt.Fprintf(rw, "Bad Gateway reaching %s@v%d (port %d): %v", appName, ver, port, err)
	}
	proxy.ServeHTTP(w, r)
}

func (s *Supervisor) Shutdown() {
	close(s.stopCh)
	s.mu.RLock()
	var procs []*procInstance
	for _, rt := range s.runtimes {
		rt.stateMu.RLock()
		if rt.activeProc != nil {
			procs = append(procs, rt.activeProc)
		}
		rt.stateMu.RUnlock()
	}
	s.mu.RUnlock()

	for _, p := range procs {
		p.stop()
	}
}

// syncMFRemoteToDashboard detects if the activated release is a Module Federation child app
// (contains remote.meta.json + dist/mf-manifest.json) and pushes dist/ to Dashboard Host
// so Deploy, Revert, and Forward update DashboardApp live without running docker compose.
func (s *Supervisor) syncMFRemoteToDashboard(runDir string, versionNum int, rt *appRuntime) {
	metaPath := filepath.Join(runDir, "remote.meta.json")
	distDir := filepath.Join(runDir, "dist")
	if !fileExists(metaPath) || !fileExists(filepath.Join(distDir, "mf-manifest.json")) {
		return
	}

	dashboardURL := strings.TrimRight(os.Getenv("DASHBOARD_URL"), "/")
	if dashboardURL == "" {
		dashboardURL = "http://localhost:3001"
	}

	rawMeta, err := os.ReadFile(metaPath)
	if err != nil {
		return
	}
	var payload map[string]any
	if err := json.Unmarshal(rawMeta, &payload); err != nil {
		return
	}
	payload["version"] = fmt.Sprintf("v%d", versionNum)

	type pubFile struct {
		Path string `json:"path"`
		Data string `json:"data"`
	}
	var files []pubFile
	_ = filepath.WalkDir(distDir, func(p string, d os.DirEntry, walkErr error) error {
		if walkErr != nil || d.IsDir() {
			return walkErr
		}
		rel, err := filepath.Rel(distDir, p)
		if err != nil {
			return nil
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return nil
		}
		files = append(files, pubFile{
			Path: filepath.ToSlash(rel),
			Data: base64.StdEncoding.EncodeToString(data),
		})
		return nil
	})
	if len(files) == 0 {
		return
	}
	payload["files"] = files

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return
	}

	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Post(dashboardURL+"/api/remotes/publish", "application/json", bytes.NewReader(bodyBytes))
	if err != nil {
		rt.appendLog("[mf-sync]", fmt.Sprintf("could not publish to Dashboard (%s): %v", dashboardURL, err))
		return
	}
	_ = resp.Body.Close()
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		rt.appendLog("[mf-sync]", fmt.Sprintf("auto-published v%d (%d files) to Dashboard Host (%s)", versionNum, len(files), dashboardURL))
	} else {
		rt.appendLog("[mf-sync]", fmt.Sprintf("Dashboard publish returned HTTP %d", resp.StatusCode))
	}
}
