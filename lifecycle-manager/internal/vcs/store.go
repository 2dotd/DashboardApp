package vcs

import (
	"bytes"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

var validAppNameRe = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$`)

type AppRecord struct {
	Name          string `json:"name"`
	Label         string `json:"label"`
	ActiveVersion int    `json:"activeVersion"`
	LatestVersion int    `json:"latestVersion"`
	DesiredState  string `json:"desiredState"` // "running" | "stopped"
	CanRevert     bool   `json:"canRevert"`
	RevertTarget  int    `json:"revertTarget,omitempty"`
	CanForward    bool   `json:"canForward"`
	ForwardTarget int    `json:"forwardTarget,omitempty"`
	CreatedAt     int64  `json:"createdAt"`
	UpdatedAt     int64  `json:"updatedAt"`
}

type VersionRecord struct {
	ID               int64  `json:"id"`
	AppName          string `json:"appName"`
	VersionNum       int    `json:"versionNum"`
	ParentVersionNum int    `json:"parentVersionNum"`
	Note             string `json:"note"`
	BuildStatus      string `json:"buildStatus"` // "building" | "ready" | "failed"
	BuildLog         string `json:"buildLog,omitempty"`
	BuildDurationMs  int64  `json:"buildDurationMs"`
	RunCommand       string `json:"runCommand"`
	FilesTotal       int    `json:"filesTotal"`
	FilesAdded       int    `json:"filesAdded"`
	FilesModified    int    `json:"filesModified"`
	FilesDeleted     int    `json:"filesDeleted"`
	Pinned           bool   `json:"pinned"`
	ArtifactCached   bool   `json:"artifactCached"` // true = HOT (instant switch), false = COLD (rebuilds from source)
	IsActive         bool   `json:"isActive"`
	CreatedAt        int64  `json:"createdAt"`
}

type StoredFileMeta struct {
	Path       string `json:"path"`
	Layer      string `json:"layer"`
	SHA256     string `json:"sha256"`
	Size       int64  `json:"size"`
	ChunkCount int    `json:"chunkCount"`
}

type StorageStats struct {
	TotalApps          int     `json:"totalApps"`
	TotalVersions      int     `json:"totalVersions"`
	HotArtifactLimit   int     `json:"hotArtifactLimit"`
	HotArtifactsCount  int     `json:"hotArtifactsCount"`
	ColdVersionsCount  int     `json:"coldVersionsCount"`
	LogicalFilesCount  int     `json:"logicalFilesCount"`
	LogicalRawBytes    int64   `json:"logicalRawBytes"`
	UniqueFilesCount   int     `json:"uniqueFilesCount"`
	UniqueChunksCount  int     `json:"uniqueChunksCount"`
	ExternalCASBytes   int64   `json:"externalCasBytes"`
	SQLiteMetadataBytes int64  `json:"sqliteMetadataBytes"`
	SavingsPercent     float64 `json:"savingsPercent"`
}

type GCReport struct {
	ArtifactsPruned int   `json:"artifactsPruned"`
	FilesSwept      int   `json:"filesSwept"`
	ChunksSwept     int   `json:"chunksSwept"`
	BytesReclaimed  int64 `json:"bytesReclaimed"`
}

type Store struct {
	db               *sql.DB
	dbPath           string
	blobFS           *BlobFS
	hotArtifactLimit int
	mu               sync.Mutex
}

func ValidateAppName(name string) error {
	if !validAppNameRe.MatchString(name) {
		return fmt.Errorf("invalid app name %q: use letters, digits, hyphens, or underscores", name)
	}
	return nil
}

func OpenStore(dbPath string, blobsDir string, hotArtifactLimit int) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, err
	}
	if hotArtifactLimit <= 0 {
		hotArtifactLimit = 5
	}
	blobFS, err := NewBlobFS(blobsDir)
	if err != nil {
		return nil, fmt.Errorf("init external CAS: %w", err)
	}

	dsn := fmt.Sprintf("file:%s?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)", filepath.ToSlash(dbPath))
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		blobFS.Close()
		return nil, err
	}
	db.SetMaxOpenConns(1)

	s := &Store{
		db:               db,
		dbPath:           dbPath,
		blobFS:           blobFS,
		hotArtifactLimit: hotArtifactLimit,
	}
	if err := s.initSchema(); err != nil {
		_ = db.Close()
		blobFS.Close()
		return nil, err
	}
	return s, nil
}

func (s *Store) Close() error {
	if s.blobFS != nil {
		s.blobFS.Close()
	}
	return s.db.Close()
}

func (s *Store) SetHotArtifactLimit(n int) {
	if n <= 0 {
		n = 1
	}
	s.mu.Lock()
	s.hotArtifactLimit = n
	s.mu.Unlock()
}

func (s *Store) HotArtifactLimit() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.hotArtifactLimit
}

func (s *Store) initSchema() error {
	// Detect legacy v1 schema (which stored blobs inline with column version_files.blob_sha256)
	// and cleanly reset to the v2 metadata-only + External CAS schema.
	var hasLegacyBlobCol bool
	if rows, err := s.db.Query(`PRAGMA table_info(version_files)`); err == nil {
		for rows.Next() {
			var cid int
			var name, ctype string
			var notnull, pk int
			var dflt sql.NullString
			if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err == nil && name == "blob_sha256" {
				hasLegacyBlobCol = true
			}
		}
		rows.Close()
	}
	if hasLegacyBlobCol {
		_, err := s.db.Exec(`
			PRAGMA foreign_keys = OFF;
			DROP TABLE IF EXISTS version_changes;
			DROP TABLE IF EXISTS version_files;
			DROP TABLE IF EXISTS blobs;
			DROP TABLE IF EXISTS versions;
			DROP TABLE IF EXISTS apps;
			PRAGMA foreign_keys = ON;
		`)
		if err != nil {
			return fmt.Errorf("reset legacy v1 schema: %w", err)
		}
	}

	schema := `
	CREATE TABLE IF NOT EXISTS apps (
		name TEXT PRIMARY KEY,
		label TEXT NOT NULL,
		active_version INTEGER NOT NULL DEFAULT 0,
		latest_version INTEGER NOT NULL DEFAULT 0,
		desired_state TEXT NOT NULL DEFAULT 'running',
		created_at INTEGER NOT NULL,
		updated_at INTEGER NOT NULL
	);

	CREATE TABLE IF NOT EXISTS versions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		app_name TEXT NOT NULL,
		version_num INTEGER NOT NULL,
		parent_version_num INTEGER NOT NULL DEFAULT 0,
		note TEXT NOT NULL DEFAULT '',
		build_status TEXT NOT NULL DEFAULT 'building',
		build_log TEXT NOT NULL DEFAULT '',
		build_duration_ms INTEGER NOT NULL DEFAULT 0,
		run_command TEXT NOT NULL DEFAULT '',
		files_total INTEGER NOT NULL DEFAULT 0,
		files_added INTEGER NOT NULL DEFAULT 0,
		files_modified INTEGER NOT NULL DEFAULT 0,
		files_deleted INTEGER NOT NULL DEFAULT 0,
		pinned INTEGER NOT NULL DEFAULT 0,
		artifact_cached INTEGER NOT NULL DEFAULT 0,
		created_at INTEGER NOT NULL,
		UNIQUE(app_name, version_num),
		FOREIGN KEY(app_name) REFERENCES apps(name) ON DELETE CASCADE
	);

	-- Metadata-only file recipe table (actual compressed bytes live in External CAS blobs/)
	CREATE TABLE IF NOT EXISTS files (
		file_sha256 TEXT PRIMARY KEY,
		size_raw INTEGER NOT NULL,
		chunk_count INTEGER NOT NULL
	);

	-- Metadata-only FastCDC chunk registry pointing to blobs/<aa>/<bb>/<chunk_sha256>.zst
	CREATE TABLE IF NOT EXISTS chunks (
		chunk_sha256 TEXT PRIMARY KEY,
		size_raw INTEGER NOT NULL,
		size_stored INTEGER NOT NULL
	);

	CREATE TABLE IF NOT EXISTS file_chunks (
		file_sha256 TEXT NOT NULL,
		chunk_index INTEGER NOT NULL,
		chunk_sha256 TEXT NOT NULL,
		size_raw INTEGER NOT NULL,
		PRIMARY KEY(file_sha256, chunk_index),
		FOREIGN KEY(file_sha256) REFERENCES files(file_sha256) ON DELETE CASCADE,
		FOREIGN KEY(chunk_sha256) REFERENCES chunks(chunk_sha256)
	);

	CREATE TABLE IF NOT EXISTS version_files (
		version_id INTEGER NOT NULL,
		layer TEXT NOT NULL,
		path TEXT NOT NULL,
		file_sha256 TEXT NOT NULL,
		size_raw INTEGER NOT NULL,
		PRIMARY KEY(version_id, layer, path),
		FOREIGN KEY(version_id) REFERENCES versions(id) ON DELETE CASCADE,
		FOREIGN KEY(file_sha256) REFERENCES files(file_sha256)
	);

	CREATE TABLE IF NOT EXISTS version_changes (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		version_id INTEGER NOT NULL,
		path TEXT NOT NULL,
		change_type TEXT NOT NULL,
		old_sha256 TEXT NOT NULL DEFAULT '',
		new_sha256 TEXT NOT NULL DEFAULT '',
		lines_added INTEGER NOT NULL DEFAULT 0,
		lines_removed INTEGER NOT NULL DEFAULT 0,
		diff_patch TEXT NOT NULL DEFAULT '',
		FOREIGN KEY(version_id) REFERENCES versions(id) ON DELETE CASCADE
	);

	CREATE INDEX IF NOT EXISTS idx_versions_app ON versions(app_name, version_num);
	CREATE INDEX IF NOT EXISTS idx_changes_version ON version_changes(version_id);
	CREATE INDEX IF NOT EXISTS idx_vf_file ON version_files(file_sha256);
	CREATE INDEX IF NOT EXISTS idx_fc_chunk ON file_chunks(chunk_sha256);
	`
	_, err := s.db.Exec(schema)
	return err
}

func shouldIgnorePath(rel string) bool {
	parts := strings.Split(rel, "/")
	for _, p := range parts {
		switch p {
		case ".git", "node_modules", ".vcs_bin", "__pycache__", ".venv", ".cache", ".rsbuild", ".DS_Store", "Thumbs.db":
			return true
		}
	}
	return false
}

// NormalizeUploadedFiles cleans slashes, filters ignored paths, and strips a single common root folder
// (such as browser webkitRelativePath: "my-folder-v1/main.go" -> "main.go").
func NormalizeUploadedFiles(raw map[string][]byte) (map[string][]byte, error) {
	cleaned := make(map[string][]byte, len(raw))
	for k, v := range raw {
		p := strings.ReplaceAll(strings.TrimSpace(k), "\\", "/")
		p = strings.TrimLeft(p, "/")
		p = path.Clean(p)
		if p == "." || p == "" || strings.HasPrefix(p, "../") || strings.Contains(p, "/../") {
			continue
		}
		if shouldIgnorePath(p) {
			continue
		}
		cleaned[p] = v
	}
	if len(cleaned) == 0 {
		return nil, errors.New("no valid code files found in upload")
	}

	commonRoot := ""
	allUnderOneDir := true
	for p := range cleaned {
		idx := strings.IndexByte(p, '/')
		if idx <= 0 {
			allUnderOneDir = false
			break
		}
		top := p[:idx]
		if commonRoot == "" {
			commonRoot = top
		} else if commonRoot != top {
			allUnderOneDir = false
			break
		}
	}

	if allUnderOneDir && commonRoot != "" {
		switch commonRoot {
		case "src", "internal", "cmd", "pkg", "server", "public", "static", "templates", "assets":
			return cleaned, nil
		}
		stripped := make(map[string][]byte, len(cleaned))
		prefix := commonRoot + "/"
		for p, data := range cleaned {
			stripped[strings.TrimPrefix(p, prefix)] = data
		}
		return stripped, nil
	}
	return cleaned, nil
}

func hashSHA256(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// upsertFileTx deduplicates at the file level first, then splits large files using FastCDC
// and writes only unseen Zstd-compressed chunks to the External CAS filesystem.
func (s *Store) upsertFileTx(tx *sql.Tx, fileSHA string, raw []byte) error {
	var exists int
	err := tx.QueryRow(`SELECT 1 FROM files WHERE file_sha256 = ?`, fileSHA).Scan(&exists)
	if err == nil {
		return nil // O(1) whole-file deduplication hit!
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return err
	}

	chunks := SplitFastCDC(raw)
	if _, err := tx.Exec(
		`INSERT INTO files (file_sha256, size_raw, chunk_count) VALUES (?, ?, ?)`,
		fileSHA, len(raw), len(chunks),
	); err != nil {
		return err
	}

	for _, ch := range chunks {
		var chunkExists int
		err := tx.QueryRow(`SELECT 1 FROM chunks WHERE chunk_sha256 = ?`, ch.SHA256).Scan(&chunkExists)
		if errors.Is(err, sql.ErrNoRows) {
			storedBytes, _, putErr := s.blobFS.Put(ch.SHA256, ch.Data)
			if putErr != nil {
				return fmt.Errorf("write external CAS chunk: %w", putErr)
			}
			if _, err := tx.Exec(
				`INSERT INTO chunks (chunk_sha256, size_raw, size_stored) VALUES (?, ?, ?)`,
				ch.SHA256, len(ch.Data), storedBytes,
			); err != nil {
				return err
			}
		} else if err != nil {
			return err
		}

		if _, err := tx.Exec(
			`INSERT INTO file_chunks (file_sha256, chunk_index, chunk_sha256, size_raw) VALUES (?, ?, ?, ?)`,
			fileSHA, ch.Index, ch.SHA256, len(ch.Data),
		); err != nil {
			return err
		}
	}
	return nil
}

func (s *Store) readFileContent(q interface {
	Query(query string, args ...any) (*sql.Rows, error)
}, fileSHA string) ([]byte, error) {
	rows, err := q.Query(
		`SELECT chunk_sha256 FROM file_chunks WHERE file_sha256 = ? ORDER BY chunk_index ASC`,
		fileSHA,
	)
	if err != nil {
		return nil, err
	}
	var chunkSHAs []string
	for rows.Next() {
		var csha string
		if err := rows.Scan(&csha); err != nil {
			rows.Close()
			return nil, err
		}
		chunkSHAs = append(chunkSHAs, csha)
	}
	rows.Close()

	if len(chunkSHAs) == 0 {
		return nil, fmt.Errorf("file %s not found in CAS metadata", fileSHA)
	}

	var out bytes.Buffer
	for _, csha := range chunkSHAs {
		chunkBytes, err := s.blobFS.Get(csha)
		if err != nil {
			return nil, err
		}
		out.Write(chunkBytes)
	}
	return out.Bytes(), nil
}

// CreateVersionFromFiles stores a new version (+1) in metadata-only SQLite + External CAS,
// deduplicating via FastCDC + Zstd and storing unified line diffs against the parent version.
func (s *Store) CreateVersionFromFiles(appName, label, note string, rawFiles map[string][]byte) (*VersionRecord, error) {
	if err := ValidateAppName(appName); err != nil {
		return nil, err
	}
	files, err := NormalizeUploadedFiles(rawFiles)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(label) == "" {
		label = appName
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback() }()

	now := time.Now().UnixMilli()

	var activeVer, latestVer int
	err = tx.QueryRow(`SELECT active_version, latest_version FROM apps WHERE name = ?`, appName).Scan(&activeVer, &latestVer)
	if errors.Is(err, sql.ErrNoRows) {
		_, err = tx.Exec(
			`INSERT INTO apps (name, label, active_version, latest_version, desired_state, created_at, updated_at)
			 VALUES (?, ?, 0, 0, 'running', ?, ?)`,
			appName, label, now, now,
		)
		if err != nil {
			return nil, err
		}
		activeVer, latestVer = 0, 0
	} else if err != nil {
		return nil, err
	}

	parentVer := activeVer
	if parentVer == 0 {
		parentVer = latestVer
	}
	newVerNum := latestVer + 1

	oldSHAs := make(map[string]string)
	if parentVer > 0 {
		var parentID int64
		err := tx.QueryRow(`SELECT id FROM versions WHERE app_name = ? AND version_num = ?`, appName, parentVer).Scan(&parentID)
		if err == nil {
			rows, err := tx.Query(`SELECT path, file_sha256 FROM version_files WHERE version_id = ? AND layer = 'source'`, parentID)
			if err != nil {
				return nil, err
			}
			for rows.Next() {
				var p, sha string
				if err := rows.Scan(&p, &sha); err != nil {
					rows.Close()
					return nil, err
				}
				oldSHAs[p] = sha
			}
			rows.Close()
		}
	}

	newSHAs := make(map[string]string, len(files))
	pathSet := make(map[string]struct{}, len(files)+len(oldSHAs))
	for p, data := range files {
		sha := hashSHA256(data)
		newSHAs[p] = sha
		pathSet[p] = struct{}{}
		if err := s.upsertFileTx(tx, sha, data); err != nil {
			return nil, fmt.Errorf("store file %s: %w", p, err)
		}
	}
	for p := range oldSHAs {
		pathSet[p] = struct{}{}
	}

	sortedPaths := make([]string, 0, len(pathSet))
	for p := range pathSet {
		sortedPaths = append(sortedPaths, p)
	}
	sort.Strings(sortedPaths)

	var changes []FileChange
	addedCount, modCount, delCount := 0, 0, 0

	for _, p := range sortedPaths {
		oldSHA, inOld := oldSHAs[p]
		newSHA, inNew := newSHAs[p]

		switch {
		case !inOld && inNew:
			addedCount++
			changes = append(changes, ComputeFileChange(p, ChangeAdded, "", newSHA, nil, files[p]))
		case inOld && !inNew:
			delCount++
			oldData, _ := s.readFileContent(tx, oldSHA)
			changes = append(changes, ComputeFileChange(p, ChangeDeleted, oldSHA, "", oldData, nil))
		case inOld && inNew && oldSHA != newSHA:
			modCount++
			oldData, _ := s.readFileContent(tx, oldSHA)
			changes = append(changes, ComputeFileChange(p, ChangeModified, oldSHA, newSHA, oldData, files[p]))
		}
	}

	if strings.TrimSpace(note) == "" {
		if parentVer == 0 {
			note = fmt.Sprintf("Initial upload (%d files)", len(files))
		} else {
			note = fmt.Sprintf("Update from v%d (+%d ~%d -%d files)", parentVer, addedCount, modCount, delCount)
		}
	}

	res, err := tx.Exec(
		`INSERT INTO versions (
			app_name, version_num, parent_version_num, note, build_status,
			files_total, files_added, files_modified, files_deleted, pinned, artifact_cached, created_at
		) VALUES (?, ?, ?, ?, 'building', ?, ?, ?, ?, 0, 0, ?)`,
		appName, newVerNum, parentVer, note,
		len(files), addedCount, modCount, delCount, now,
	)
	if err != nil {
		return nil, err
	}
	versionID, err := res.LastInsertId()
	if err != nil {
		return nil, err
	}

	for _, p := range sortedPaths {
		sha, ok := newSHAs[p]
		if !ok {
			continue
		}
		_, err := tx.Exec(
			`INSERT INTO version_files (version_id, layer, path, file_sha256, size_raw) VALUES (?, 'source', ?, ?, ?)`,
			versionID, p, sha, len(files[p]),
		)
		if err != nil {
			return nil, err
		}
	}

	for _, ch := range changes {
		_, err := tx.Exec(
			`INSERT INTO version_changes (
				version_id, path, change_type, old_sha256, new_sha256,
				lines_added, lines_removed, diff_patch
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
			versionID, ch.Path, string(ch.ChangeType), ch.OldSHA256, ch.NewSHA256,
			ch.LinesAdded, ch.LinesRemoved, ch.DiffPatch,
		)
		if err != nil {
			return nil, err
		}
	}

	_, err = tx.Exec(
		`UPDATE apps SET label = ?, latest_version = ?, updated_at = ? WHERE name = ?`,
		label, newVerNum, now, appName,
	)
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return &VersionRecord{
		ID:               versionID,
		AppName:          appName,
		VersionNum:       newVerNum,
		ParentVersionNum: parentVer,
		Note:             note,
		BuildStatus:      "building",
		FilesTotal:       len(files),
		FilesAdded:       addedCount,
		FilesModified:    modCount,
		FilesDeleted:     delCount,
		CreatedAt:        now,
	}, nil
}

