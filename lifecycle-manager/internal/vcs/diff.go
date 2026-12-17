package vcs

import (
	"bytes"
	"fmt"
	"strings"
	"unicode/utf8"
)

type ChangeType string

const (
	ChangeAdded    ChangeType = "added"
	ChangeModified ChangeType = "modified"
	ChangeDeleted  ChangeType = "deleted"
)

type FileChange struct {
	Path         string     `json:"path"`
	ChangeType   ChangeType `json:"changeType"`
	OldSHA256    string     `json:"oldSha256,omitempty"`
	NewSHA256    string     `json:"newSha256,omitempty"`
	LinesAdded   int        `json:"linesAdded"`
	LinesRemoved int        `json:"linesRemoved"`
	DiffPatch    string     `json:"diffPatch"`
}

func isBinary(data []byte) bool {
	if len(data) == 0 {
		return false
	}
	sample := data
	if len(sample) > 8000 {
		sample = sample[:8000]
	}
	if bytes.IndexByte(sample, 0) != -1 {
		return true
	}
	return !utf8.Valid(sample)
}

func splitLines(data []byte) []string {
	if len(data) == 0 {
		return nil
	}
	normalized := strings.ReplaceAll(string(data), "\r\n", "\n")
	normalized = strings.TrimSuffix(normalized, "\n")
	if normalized == "" {
		return []string{""}
	}
	return strings.Split(normalized, "\n")
}

const maxDiffLines = 1500
const maxPatchBytes = 64 * 1024

// ComputeFileChange computes line additions, deletions, and a unified diff patch.
func ComputeFileChange(path string, ctype ChangeType, oldSHA, newSHA string, oldData, newData []byte) FileChange {
	fc := FileChange{
		Path:       path,
		ChangeType: ctype,
		OldSHA256:  oldSHA,
		NewSHA256:  newSHA,
	}

	if isBinary(oldData) || isBinary(newData) {
		fc.DiffPatch = fmt.Sprintf("Binary file %s (%d bytes -> %d bytes)", ctype, len(oldData), len(newData))
		return fc
	}

	oldLines := splitLines(oldData)
	newLines := splitLines(newData)

	switch ctype {
	case ChangeAdded:
		fc.LinesAdded = len(newLines)
		var b strings.Builder
		fmt.Fprintf(&b, "--- /dev/null\n+++ b/%s\n@@ -0,0 +1,%d @@\n", path, len(newLines))
		for i, line := range newLines {
			if b.Len() > maxPatchBytes || i >= 400 {
				fmt.Fprintf(&b, "... (%d more lines)\n", len(newLines)-i)
				break
			}
			b.WriteByte('+')
			b.WriteString(line)
			b.WriteByte('\n')
		}
		fc.DiffPatch = b.String()
		return fc

	case ChangeDeleted:
		fc.LinesRemoved = len(oldLines)
		var b strings.Builder
		fmt.Fprintf(&b, "--- a/%s\n+++ /dev/null\n@@ -1,%d +0,0 @@\n", path, len(oldLines))
		for i, line := range oldLines {
			if b.Len() > maxPatchBytes || i >= 400 {
				fmt.Fprintf(&b, "... (%d more lines)\n", len(oldLines)-i)
				break
			}
			b.WriteByte('-')
			b.WriteString(line)
			b.WriteByte('\n')
		}
		fc.DiffPatch = b.String()
		return fc
	}

	// Modified file
	ops := diffLines(oldLines, newLines)
	for _, op := range ops {
		switch op.kind {
		case '+':
			fc.LinesAdded++
		case '-':
			fc.LinesRemoved++
		}
	}
	fc.DiffPatch = formatUnifiedHunks(path, ops, 3)
	return fc
}

type diffOp struct {
	kind byte // ' ', '+', '-'
	text string
	oldN int // 1-based line number
	newN int // 1-based line number
}

