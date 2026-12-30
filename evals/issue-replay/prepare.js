"use strict";

// Read only the pinned upstream test file. Never evaluate its contents in Node.
function replaceOnce(text, needle, replacement) {
  if (!text.includes(needle) || text.indexOf(needle) !== text.lastIndexOf(needle)) {
    throw Error("Unexpected upstream test fixture");
  }
  return text.replace(needle, () => replacement);
}

function prepare(id, source) {
  const text = source.replaceAll("\r\n", "\n");
  if (id === "14144") {
    // The upstream cap test calls a private helper introduced with the fix.
    // Exercise the existing entry point with budget_test.go.txt instead.
    const start = text.indexOf("type countingReader struct");
    const end = text.indexOf("func TestReadCodexRolloutThreadIDSurvivesOversizedLeadingRecord(");
    if (start < 0 || end <= start) throw Error("Missing bounded reader fixture");
    return text.slice(0, start) + text.slice(end);
  }
  if (id !== "14215") throw Error("Unsupported fixture");
  const name = "TestHandleTask_LocalDirectoryPreflightFailure";
  const start = text.indexOf("func " + name + "(");
  const end = text.indexOf("\n}", start);
  if (start < 0 || end <= start) throw Error("Missing preflight fixture");
  const entry = text.slice(start, end + 2);
  let file = replaceOnce(entry, name, "TestReplayFile");
  file = replaceOnce(file, 'filepath.Join(t.TempDir(), "missing")', "path");
  file = replaceOnce(file, "ref, err :=", `path := filepath.Join(t.TempDir(), "file")
  if err := os.WriteFile(path, []byte("test"), 0600); err != nil { t.Fatal(err) }
  ref, err :=`);
  file = replaceOnce(file, "failures.Add(1)", `failures.Add(1)
    var body map[string]any
    if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body["failure_reason"] != "local_directory_error" {
      t.Errorf("bad reason: %v", body)
    }`);
  return `package daemon
import (
  "context"
  "encoding/json"
  "log/slog"
  "net/http"
  "net/http/httptest"
  "os"
  "path/filepath"
  "strings"
  "sync/atomic"
  "testing"
)
${entry}

${file}
`;
}

module.exports = { prepare };
if (require.main === module) {
  process.stdout.write(prepare(process.argv[2], require("node:fs").readFileSync(0, "utf8")));
}
