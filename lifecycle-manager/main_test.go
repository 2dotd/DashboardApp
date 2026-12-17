package main

import (
	"bytes"
	"encoding/json"
	"io"
	"math/rand"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"vcs-lifecycle-demo/internal/lifecycle"
	"vcs-lifecycle-demo/internal/server"
	"vcs-lifecycle-demo/internal/vcs"
)

func uploadFolderMultipart(t *testing.T, baseURL, appName, label, note, folderDir string) map[string]any {
	t.Helper()

	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	_ = mw.WriteField("appName", appName)
	_ = mw.WriteField("label", label)
	_ = mw.WriteField("note", note)

	outerName := filepath.Base(folderDir)
	err := filepath.WalkDir(folderDir, func(p string, d os.DirEntry, walkErr error) error {
		if walkErr != nil || d.IsDir() {
			return walkErr
		}
		rel, err := filepath.Rel(folderDir, p)
		if err != nil {
			return err
		}
		webkitPath := outerName + "/" + filepath.ToSlash(rel)
		_ = mw.WriteField("paths", webkitPath)

		fw, err := mw.CreateFormFile("files", filepath.Base(p))
		if err != nil {
			return err
		}
		raw, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		_, err = fw.Write(raw)
		return err
	})
	if err != nil {
		t.Fatalf("walk folder %s: %v", folderDir, err)
	}
	_ = mw.Close()

	req, err := http.NewRequest(http.MethodPost, baseURL+"/api/apps/upload", &body)
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", mw.FormDataContentType())

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("upload POST failed: %v", err)
	}
	defer resp.Body.Close()
	rawResp, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("upload expected 200, got %d: %s", resp.StatusCode, string(rawResp))
	}

	var out map[string]any
	if err := json.Unmarshal(rawResp, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func postJSON(t *testing.T, url string, payload string) map[string]any {
	t.Helper()
	var r io.Reader
	if payload != "" {
		r = strings.NewReader(payload)
	}
	resp, err := http.Post(url, "application/json", r)
	if err != nil {
		t.Fatalf("POST %s: %v", url, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("POST %s expected 200, got %d: %s", url, resp.StatusCode, string(raw))
	}
	var out map[string]any
	_ = json.Unmarshal(raw, &out)
	return out
}

func getText(t *testing.T, url string, expectedStatus int) string {
	t.Helper()
	resp, err := http.Get(url)
	if err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != expectedStatus {
		t.Fatalf("GET %s expected %d, got %d: %s", url, expectedStatus, resp.StatusCode, string(raw))
	}
	return string(raw)
}

func TestEndToEndVCSUploadBuildRunRevertForward(t *testing.T) {
	tmpData := t.TempDir()
	dbPath := filepath.Join(tmpData, "test_vcs.db")
	blobsDir := filepath.Join(tmpData, "blobs")

	store, err := vcs.OpenStore(dbPath, blobsDir, 5)
	if err != nil {
		t.Fatalf("OpenStore: %v", err)
	}
	defer store.Close()

	sup, err := lifecycle.NewSupervisor(store, tmpData)
	if err != nil {
		t.Fatalf("NewSupervisor: %v", err)
	}
	defer sup.Shutdown()

	srv := server.NewServer(store, sup, "examples")
	ts := httptest.NewServer(srv)
	defer ts.Close()

	// 1. Upload v1 folder -> compiles & runs v1
	resV1 := uploadFolderMultipart(t, ts.URL, "order-service", "Order Service", "v1 initial", filepath.Join("examples", "01-order-service-v1"))
	ver1 := resV1["version"].(map[string]any)
	if int(ver1["versionNum"].(float64)) != 1 {
		t.Fatalf("expected version 1, got %v", ver1["versionNum"])
	}
	health1 := getText(t, ts.URL+"/live/order-service/health", http.StatusOK)
	if !strings.Contains(health1, `"release":"1.0"`) {
		t.Fatalf("expected live release 1.0, got %s", health1)
	}

	// 2. Upload v2 folder -> bumps to v2, stores changes, swaps running binary to v2
	resV2 := uploadFolderMultipart(t, ts.URL, "order-service", "Order Service", "v2 metrics", filepath.Join("examples", "02-order-service-v2"))
	ver2 := resV2["version"].(map[string]any)
	if int(ver2["versionNum"].(float64)) != 2 {
		t.Fatalf("expected version 2, got %v", ver2["versionNum"])
	}
	health2 := getText(t, ts.URL+"/live/order-service/health", http.StatusOK)
	if !strings.Contains(health2, `"release":"2.0"`) {
		t.Fatalf("expected live release 2.0, got %s", health2)
	}

	v2DetailRaw := getText(t, ts.URL+"/api/apps/order-service/versions/2", http.StatusOK)
	if !strings.Contains(v2DetailRaw, `"path":"metrics.go"`) || !strings.Contains(v2DetailRaw, `"changeType":"added"`) {
		t.Fatalf("expected stored diff to record added metrics.go, got: %s", v2DetailRaw)
	}
	if !strings.Contains(v2DetailRaw, `"path":"main.go"`) || !strings.Contains(v2DetailRaw, `"changeType":"modified"`) {
		t.Fatalf("expected stored diff to record modified main.go, got: %s", v2DetailRaw)
	}

	// 3. Upload v3 folder -> bumps to v3, runs v3 with /export.csv
	resV3 := uploadFolderMultipart(t, ts.URL, "order-service", "Order Service", "v3 csv export", filepath.Join("examples", "03-order-service-v3"))
	ver3 := resV3["version"].(map[string]any)
	if int(ver3["versionNum"].(float64)) != 3 {
		t.Fatalf("expected version 3, got %v", ver3["versionNum"])
	}
	csvBody := getText(t, ts.URL+"/live/order-service/export.csv", http.StatusOK)
	if !strings.Contains(csvBody, "OrderID,Customer,AmountUSD") {
		t.Fatalf("expected CSV output from v3, got: %s", csvBody)
	}

	// Verify SQLite metadata stays small while actual compressed chunks live in blobsDir
	st, err := store.GetStorageStats()
	if err != nil {
		t.Fatalf("GetStorageStats: %v", err)
	}
	if st.SQLiteMetadataBytes > 1024*1024 {
		t.Fatalf("expected metadata-only SQLite DB < 1MB, got %d bytes", st.SQLiteMetadataBytes)
	}
	if st.ExternalCASBytes == 0 || st.UniqueChunksCount == 0 {
		t.Fatalf("expected External CAS chunks on disk, got %+v", st)
	}
	t.Logf("Storage stats (3 compiled Go releases): SQLite metadata=%d KB, External CAS (Zstd)=%d KB, Logical=%d KB (%.1f%% saved)",
		st.SQLiteMetadataBytes/1024, st.ExternalCASBytes/1024, st.LogicalRawBytes/1024, st.SavingsPercent)

	// 4. Revert v3 -> v2 -> v1
	rev1 := postJSON(t, ts.URL+"/api/apps/order-service/revert", "")
	if int(rev1["app"].(map[string]any)["activeVersion"].(float64)) != 2 {
		t.Fatalf("expected activeVersion=2 after first revert")
	}
	if !strings.Contains(getText(t, ts.URL+"/live/order-service/health", http.StatusOK), `"release":"2.0"`) {
		t.Fatalf("expected live app to revert to release 2.0")
	}

	rev2 := postJSON(t, ts.URL+"/api/apps/order-service/revert", "")
	if int(rev2["app"].(map[string]any)["activeVersion"].(float64)) != 1 {
		t.Fatalf("expected activeVersion=1 after second revert")
	}
	if !strings.Contains(getText(t, ts.URL+"/live/order-service/health", http.StatusOK), `"release":"1.0"`) {
		t.Fatalf("expected live app to revert to release 1.0")
	}

	// 5. Forward v1 -> v2 -> v3
	fwd1 := postJSON(t, ts.URL+"/api/apps/order-service/forward", "")
	if int(fwd1["app"].(map[string]any)["activeVersion"].(float64)) != 2 {
		t.Fatalf("expected activeVersion=2 after first forward")
	}
	if !strings.Contains(getText(t, ts.URL+"/live/order-service/health", http.StatusOK), `"release":"2.0"`) {
		t.Fatalf("expected live app to advance to release 2.0")
	}

	fwd2 := postJSON(t, ts.URL+"/api/apps/order-service/forward", "")
	if int(fwd2["app"].(map[string]any)["activeVersion"].(float64)) != 3 {
		t.Fatalf("expected activeVersion=3 after second forward")
	}
	if !strings.Contains(getText(t, ts.URL+"/live/order-service/health", http.StatusOK), `"release":"3.0"`) {
		t.Fatalf("expected live app to advance to release 3.0")
	}

	// 6. Stop & Start lifecycle verification
	postJSON(t, ts.URL+"/api/apps/order-service/stop", "")
	_ = getText(t, ts.URL+"/live/order-service/health", http.StatusServiceUnavailable)

	postJSON(t, ts.URL+"/api/apps/order-service/start", "")
	if !strings.Contains(getText(t, ts.URL+"/live/order-service/health", http.StatusOK), `"release":"3.0"`) {
		t.Fatalf("expected live app to be back online at release 3.0 after start")
	}
}

func TestFastCDCLargeFileByteShiftDeduplication(t *testing.T) {
	tmpData := t.TempDir()
	store, err := vcs.OpenStore(filepath.Join(tmpData, "cdc.db"), filepath.Join(tmpData, "blobs"), 5)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	// Create deterministic 2 MB high-entropy binary asset
	rng := rand.New(rand.NewSource(42))
	baseBlob := make([]byte, 2*1024*1024)
	rng.Read(baseBlob)

	if _, err := store.CreateVersionFromFiles("media-app", "Media App", "v1 2MB blob", map[string][]byte{
		"assets/bundle.bin": baseBlob,
	}); err != nil {
		t.Fatal(err)
	}
	st1, _ := store.GetStorageStats()

	// Insert 137 bytes at offset 500,000 (shifting all subsequent 1.5 MB byte offsets!)
	inserted := make([]byte, 137)
	rng.Read(inserted)
	v2Blob := make([]byte, 0, len(baseBlob)+len(inserted))
	v2Blob = append(v2Blob, baseBlob[:500000]...)
	v2Blob = append(v2Blob, inserted...)
	v2Blob = append(v2Blob, baseBlob[500000:]...)

	if _, err := store.CreateVersionFromFiles("media-app", "Media App", "v2 shifted 137B", map[string][]byte{
		"assets/bundle.bin": v2Blob,
	}); err != nil {
		t.Fatal(err)
	}
	st2, _ := store.GetStorageStats()

	// Reconstruct v2 and verify exact byte-for-byte fidelity
	gotV2, err := store.ReadVersionFile("media-app", 2, "assets/bundle.bin")
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(gotV2, v2Blob) {
		t.Fatalf("reconstructed v2 blob did not match original bytes")
	}

	// Verify FastCDC reused the vast majority of chunks despite the mid-file offset shift
	addedBytes := st2.ExternalCASBytes - st1.ExternalCASBytes
	addedChunks := st2.UniqueChunksCount - st1.UniqueChunksCount
	t.Logf("FastCDC byte-shift test: v1=%d chunks (%d KB) -> v2 added only %d chunks (+%d KB for a 2MB file!)",
		st1.UniqueChunksCount, st1.ExternalCASBytes/1024, addedChunks, addedBytes/1024)

	if addedChunks > 4 {
		t.Fatalf("expected FastCDC to add <= 4 chunks after 137B mid-file insert, added %d chunks", addedChunks)
	}
}

func TestHotColdRetentionGCAndColdAutoRebuild(t *testing.T) {
	tmpData := t.TempDir()
	dbPath := filepath.Join(tmpData, "gc_test.db")
	blobsDir := filepath.Join(tmpData, "blobs")

	// Keep only 1 newest HOT compiled artifact per app (+ active + pinned)
	store, err := vcs.OpenStore(dbPath, blobsDir, 1)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()

	sup, err := lifecycle.NewSupervisor(store, tmpData)
	if err != nil {
		t.Fatal(err)
	}
	defer sup.Shutdown()

	srv := server.NewServer(store, sup, "examples")
	ts := httptest.NewServer(srv)
	defer ts.Close()

	// Deploy v1, v2, v3 sequentially
	uploadFolderMultipart(t, ts.URL, "order-service", "Order Service", "v1", filepath.Join("examples", "01-order-service-v1"))
	uploadFolderMultipart(t, ts.URL, "order-service", "Order Service", "v2", filepath.Join("examples", "02-order-service-v2"))
	// Pin v2 so its artifact is protected when v3 deploys
	postJSON(t, ts.URL+"/api/apps/order-service/versions/2/pin", `{"pinned":true}`)
	uploadFolderMultipart(t, ts.URL, "order-service", "Order Service", "v3", filepath.Join("examples", "03-order-service-v3"))

	// Now: v3 is active & newest (HOT), v2 is pinned (HOT), v1 should have been auto-pruned to COLD!
	v1, _ := store.GetVersion("order-service", 1)
	v2, _ := store.GetVersion("order-service", 2)
	v3, _ := store.GetVersion("order-service", 3)

	if v1.ArtifactCached {
		t.Fatalf("expected v1 artifact to be pruned (COLD), but artifactCached=true")
	}
	if !v2.ArtifactCached || !v2.Pinned {
		t.Fatalf("expected pinned v2 artifact to remain HOT, got cached=%v pinned=%v", v2.ArtifactCached, v2.Pinned)
	}
	if !v3.ArtifactCached {
		t.Fatalf("expected active v3 artifact to remain HOT")
	}

	// Now checkout COLD v1 -> supervisor must transparently rebuild v1 from stored source & bring release 1.0 ONLINE!
	postJSON(t, ts.URL+"/api/apps/order-service/checkout", `{"version":1}`)
	health := getText(t, ts.URL+"/live/order-service/health", http.StatusOK)
	if !strings.Contains(health, `"release":"1.0"`) {
		t.Fatalf("expected cold-rebuilt v1 to serve release 1.0, got %s", health)
	}

	// Verify v1 is now back to HOT after cold rebuild
	v1After, _ := store.GetVersion("order-service", 1)
	if !v1After.ArtifactCached {
		t.Fatalf("expected v1 to be re-cached as HOT after cold rebuild")
	}
}