// SaveBuildResult records build status and stores compiled artifacts in External CAS (FastCDC + Zstd).
func (s *Store) SaveBuildResult(appName string, versionNum int, ok bool, runCmd string, buildLog string, durationMs int64, artifacts map[string][]byte) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()

	var versionID int64
	if err := tx.QueryRow(`SELECT id FROM versions WHERE app_name = ? AND version_num = ?`, appName, versionNum).Scan(&versionID); err != nil {
		return err
	}

	status := "failed"
	artifactCached := 0
	if ok {
		status = "ready"
		if len(artifacts) > 0 {
			artifactCached = 1
		}
	}

	_, err = tx.Exec(
		`UPDATE versions SET build_status = ?, run_command = ?, build_log = ?, build_duration_ms = ?, artifact_cached = ? WHERE id = ?`,
		status, runCmd, buildLog, durationMs, artifactCached, versionID,
	)
	if err != nil {
		return err
	}

	if ok && len(artifacts) > 0 {
		for p, data := range artifacts {
			cleanPath := strings.TrimLeft(filepath.ToSlash(p), "/")
			sha := hashSHA256(data)
			if err := s.upsertFileTx(tx, sha, data); err != nil {
				return err
			}
			_, err := tx.Exec(
				`INSERT OR REPLACE INTO version_files (version_id, layer, path, file_sha256, size_raw)
				 VALUES (?, 'artifact', ?, ?, ?)`,
				versionID, cleanPath, sha, len(data),
			)
			if err != nil {
				return err
			}
		}
	}

	return tx.Commit()
}