func diffLines(a, b []string) []diffOp {
	// Trim common prefix & suffix first so even large files with localized edits diff instantaneously.
	prefix := 0
	for prefix < len(a) && prefix < len(b) && a[prefix] == b[prefix] {
		prefix++
	}
	suffix := 0
	for suffix < len(a)-prefix && suffix < len(b)-prefix && a[len(a)-1-suffix] == b[len(b)-1-suffix] {
		suffix++
	}

	var ops []diffOp
	for i := 0; i < prefix; i++ {
		ops = append(ops, diffOp{kind: ' ', text: a[i], oldN: i + 1, newN: i + 1})
	}

	midA := a[prefix : len(a)-suffix]
	midB := b[prefix : len(b)-suffix]

	if len(midA)+len(midB) > maxDiffLines {
		// Fallback hunk replacement for huge middle sections
		for i, line := range midA {
			ops = append(ops, diffOp{kind: '-', text: line, oldN: prefix + i + 1})
		}
		for j, line := range midB {
			ops = append(ops, diffOp{kind: '+', text: line, newN: prefix + j + 1})
		}
	} else if len(midA) > 0 || len(midB) > 0 {
		m, n := len(midA), len(midB)
		dp := make([][]int, m+1)
		for i := range dp {
			dp[i] = make([]int, n+1)
		}
		for i := m - 1; i >= 0; i-- {
			for j := n - 1; j >= 0; j-- {
				if midA[i] == midB[j] {
					dp[i][j] = dp[i+1][j+1] + 1
				} else if dp[i+1][j] >= dp[i][j+1] {
					dp[i][j] = dp[i+1][j]
				} else {
					dp[i][j] = dp[i][j+1]
				}
			}
		}
		i, j := 0, 0
		for i < m && j < n {
			if midA[i] == midB[j] {
				ops = append(ops, diffOp{kind: ' ', text: midA[i], oldN: prefix + i + 1, newN: prefix + j + 1})
				i++
				j++
			} else if dp[i+1][j] >= dp[i][j+1] {
				ops = append(ops, diffOp{kind: '-', text: midA[i], oldN: prefix + i + 1})
				i++
			} else {
				ops = append(ops, diffOp{kind: '+', text: midB[j], newN: prefix + j + 1})
				j++
			}
		}
		for i < m {
			ops = append(ops, diffOp{kind: '-', text: midA[i], oldN: prefix + i + 1})
			i++
		}
		for j < n {
			ops = append(ops, diffOp{kind: '+', text: midB[j], newN: prefix + j + 1})
			j++
		}
	}

	for k := 0; k < suffix; k++ {
		ai := len(a) - suffix + k
		bi := len(b) - suffix + k
		ops = append(ops, diffOp{kind: ' ', text: a[ai], oldN: ai + 1, newN: bi + 1})
	}
	return ops
}

func formatUnifiedHunks(path string, ops []diffOp, context int) string {
	if len(ops) == 0 {
		return ""
	}
	keep := make([]bool, len(ops))
	hasChange := false
	for i, op := range ops {
		if op.kind != ' ' {
			hasChange = true
			start := i - context
			if start < 0 {
				start = 0
			}
			end := i + context
			if end >= len(ops) {
				end = len(ops) - 1
			}
			for k := start; k <= end; k++ {
				keep[k] = true
			}
		}
	}
	if !hasChange {
		return ""
	}

	var b strings.Builder
	fmt.Fprintf(&b, "--- a/%s\n+++ b/%s\n", path, path)

	i := 0
	for i < len(ops) {
		if !keep[i] {
			i++
			continue
		}
		start := i
		for i < len(ops) && keep[i] {
			i++
		}
		end := i // exclusive

		oldStart, oldCount := 0, 0
		newStart, newCount := 0, 0
		for _, op := range ops[start:end] {
			if op.kind == ' ' || op.kind == '-' {
				if oldStart == 0 {
					oldStart = op.oldN
				}
				oldCount++
			}
			if op.kind == ' ' || op.kind == '+' {
				if newStart == 0 {
					newStart = op.newN
				}
				newCount++
			}
		}
		fmt.Fprintf(&b, "@@ -%d,%d +%d,%d @@\n", oldStart, oldCount, newStart, newCount)
		for _, op := range ops[start:end] {
			if b.Len() > maxPatchBytes {
				b.WriteString("... (diff truncated)\n")
				return b.String()
			}
			b.WriteByte(op.kind)
			b.WriteString(op.text)
			b.WriteByte('\n')
		}
	}
	return b.String()
}
