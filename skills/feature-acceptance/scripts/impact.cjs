"use strict";

const path = require("node:path").posix;

// Advisory static impact can only escalate a small diff. Count distinct
// production importers in the pinned tree; never run a project's resolver.
function impact(snapshot, file, testFile) {
  const { git, pinned } = snapshot;
  if (!/\.[cm]?[jt]sx?$/i.test(file)) return;
  const diff = git("diff", "--no-ext-diff", "--no-textconv", "--unified=0",
    pinned, "--", ":(literal)" + file);
  const signature = sign => diff.split("\n").flatMap(line => {
    if (!line.startsWith(sign)) return [];
    const match = /^\s*(export\s+(?:default\s+)?(?:async\s+)?(?:function\b[^{]*|class\b[^{]*|(?:type|interface)\b.*|(?:const|let|var)\s+\w+\s*(?::[^=]+)?=\s*(?:\([^)]*\)\s*=>)?))/.exec(line.slice(1));
    return match ? [match[1].trim()] : [];
  });
  if (JSON.stringify(signature("+")) !== JSON.stringify(signature("-"))) return "public signature";
  const stem = s => s.replace(/\.[cm]?[jt]sx?$/i, "");
  const target = stem(file);
  let matches;
  try {
    matches = git("grep", "-z", "-I", "-E", "-e", "(from|import|require)[[:space:](]*['\"]\\.",
      pinned, "--", "*.js", "*.jsx", "*.ts", "*.tsx", "*.mjs", "*.cjs", "*.mts", "*.cts");
  } catch (error) {
    if (error.status === 1) return;
    return "unknown dependency impact";
  }
  const callers = new Set();
  for (const entry of matches.split("\n")) {
    const boundary = entry.indexOf("\0");
    if (boundary < 0) continue;
    const caller = entry.slice(pinned.length + 1, boundary);
    if (caller === file || testFile(caller)) continue;
    for (const m of entry.slice(boundary + 1).matchAll(/(?:from|import|require)[\s(]*['"]([.][^'"]+)['"]/g)) {
      const name = stem(path.join(path.dirname(caller), m[1]));
      if (name === target || path.join(name, "index") === target) callers.add(caller);
    }
    if (callers.size >= 2) return "shared dependency";
  }
}

module.exports = { impact };