func (s *Store) SetVersionPinned(appName string, versionNum int, pinned bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	val := 0
	if pinned {
		val = 1
	}
	res, err := s.db.Exec(
		`UPDATE versions SET pinned = ? WHERE app_name = ? AND version_num = ?`,
		val, appName, versionNum,
	)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("version %s@v%d not found", appName, versionNum)
	}
	return nil
}

// PruneColdArtifactsAndGC implements:
//  1. Hot/Cold Artifact Retention: Keeps compiled artifacts ONLY for active_version, pinned versions,
//     and the newest HotArtifactLimit 'ready' versions per app. Source layer is NEVER pruned.
//  2. Mark-and-Sweep GC: Deletes unreferenced file recipes and removes orphaned Zstd chunks from disk.
func (s *Store) PruneColdArtifactsAndGC() (GCReport, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var report GCReport
	tx, err := s.db.Begin()
	if err != nil {
		return report, err
	}
	defer func() { _ = tx.Rollback() }()

	// Step 1: Identify & prune cold artifact layers per app
	appRows, err := tx.Query(`SELECT name, active_version FROM apps`)
	if err != nil {
		return report, err
	}
	type appPair struct {
		name      string
		activeVer int
	}
	var apps []appPair
	for appRows.Next() {
		var ap appPair
		if err := appRows.Scan(&ap.name, &ap.activeVer); err != nil {
			appRows.Close()
			return report, err
		}
		apps = append(apps, ap)
	}
	appRows.Close()

	for _, ap := range apps {
		rows, err := tx.Query(
			`SELECT id, version_num, pinned, artifact_cached
			 FROM versions
			 WHERE app_name = ? AND build_status = 'ready'
			 ORDER BY version_num DESC`,
			ap.name,
		)
		if err != nil {
			return report, err
		}
		type verMeta struct {
			id             int64
			versionNum     int
			pinned         bool
			artifactCached bool
		}
		var readyVers []verMeta
		for rows.Next() {
			var vm verMeta
			var pinInt, cacheInt int
			if err := rows.Scan(&vm.id, &vm.versionNum, &pinInt, &cacheInt); err != nil {
				rows.Close()
				return report, err
			}
			vm.pinned = pinInt != 0
			vm.artifactCached = cacheInt != 0
			readyVers = append(readyVers, vm)
		}
		rows.Close()

		hotKept := 0
		for _, vm := range readyVers {
			keep := false
			if vm.versionNum == ap.activeVer || vm.pinned {
				keep = true
			}
			if hotKept < s.hotArtifactLimit {
				keep = true
				hotKept++
			}
			if !keep && vm.artifactCached {
				if _, err := tx.Exec(`DELETE FROM version_files WHERE version_id = ? AND layer = 'artifact'`, vm.id); err != nil {
					return report, err
				}
				if _, err := tx.Exec(`UPDATE versions SET artifact_cached = 0 WHERE id = ?`, vm.id); err != nil {
					return report, err
				}
				report.ArtifactsPruned++
			}
		}
	}

	// Step 2: Mark-and-Sweep unreferenced file recipes (cascades file_chunks)
	resFiles, err := tx.Exec(
		`DELETE FROM files WHERE file_sha256 NOT IN (SELECT DISTINCT file_sha256 FROM version_files)`,
	)
	if err != nil {
		return report, err
	}
	sweptFiles, _ := resFiles.RowsAffected()
	report.FilesSwept = int(sweptFiles)

	// Step 3: Collect and sweep unreferenced chunks in SQLite + External CAS disk
	orphanRows, err := tx.Query(
		`SELECT chunk_sha256, size_stored FROM chunks
		 WHERE chunk_sha256 NOT IN (SELECT DISTINCT chunk_sha256 FROM file_chunks)`,
	)
	if err != nil {
		return report, err
	}
	type orphanChunk struct {
		sha        string
		sizeStored int64
	}
	var orphans []orphanChunk
	for orphanRows.Next() {
		var oc orphanChunk
		if err := orphanRows.Scan(&oc.sha, &oc.sizeStored); err != nil {
			orphanRows.Close()
			return report, err
		}
		orphans = append(orphans, oc)
	}
	orphanRows.Close()

	for _, oc := range orphans {
		if _, err := tx.Exec(`DELETE FROM chunks WHERE chunk_sha256 = ?`, oc.sha); err != nil {
			return report, err
		}
	}

	if err := tx.Commit(); err != nil {
		return report, err
	}

	// Remove orphaned Zstd files from External CAS disk only AFTER SQLite commit succeeds.
	for _, oc := range orphans {
		if err := s.blobFS.Delete(oc.sha); err == nil {
			report.ChunksSwept++
			report.BytesReclaimed += oc.sizeStored
		}
	}

	return report, nil
}

