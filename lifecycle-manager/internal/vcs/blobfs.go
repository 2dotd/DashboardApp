package vcs

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/klauspost/compress/zstd"
)

// BlobFS stores deduplicated, Zstd-compressed content chunks outside SQLite in sharded folders:
//   <root>/<sha[0:2]>/<sha[2:4]>/<sha>.zst
// Keeping large binary payloads out of SQLite keeps lifecycle_vcs.db tiny (metadata only)
// and eliminates multi-GB VACUUM locks over months/years of operation.
type BlobFS struct {
	root string
	enc  *zstd.Encoder
	dec  *zstd.Decoder
}

func NewBlobFS(root string) (*BlobFS, error) {
	if err := os.MkdirAll(root, 0o755); err != nil {
		return nil, err
	}
	enc, err := zstd.NewWriter(nil, zstd.WithEncoderLevel(zstd.SpeedDefault))
	if err != nil {
		return nil, err
	}
	dec, err := zstd.NewReader(nil)
	if err != nil {
		_ = enc.Close()
		return nil, err
	}
	return &BlobFS{root: root, enc: enc, dec: dec}, nil
}

func (b *BlobFS) Close() {
	if b.enc != nil {
		_ = b.enc.Close()
	}
	if b.dec != nil {
		b.dec.Close()
	}
}

func (b *BlobFS) PathFor(sha string) string {
	if len(sha) < 4 {
		return filepath.Join(b.root, sha+".zst")
	}
	return filepath.Join(b.root, sha[:2], sha[2:4], sha+".zst")
}

// Put writes a Zstd-compressed chunk atomically if it does not already exist.
// Returns (storedBytes, newlyWritten, error).
func (b *BlobFS) Put(sha string, raw []byte) (int64, bool, error) {
	target := b.PathFor(sha)
	if st, err := os.Stat(target); err == nil {
		return st.Size(), false, nil
	}
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return 0, false, err
	}

	compressed := b.enc.EncodeAll(raw, make([]byte, 0, len(raw)/2+64))

	tmp, err := os.CreateTemp(filepath.Dir(target), ".tmp-*.zst")
	if err != nil {
		return 0, false, err
	}
	tmpName := tmp.Name()
	if _, err := tmp.Write(compressed); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
		return 0, false, err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return 0, false, err
	}
	if err := os.Rename(tmpName, target); err != nil {
		_ = os.Remove(tmpName)
		// If another writer raced and wrote the identical immutable SHA, treat as success.
		if st, statErr := os.Stat(target); statErr == nil {
			return st.Size(), false, nil
		}
		return 0, false, err
	}
	return int64(len(compressed)), true, nil
}

func (b *BlobFS) Get(sha string) ([]byte, error) {
	target := b.PathFor(sha)
	compressed, err := os.ReadFile(target)
	if err != nil {
		return nil, fmt.Errorf("read chunk %s: %w", sha[:min(12, len(sha))], err)
	}
	return b.dec.DecodeAll(compressed, nil)
}

func (b *BlobFS) Delete(sha string) error {
	target := b.PathFor(sha)
	err := os.Remove(target)
	if os.IsNotExist(err) {
		return nil
	}
	return err
}
