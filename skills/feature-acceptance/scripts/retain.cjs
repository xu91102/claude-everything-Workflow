"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const digest = data => createHash("sha256").update(data).digest("hex");

// The trusted adapter must account for each named assertion, including passes.
// Runner exits, missing tests and aggregate failure counts are not RED evidence.
async function replayCases(replay, batch, tests, log) {
  const { passed, failed, evidence } = await replay({ ...batch, tests: structuredClone(tests) });
  const ids = new Set(tests.map(test => test.id));
  if (!Array.isArray(passed) || !Array.isArray(failed) ||
      typeof evidence !== "string" || !evidence.trim() ||
      ![...passed, ...failed].every(id => ids.delete(id)) || ids.size) {
    throw Error("Incomplete regression evidence");
  }
  log.push({ phase: batch.phase, revision: batch.revision, evidence, failed: [...failed], passed: [...passed] });
  return new Set(failed);
}

function openTarget(root, file) {
  const target = path.join(root, file);
  if (fs.realpathSync(target) !== target) throw Error("Unexpected test link");
  const stat = fs.lstatSync(target);
  if (!stat.isFile() || stat.nlink !== 1) throw Error("Expected an unshared test file");
  return { target, stat };
}

// Only append to the exact file reviewed before the asynchronous replays.
// Do not roll back over a user's edits or hide a failed final project run.
function append(root, file, original, suffix) {
  const { target, stat } = openTarget(root, file);
  const fd = fs.openSync(target, fs.constants.O_RDWR | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW || 0));
  try {
    const current = fs.fstatSync(fd);
    if (current.dev !== stat.dev || current.ino !== stat.ino || current.nlink !== 1 ||
        !fs.readFileSync(fd).equals(original)) throw Error("Test file changed");
    fs.writeFileSync(fd, suffix);
  } finally {
    fs.closeSync(fd);
  }
}

function retentionPlan({ file, render, replay, limit = 8 }, tests) {
  if (!tests.includes(file) || typeof render !== "function" || typeof replay !== "function" ||
      !Number.isInteger(limit) || limit < 1 || limit > 64) throw Error("Invalid retention policy");
  const failures = new Map();
  let rows;
  function collect({ inputs, expected, failed, revision }) {
    if (rows) return;
    if (failed.length) failures.set(revision, new Set(failed));
    else {
      // Cheap behavioral probes can be numerous. Expensive framework
      // replays stay bounded, prioritizing previously failing case numbers.
      const numbers = new Set();
      if (inputs.length > 64) {
        for (const set of failures.values()) for (const n of set) numbers.add(n);
      }
      for (let n = 1; n <= inputs.length && numbers.size < 64; n++) numbers.add(n);
      rows = [...numbers].slice(0, 64).map(n => renderRow(inputs[n - 1], expected[n - 1], n));
    }
  }

  function renderRow(input, expected, number) {
    const id = "cew-" + digest(JSON.stringify([input, expected])).slice(0, 24);
    const code = render(structuredClone({ id, input, expected }));
    if (typeof code !== "string" || !code.includes(id) || Buffer.byteLength(code) > 65536) {
      throw Error("Invalid regression snippet");
    }
    return { id, code: code.trim(), number };
  }

  async function apply(snapshot, read, context) {
    const { target, stat } = openTarget(context.root, file);
    const original = fs.readFileSync(target);
    const source = new TextDecoder("utf-8", { fatal: true }).decode(original);
    const log = [];
    const selected = new Map();
    const existing = rows.filter(row => source.includes(row.code));
    for (const row of rows) {
      if (source.includes(row.id) && !source.includes(row.code)) throw Error("Conflicting regression id");
    }
    async function probe(phase, revision, candidates) {
      if (!candidates.length) return;
      const failed = await replayCases(replay, { ...context, file, phase, revision }, candidates, log);
      for (const row of candidates) {
        if (failed.has(row.id) && existing.length + selected.size < limit) selected.set(row.id, row);
      }
    }
    const pending = () => rows.filter(row => !existing.includes(row) && !selected.has(row.id));
    for (const [revision, failed] of failures) {
      if (existing.length + selected.size >= limit) break;
      await probe("failure", revision, pending().filter(row => failed.has(row.number)));
    }
    if (existing.length + selected.size < limit) await probe("base", snapshot.pinned, pending());
    const additions = [...selected.values()];
    if (additions.length) {
      const failed = await replayCases(replay, { ...context, file, phase: "candidate" }, additions, log);
      if (failed.size || read().revision !== snapshot.revision) throw Error("Regression preflight failed");
      const suffix = "\n\n" + additions.map(row => row.code).join("\n\n") + "\n";
      append(context.root, file, original, suffix);
      const updated = read();
      const other = state => state.files.filter(f => f !== file).map(f => [f, state.hashes.get(f)]);
      const hash = updated.hashes.get(file);
      if (updated.head !== snapshot.head || JSON.stringify(other(updated)) !== JSON.stringify(other(snapshot)) ||
          hash?.[0] !== stat.mode || hash[1] !== digest(Buffer.concat([original, Buffer.from(suffix)]))) {
        throw Error("Unexpected regression content");
      }
      snapshot = updated;
    }
    return { file, added: additions.length, ids: [...selected.keys()], existing: existing.map(row => row.id), log,
      revision: snapshot.revision, files: snapshot.files };
  }
  return { collect, apply };
}

module.exports = { retentionPlan };