func (s *Store) SetActiveVersion(appName string, versionNum int, desiredState string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	_, err := s.db.Exec(
		`UPDATE apps SET active_version = ?, desired_state = ?, updated_at = ? WHERE name = ?`,
		versionNum, desiredState, time.Now().UnixMilli(), appName,
	)
	return err
}

func (s *Store) SetDesiredState(appName string, desiredState string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	_, err := s.db.Exec(
		`UPDATE apps SET desired_state = ?, updated_at = ? WHERE name = ?`,
		desiredState, time.Now().UnixMilli(), appName,
	)
	return err
}

func (s *Store) populateStepTargets(app *AppRecord) {
	if app.ActiveVersion <= 0 {
		return
	}
	var prev int
	if err := s.db.QueryRow(
		`SELECT version_num FROM versions
		 WHERE app_name = ? AND build_status = 'ready' AND version_num < ?
		 ORDER BY version_num DESC LIMIT 1`,
		app.Name, app.ActiveVersion,
	).Scan(&prev); err == nil && prev > 0 {
		app.CanRevert = true
		app.RevertTarget = prev
	}

	var next int
	if err := s.db.QueryRow(
		`SELECT version_num FROM versions
		 WHERE app_name = ? AND build_status = 'ready' AND version_num > ?
		 ORDER BY version_num ASC LIMIT 1`,
		app.Name, app.ActiveVersion,
	).Scan(&next); err == nil && next > 0 {
		app.CanForward = true
		app.ForwardTarget = next
	}
}

