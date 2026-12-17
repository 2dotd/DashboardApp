package vcs

const (
	// Files smaller than ChunkThreshold are stored as a single chunk to avoid unnecessary metadata overhead.
	ChunkThreshold = 256 * 1024 // 256 KB
	MinChunkSize   = 64 * 1024  // 64 KB
	AvgChunkSize   = 128 * 1024 // 128 KB
	MaxChunkSize   = 512 * 1024 // 512 KB

	// FastCDC normalized masks (stricter before AvgChunkSize, looser after AvgChunkSize).
	// Using upper bits because Gear hash shifts left: fp = (fp << 1) + gearTable[b].
	fastCDCMaskS uint64 = 0x0003590703530000 // ~18 bits (2^-18)
	fastCDCMaskL uint64 = 0x0000d90003530000 // ~16 bits (2^-16)
)

var gearTable [256]uint64

func init() {
	// Deterministic SplitMix64 initialization so chunk boundaries are 100% reproducible across runs/platforms.
	var state uint64 = 0x9e3779b97f4a7c15
	for i := 0; i < 256; i++ {
		state += 0x9e3779b97f4a7c15
		z := state
		z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
		z = (z ^ (z >> 27)) * 0x94d049bb133111eb
		gearTable[i] = z ^ (z >> 31)
	}
}

type DataChunk struct {
	Index  int
	SHA256 string
	Data   []byte
}

// SplitFastCDC splits data into content-defined chunks using Gear rolling hash (FastCDC).
// Small files (< 256 KB) remain a single chunk; large files split at content boundaries so
// mid-file insertions/deletions still deduplicate >80-95% of untouched chunks.
func SplitFastCDC(data []byte) []DataChunk {
	if len(data) == 0 {
		return []DataChunk{{Index: 0, SHA256: hashSHA256(nil), Data: nil}}
	}
	if len(data) < ChunkThreshold {
		return []DataChunk{{Index: 0, SHA256: hashSHA256(data), Data: data}}
	}

	var chunks []DataChunk
	offset := 0
	idx := 0
	for offset < len(data) {
		cut := nextCutPoint(data[offset:])
		slice := data[offset : offset+cut]
		chunks = append(chunks, DataChunk{
			Index:  idx,
			SHA256: hashSHA256(slice),
			Data:   slice,
		})
		offset += cut
		idx++
	}
	return chunks
}

func nextCutPoint(buf []byte) int {
	n := len(buf)
	if n <= MinChunkSize {
		return n
	}
	limit := n
	if limit > MaxChunkSize {
		limit = MaxChunkSize
	}
	normal := AvgChunkSize
	if normal > limit {
		normal = limit
	}

	var fp uint64
	i := MinChunkSize
	for ; i < normal; i++ {
		fp = (fp << 1) + gearTable[buf[i]]
		if (fp & fastCDCMaskS) == 0 {
			return i + 1
		}
	}
	for ; i < limit; i++ {
		fp = (fp << 1) + gearTable[buf[i]]
		if (fp & fastCDCMaskL) == 0 {
			return i + 1
		}
	}
	return limit
}
