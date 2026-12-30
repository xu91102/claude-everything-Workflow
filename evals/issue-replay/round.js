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
  assert.ok(["inherit", "reveal", "matrix", "finish"].includes(action));
  assert.ok(Number.isSafeInteger(seats) && seats > 0);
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
  function finish(round) {
    assert.ok(["PASS", "FAIL", "BLOCKED"].includes(round.verdict));
    assert.ok(Array.isArray(round.runs) && round.runs.length === 2);
    for (const run of round.runs) checkRun(run, round.version);
    const failed = [], regressed = [];
    for (let i = 0; i < rows.length; i++) {
      const passed = round.precheck.states[i] !== "FAIL" &&
        round.runs.every(run => run.states[i] === "PASS");
      if (!passed) {
        failed.push(i);
        if (history[i].endsWith("P")) regressed.push(i);
      }
      history[i] += passed ? "P" : "F";
    }
    const gate = failed.length && round.verdict === "PASS" ? "FAIL" : round.verdict;
    return { gate, failed, regressed };
  }
  for (const prior of input.history) {
    checkRun(prior.precheck, prior.version);
    collect(prior);
    append(prior.gap);
    assert.equal(finish(prior).gate, "FAIL", "cannot repair a closed round");
  }
  if (action === "inherit") return { rows, history, matrix: fingerprint() };
  if (action === "finish") checkRun(input.precheck, version);
  const added = collect(input);
  if (action === "reveal") return { rows, history, added };
  const gapAdded = append(input.gap);
  const result = action === "finish" ? finish(input) : {};
  return { rows, history, added, gapAdded, matrix: fingerprint(), ...result };
}

module.exports = { execute };
if (require.main === module) {
  const input = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  console.log(JSON.stringify(execute(process.argv[2], input)));
}