func (s *Store) GetApp(appName string) (*AppRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var a AppRecord
	err := s.db.QueryRow(
		`SELECT name, label, active_version, latest_version, desired_state, created_at, updated_at
		 FROM apps WHERE name = ?`,
		appName,
	).Scan(&a.Name, &a.Label, &a.ActiveVersion, &a.LatestVersion, &a.DesiredState, &a.CreatedAt, &a.UpdatedAt)
	if err != nil {
		return nil, err
	}
	s.populateStepTargets(&a)
	return &a, nil
}

func (s *Store) ListApps() ([]AppRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	rows, err := s.db.Query(
		`SELECT name, label, active_version, latest_version, desired_state, created_at, updated_at
		 FROM apps ORDER BY updated_at DESC, name ASC`,
	)
	if err != nil {
		return nil, err
	}
	var apps []AppRecord
	for rows.Next() {
		var a AppRecord
		if err := rows.Scan(&a.Name, &a.Label, &a.ActiveVersion, &a.LatestVersion, &a.DesiredState, &a.CreatedAt, &a.UpdatedAt); err != nil {
			rows.Close()
			return nil, err
		}
		apps = append(apps, a)
	}
	rows.Close()

	for i := range apps {
		s.populateStepTargets(&apps[i])
	}
	return apps, nil
}

