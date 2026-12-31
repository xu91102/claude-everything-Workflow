"use strict";

// A single Issue's append-only test matrix. The host runs tests and keeps raw logs.
const assert = require("node:assert/strict");
const { isDeepStrictEqual } = require("node:util");
const { createHash } = require("node:crypto");

function text(value) {
  assert.ok(typeof value === "string" && value.trim().length > 0);
  return value;
}

function checkNumbers(value) {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value) && !Object.is(value, -0) && (!Number.isInteger(value) || Number.isSafeInteger(value)),
      "send large integers and other exact numbers as strings");
  } else if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) checkNumbers(child);
  }
}

function execute(action, input) {
  const { id, version, issue, source, diff, api, seed, seats } = input;
  text(id);
  text(version);
  // Do not serialize the caller's envelope, even when there is prior history.
  if (action === "blind") {
    return { id, version, issue: text(issue), source: text(source), diff: text(diff), api: text(api) };
  }
  assert.ok(["inherit", "reveal", "matrix", "finish", "repair"].includes(action));
  assert.ok(Number.isSafeInteger(seats) && seats > 0);
  if (input.paired !== undefined) assert.equal(typeof input.paired, "boolean");
  const paired = input.paired || input.history.some(r => r.paired === true || r.pairs !== undefined);
  const logs = new Set(), threads = new Set();
  const rows = [], history = [];
  function append(probes) {
    assert.ok(Array.isArray(probes));
    const before = rows.length;
    for (const row of probes) {
      assert.ok(Array.isArray(row) && row.length >= 2);
      checkNumbers(row);
      if (rows.some(existing => isDeepStrictEqual(existing, row))) continue;
      rows.push(row);
      history.push("");
    }
    return rows.length - before;
  }
  assert.ok(append(seed) > 0);

  function collect(round) {
    assert.equal(round.blind.length, seats);
    return round.blind.map(seat => {
      assert.equal(seat.id, id);
      assert.equal(seat.version, text(round.version));
      const thread = text(seat.thread).trim().toLowerCase();
      assert.ok(!threads.has(thread), "reused reviewer");
      threads.add(thread);
      assert.ok(seat.rows.length > 0);
      return append(seat.rows);
    });
  }
  const fingerprint = () => createHash("sha256").update(JSON.stringify([id, rows])).digest("hex");
  function checkRun(run, version) {
    assert.equal(run.version, version);
    assert.equal(run.matrix, fingerprint());
    const log = text(run.log).trim();
    assert.ok(!logs.has(log), "reused execution log");
    logs.add(log);
    assert.ok(Array.isArray(run.states) && run.states.length === rows.length);
    for (const state of run.states) assert.ok(state === "PASS" || state === "FAIL");
    assert.equal(run.exit, run.states.includes("FAIL") ? 1 : 0);
  }
  let priorPairs = [];
  function finish(round) {
    assert.ok(["PASS", "FAIL", "BLOCKED"].includes(round.verdict));
    assert.ok(Array.isArray(round.runs) && round.runs.length === 2);
    for (const run of round.runs) checkRun(run, round.version);
    if (paired || round.pairs !== undefined) {
      assert.ok(Array.isArray(round.pairs) && round.pairs.length, "missing bidirectional coverage");
      for (const pair of round.pairs) checkPair(pair, rows);
      for (const pair of priorPairs) {
        assert.ok(round.pairs.some(p => isDeepStrictEqual(p, pair)), "dropped pair");
      }
      priorPairs = round.pairs;
    }
    const failed = [], regressed = [], firstFailed = [], persistent = [], fixed = [];
    for (let i = 0; i < rows.length; i++) {
      const passed = round.precheck.states[i] !== "FAIL" &&
        round.runs.every(run => run.states[i] === "PASS");
      if (!passed) {
        failed.push(i);
        if (history[i].endsWith("P")) regressed.push(i);
        else if (!history[i]) firstFailed.push(i);
        else persistent.push(i);
      } else if (history[i].endsWith("F")) fixed.push(i);
      history[i] += passed ? "P" : "F";
    }
    const newFailureGate = regressed.length || firstFailed.length ? "FAIL" : "PASS";
    const gate = round.verdict === "PASS" && (newFailureGate === "FAIL" || failed.length) ? "FAIL" : round.verdict;
    return { gate, newFailureGate, failed, firstFailed, regressed, persistent, fixed };
  }
  for (const prior of input.history) {
    checkRun(prior.precheck, prior.version);
    collect(prior);
    append(prior.gap);
    const closed = finish(prior);
    assert.equal(closed.gate, "FAIL", "cannot repair a closed round");
    if (paired || prior.proof !== undefined) validateContrasts(prior, closed.failed, rows, fingerprint());
  }
  if (action === "inherit") return { rows, history, matrix: fingerprint() };
  if (action === "finish" || action === "repair") checkRun(input.precheck, version);
  const added = collect(input);
  if (action === "reveal") return { rows, history, added };
  const gapAdded = append(input.gap);
  const result = action === "matrix" ? {} : finish(input);
  if (action === "repair") {
    assert.equal(result.gate, "FAIL");
    validateContrasts(input, result.failed, rows, fingerprint());
  }
  return { rows, history, added, gapAdded, matrix: fingerprint(), ...result };
}

// The host seals predictions before running the probes and checks their semantics.
function checkPair({ accept, reject, trigger }, rows) {
  text(trigger);
  for (const id of [accept, reject]) {
    assert.ok(Number.isSafeInteger(id) && id >= 0 && id < rows.length);
  }
  assert.notDeepEqual(rows[accept].slice(0, -1), rows[reject].slice(0, -1), "same caller input");
}

function validateContrasts({ proof, version, runs, precheck, pairs }, failed, rows, matrix) {
  assert.equal(proof.version, version);
  assert.equal(proof.matrix, matrix);
  assert.ok(failed.length && Array.isArray(proof.contrasts));
  const pending = new Set(failed);
  for (const c of proof.contrasts) {
    const { accept, reject, control, failed: id } = c;
    checkPair(c, rows);
    if (pairs) assert.ok(pairs.some(p => p.accept === accept && p.reject === reject && p.trigger === c.trigger),
      "unregistered pair");
    for (const index of [control, id]) {
      assert.ok(Number.isSafeInteger(index) && index >= 0 && index < rows.length);
    }
    assert.ok(pending.delete(id), "unexpected or duplicate failure");
    assert.ok(id === accept || id === reject);
    assert.notDeepEqual(rows[control].slice(0, -1), rows[id].slice(0, -1), "same control");
    assert.notEqual(text(c.prediction).trim(), text(c.alternative).trim());
    assert.ok(runs.every(run => run.states[id] === "FAIL"), "inconsistent failure");
    assert.ok(precheck.states[id] !== "PASS" && !failed.includes(control), "inconsistent evidence");
  }
  assert.equal(pending.size, 0, "unexplained failure");
}

module.exports = { execute };
if (require.main === module) {
  const input = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  console.log(JSON.stringify(execute(process.argv[2], input)));
}
