"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

const digest = data => createHash("sha256").update(data).digest("hex");

// The trusted adapter must account for each named assertion, including passes.
// Runner exits, missing tests and aggregate failure counts are not RED evidence.
async function replayCases(replay, batch, tests, log) {
  const { passed, failed, evidence, project } = await replay({ ...batch, tests: structuredClone(tests) });
  const ids = new Set(tests.map(test => test.id));
  if (!Array.isArray(passed) || !Array.isArray(failed) ||
      typeof evidence !== "string" || !evidence.trim() ||
      ![...passed, ...failed].every(id => ids.delete(id)) || ids.size) {
    throw Error("Incomplete regression evidence");
  }
  if (batch.fault && !["KILLED", "SURVIVED"].includes(project)) throw Error("Missing mutation evidence");
  log.push({ phase: batch.phase, revision: batch.revision, evidence, failed: [...failed], passed: [...passed],
    ...(batch.fault && { fault: batch.fault, project }) });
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

// At most eight mutants, hence at most 256 states. A single witness
// may kill multiple mutants even when only one regression slot remains.
function witnesses(rows, survivors, slots) {
  const targets = [...survivors.values()];
  const choices = new Map([[0, []]]);
  for (const row of rows) {
    const mask = targets.reduce((bits, hits, i) => hits.has(row.id) ? bits | (1 << i) : bits, 0);
    if (!mask) continue;
    for (const [bits, previous] of [...choices]) {
      const next = bits | mask;
      if (previous.length < slots && (!choices.has(next) || choices.get(next).length > previous.length + 1)) {
        choices.set(next, [...previous, row]);
      }
    }
  }
  const result = choices.get((1 << targets.length) - 1);
  if (!result) throw Error("Uncovered mutant");
  return result;
}

function retentionPlan({ file, render, replay, limit = 8, faults = [], partial = false }, tests) {
  const adaptive = faults === "adaptive";
  if (typeof partial !== "boolean") throw Error("Invalid retention mode");
  if (adaptive) faults = [];
  if (!Array.isArray(faults) || faults.length > 8 || new Set(faults).size !== faults.length ||
      ![...faults].every(id => typeof id === "string" && /^[a-z][a-z0-9-]{0,47}$/.test(id))) {
    throw Error("Invalid fault plan");
  }
  const plan = [...faults];
  if (!tests.includes(file) || typeof render !== "function" || typeof replay !== "function" ||
      !Number.isInteger(limit) || limit < 1 || limit > 64) throw Error("Invalid retention policy");
  const failures = new Map();
  let current;
  function collect({ inputs, expected, failed, excluded, revision }) {
    if (failed.length) failures.set(revision, new Set(failed));
    current = { inputs, expected, excluded, revision };
  }

  function candidates(snapshot) {
    const { inputs, expected, excluded, revision } = current;
    if (revision !== snapshot.revision) throw Error("Stale retention input");
    const available = new Set();
    for (let n = 1; n <= inputs.length; n++) {
      if (!excluded?.has(n) && !failures.get(revision)?.has(n)) available.add(n);
    }
    const effects = adaptive ? require("./semantic.cjs").adaptiveFaults(available, expected) : [];
    const numbers = new Set(effects.map(effect => effect.number));
    if (available.size > 64) {
      for (const set of failures.values()) for (const n of set) if (available.has(n)) numbers.add(n);
    }
    const rows = [...new Set([...numbers, ...available])].slice(0, 64)
      .map(n => renderRow(inputs[n - 1], expected[n - 1], n));
    return { rows, probes: adaptive ? effects.map(effect => effect.fault) : plan };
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
    const { rows, probes } = candidates(snapshot);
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
    // A surviving mutant needs an assertion that fails on that mutant
    // and passes on the unchanged candidate. Reserve space before base cases.
    const survivors = new Map();
    for (const fault of rows.length ? probes : []) {
      const failed = await replayCases(replay, { ...context, file, phase: "mutation", fault,
        revision: snapshot.revision }, rows, log);
      if (adaptive && !failed.size) throw Error("Absent mutation witness");
      if (log.at(-1).project === "KILLED") continue;
      survivors.set(fault, failed);
      if (existing.some(row => failed.has(row.id))) throw Error("Contradictory mutation evidence");
    }
    for (const row of witnesses(rows, survivors, limit - existing.length)) selected.set(row.id, row);
    const pending = () => rows.filter(row => !existing.includes(row) && !selected.has(row.id));
    for (const [revision, failed] of failures) {
      if (revision === snapshot.revision) continue;
      if (existing.length + selected.size >= limit) break;
      await probe("failure", revision, pending().filter(row => failed.has(row.number)));
    }
    if (existing.length + selected.size < limit) await probe("base", snapshot.pinned, pending());
    const additions = [...selected.values()];
    if (additions.length) {
      const failed = await replayCases(replay, { ...context, file, phase: "candidate" }, additions, log);
      if (failed.size || read().revision !== snapshot.revision) throw Error("Regression preflight failed");
      for (const [fault, previous] of survivors) {
        const hits = await replayCases(replay, { ...context, file, phase: "confirm", fault,
          revision: snapshot.revision }, additions, log);
        if (log.at(-1).project !== "KILLED" || ![...hits].some(id => previous.has(id))) {
          throw Error("Project missed retained mutation");
        }
      }
      if (read().revision !== snapshot.revision) throw Error("Project changed during mutation verification");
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
  return { collect, apply, partial };
}

module.exports = { retentionPlan };