func (s *Store) GetVersion(appName string, versionNum int) (*VersionRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var activeVer int
	_ = s.db.QueryRow(`SELECT active_version FROM apps WHERE name = ?`, appName).Scan(&activeVer)

	var v VersionRecord
	var pinInt, cacheInt int
	err := s.db.QueryRow(
		`SELECT id, app_name, version_num, parent_version_num, note, build_status, build_log,
		        build_duration_ms, run_command, files_total, files_added, files_modified, files_deleted,
		        pinned, artifact_cached, created_at
		 FROM versions WHERE app_name = ? AND version_num = ?`,
		appName, versionNum,
	).Scan(
		&v.ID, &v.AppName, &v.VersionNum, &v.ParentVersionNum, &v.Note, &v.BuildStatus, &v.BuildLog,
		&v.BuildDurationMs, &v.RunCommand, &v.FilesTotal, &v.FilesAdded, &v.FilesModified, &v.FilesDeleted,
		&pinInt, &cacheInt, &v.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	v.Pinned = pinInt != 0
	v.ArtifactCached = cacheInt != 0
	v.IsActive = v.VersionNum == activeVer
	return &v, nil
}

func (s *Store) ListVersions(appName string) ([]VersionRecord, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var activeVer int
	_ = s.db.QueryRow(`SELECT active_version FROM apps WHERE name = ?`, appName).Scan(&activeVer)

	rows, err := s.db.Query(
		`SELECT id, app_name, version_num, parent_version_num, note, build_status, build_log,
		        build_duration_ms, run_command, files_total, files_added, files_modified, files_deleted,
		        pinned, artifact_cached, created_at
		 FROM versions WHERE app_name = ? ORDER BY version_num DESC`,
		appName,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []VersionRecord
	for rows.Next() {
		var v VersionRecord
		var pinInt, cacheInt int
		if err := rows.Scan(
			&v.ID, &v.AppName, &v.VersionNum, &v.ParentVersionNum, &v.Note, &v.BuildStatus, &v.BuildLog,
			&v.BuildDurationMs, &v.RunCommand, &v.FilesTotal, &v.FilesAdded, &v.FilesModified, &v.FilesDeleted,
			&pinInt, &cacheInt, &v.CreatedAt,
		); err != nil {
			return nil, err
		}
		v.Pinned = pinInt != 0
		v.ArtifactCached = cacheInt != 0
		v.IsActive = v.VersionNum == activeVer
		list = append(list, v)
	}
	return list, nil
}

func (s *Store) ResolveStepVersion(appName string, direction int) (*VersionRecord, error) {
	app, err := s.GetApp(appName)
	if err != nil {
		return nil, err
	}
	if direction < 0 {
		if !app.CanRevert {
			return nil, fmt.Errorf("no earlier ready version to revert to (currently at v%d)", app.ActiveVersion)
		}
		return s.GetVersion(appName, app.RevertTarget)
	}
	if !app.CanForward {
		return nil, fmt.Errorf("no newer ready version to move forward to (currently at v%d)", app.ActiveVersion)
	}
	return s.GetVersion(appName, app.ForwardTarget)
}

func (s *Store) GetVersionChanges(appName string, versionNum int) ([]FileChange, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var versionID int64
	if err := s.db.QueryRow(`SELECT id FROM versions WHERE app_name = ? AND version_num = ?`, appName, versionNum).Scan(&versionID); err != nil {
		return nil, err
	}

	rows, err := s.db.Query(
		`SELECT path, change_type, old_sha256, new_sha256, lines_added, lines_removed, diff_patch
		 FROM version_changes WHERE version_id = ? ORDER BY path ASC`,
		versionID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var out []FileChange
	for rows.Next() {
		var c FileChange
		var ct string
		if err := rows.Scan(&c.Path, &ct, &c.OldSHA256, &c.NewSHA256, &c.LinesAdded, &c.LinesRemoved, &c.DiffPatch); err != nil {
			return nil, err
		}
		c.ChangeType = ChangeType(ct)
		out = append(out, c)
	}
	return out, nil
}

func (s *Store) ListVersionFiles(appName string, versionNum int) ([]StoredFileMeta, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var versionID int64
	if err := s.db.QueryRow(`SELECT id FROM versions WHERE app_name = ? AND version_num = ?`, appName, versionNum).Scan(&versionID); err != nil {
		return nil, err
	}

	rows, err := s.db.Query(
		`SELECT vf.path, vf.layer, vf.file_sha256, vf.size_raw, COALESCE(f.chunk_count, 1)
		 FROM version_files vf
		 LEFT JOIN files f ON f.file_sha256 = vf.file_sha256
		 WHERE vf.version_id = ?
		 ORDER BY vf.layer DESC, vf.path ASC`,
		versionID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var files []StoredFileMeta
	for rows.Next() {
		var f StoredFileMeta
		if err := rows.Scan(&f.Path, &f.Layer, &f.SHA256, &f.Size, &f.ChunkCount); err != nil {
			return nil, err
		}
		files = append(files, f)
	}
	return files, nil
}

func (s *Store) ReadVersionFile(appName string, versionNum int, filePath string) ([]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	var sha string
	err := s.db.QueryRow(
		`SELECT vf.file_sha256
		 FROM version_files vf
		 JOIN versions v ON v.id = vf.version_id
		 WHERE v.app_name = ? AND v.version_num = ? AND vf.layer = 'source' AND vf.path = ?`,
		appName, versionNum, filePath,
	).Scan(&sha)
	if err != nil {
		return nil, err
	}
	return s.readFileContent(s.db, sha)
}

// MaterializeVersion reconstructs a version from External CAS chunks onto disk.
func (s *Store) MaterializeVersion(appName string, versionNum int, destDir string, includeArtifacts bool) (*VersionRecord, bool, error) {
	ver, err := s.GetVersion(appName, versionNum)
	if err != nil {
		return nil, false, err
	}

	s.mu.Lock()
	type ref struct {
		layer string
		path  string
		sha   string
	}
	rows, err := s.db.Query(
		`SELECT layer, path, file_sha256 FROM version_files WHERE version_id = ? ORDER BY layer DESC`,
		ver.ID,
	)
	if err != nil {
		s.mu.Unlock()
		return nil, false, err
	}
	var refs []ref
	for rows.Next() {
		var r ref
		if err := rows.Scan(&r.layer, &r.path, &r.sha); err != nil {
			rows.Close()
			s.mu.Unlock()
			return nil, false, err
		}
		if r.layer == "artifact" && !includeArtifacts {
			continue
		}
		refs = append(refs, r)
	}
	rows.Close()

	type entry struct {
		layer string
		path  string
		data  []byte
	}
	entries := make([]entry, 0, len(refs))
	hasArtifacts := false
	for _, r := range refs {
		if r.layer == "artifact" {
			hasArtifacts = true
		}
		data, err := s.readFileContent(s.db, r.sha)
		if err != nil {
			s.mu.Unlock()
			return nil, false, err
		}
		entries = append(entries, entry{layer: r.layer, path: r.path, data: data})
	}
	s.mu.Unlock()

	_ = os.RemoveAll(destDir)
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return nil, false, err
	}

	for _, layer := range []string{"source", "artifact"} {
		for _, e := range entries {
			if e.layer != layer {
				continue
			}
			abs := filepath.Join(destDir, filepath.FromSlash(e.path))
			if !strings.HasPrefix(abs, filepath.Clean(destDir)+string(os.PathSeparator)) {
				continue
			}
			if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
				return nil, false, err
			}
			mode := os.FileMode(0o644)
			if e.layer == "artifact" || strings.HasSuffix(e.path, ".exe") || strings.HasSuffix(e.path, ".sh") {
				mode = 0o755
			}
			if err := os.WriteFile(abs, e.data, mode); err != nil {
				return nil, false, err
			}
		}
	}
	return ver, hasArtifacts, nil
}

func (s *Store) GetStorageStats() (StorageStats, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	st := StorageStats{HotArtifactLimit: s.hotArtifactLimit}
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM apps`).Scan(&st.TotalApps)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM versions`).Scan(&st.TotalVersions)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM versions WHERE build_status = 'ready' AND artifact_cached = 1`).Scan(&st.HotArtifactsCount)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM versions WHERE build_status = 'ready' AND artifact_cached = 0`).Scan(&st.ColdVersionsCount)
	_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(size_raw), 0) FROM version_files`).Scan(&st.LogicalFilesCount, &st.LogicalRawBytes)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM files`).Scan(&st.UniqueFilesCount)
	_ = s.db.QueryRow(`SELECT COUNT(*), COALESCE(SUM(size_stored), 0) FROM chunks`).Scan(&st.UniqueChunksCount, &st.ExternalCASBytes)

	if fi, err := os.Stat(s.dbPath); err == nil {
		st.SQLiteMetadataBytes = fi.Size()
	}
	if st.LogicalRawBytes > 0 {
		saved := float64(st.LogicalRawBytes-st.ExternalCASBytes) / float64(st.LogicalRawBytes) * 100.0
		if saved < 0 {
			saved = 0
		}
		st.SavingsPercent = saved
	}
	return st, nil
}
