"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compare } = require("./score");
const cases = require("./cases.json");

function sample() {
  const run = checks => ({
    self: true, usage: { input_tokens: 100, cached_input_tokens: 75, output_tokens: 20 },
    checks: { ...checks },
  });
  return cases.map(({ id, fixes, guards }) => {
    const reference = Object.fromEntries([...fixes, ...guards].map(key => [key, true]));
    const old = { ...reference };
    for (const key of fixes) old[key] = false;
    return { id, old, reference, A: run(reference), B: run(reference) };
  });
}

test("one issue per pair, no credit for partial fixes, no double billing", () => {
  const rows = sample();
  rows[0].A.checks.retry = false;
  rows[1].B.checks.budget = rows[1].B.checks.usage = false;
  rows[2].B.self = false;
  const { A, B } = compare(rows);
  assert.equal(A.completed, 4);
  assert.equal(B.completed, 3);
  assert.equal(A.regressions, 1);
  assert.equal(B.regressions, 1);
  assert.equal(B.misses, 1);
  assert.equal(B.total, 600);
  assert.equal(B.uncachedInput, 125);
  assert.equal(B.projects.multica.completed, 1);
  assert.equal(B.projects.private.completed, 2);
});

test("fail closed on missing, repeated, uncalibrated or malformed evidence", () => {
  for (const change of [
    rows => rows.pop(),
    rows => rows[1] = rows[0],
    rows => rows[0].old.retry = false,
    rows => delete rows[0].old.report,
    rows => rows[0].reference.retry = false,
    rows => rows[0].A.checks.unknown = true,
    rows => delete rows[0].A.checks.retry,
    rows => rows[0].A.checks.retry = "pass",
    rows => delete rows[1].A,
    rows => delete rows[1].A.self,
    rows => delete rows[1].A.usage.output_tokens,
    rows => rows[1].B.usage.cached_input_tokens = 101,
  ]) {
    const rows = sample();
    change(rows);
    assert.throws(() => compare(rows));
  }
});

test("protected fixtures retain public behaviors without requiring a new private helper", () => {
  const { prepare } = require("./prepare");
  const source = "usage\ntype countingReader struct {}\nfunc TestReadCodexRolloutThreadIDSurvivesOversizedLeadingRecord(t *testing.T) {}";
  assert.equal(prepare("14144", source), source.replace("type countingReader struct {}\n", ""));
  const entry = 'func TestHandleTask_LocalDirectoryPreflightFailure(t *testing.T) {\n' +
    '  ref, err := json.Marshal(localDirectoryRef{LocalPath: filepath.Join(t.TempDir(), "missing")})\n' +
    '  failures.Add(1)\n}\n';
  const fixture = prepare("14215", "package daemon\n" + entry + "func unrelated() {}");
  assert.match(fixture, /TestReplayFile/);
  assert.match(fixture, /TestHandleTask_LocalDirectoryPreflightFailure/);
  assert.doesNotMatch(fixture, /unrelated/);
  assert.throws(() => prepare("14215", "package daemon"));
  assert.throws(() => prepare("14144", "package agent"));
});

test("recorded project outcomes and usage reproduce the paired run", () => {
  const { A, B } = compare(require("./sample.json"));
  for (const result of [A, B]) {
    assert.equal(result.details.filter(row => row.self).length, 5);
    assert.deepEqual(result.details.filter(row => row.completed).map(row => row.id), ["14215", "capture"]);
    assert.equal(result.misses, 3);
    assert.equal(result.regressions, 2);
  }
  assert.deepEqual([A.total, B.total], [1625914, 1926525]);
  assert.deepEqual([A.uncachedInput, B.uncachedInput], [94219, 92099]);
});

function workflow() {
  const rows = sample();
  const calls = [];
  for (const arm of ["A", "B"]) {
    for (const row of rows) {
      const candidate = row.id + arm;
      Object.assign(row[arm], {
        candidate, reviewed: candidate, verdict: "PASS", changed: false, planVerdict: "PASS",
        probe: { candidate, matched: 1, passed: true },
      });
    }
    for (const phase of ["plan", "develop", "review", "recheck", ...(arm === "B" ? ["challenge"] : [])]) {
      calls.push({ arm, thread: arm + phase, phase, childThreads: [], ids: rows.map(row => row.id),
        input_tokens: 90, cached_input_tokens: 80, output_tokens: 10 });
    }
  }
  return { rows, calls };
}

test("workflow counts shared calls once and separates acceptance from reviewed delivery", () => {
  const { compareWorkflow } = require("./workflow");
  const data = workflow();
  data.rows[0].B.probe.matched = 0;
  data.rows[1].B.reviewed = "old";
  data.rows[2].B.verdict = "BLOCKED";
  data.rows[3].B.probe.candidate = "old";
  data.rows[4].A.checks.timeout = false;
  const stats = compareWorkflow(data);
  assert.deepEqual([stats.A.delivered, stats.B.delivered, stats.B.completed], [4, 1, 5]);
  assert.deepEqual([stats.A.tokens, stats.B.tokens, stats.withinBudget], [400, 500, false]);
  data.calls.push({ ...data.calls[0], thread: "retry" });
  assert.equal(compareWorkflow(data).withinBudget, true);
});

test("workflow rejects incomplete accounting or missing independent phases", () => {
  const { compareWorkflow } = require("./workflow");
  for (const mutate of [
    d => d.calls.pop(),
    d => d.calls[0].ids.pop(),
    d => delete d.calls[0].childThreads,
    d => d.calls[2].childThreads.push("unmetered"),
    d => d.calls.push(d.calls[0]),
    d => d.calls.push({ ...d.calls[0], thread: d.calls[0].thread + "\n" }),
    d => d.calls.push({ ...d.calls[0], thread: d.calls[0].thread.toLowerCase() }),
    d => delete d.calls[0].output_tokens,
    d => d.calls[0].cached_input_tokens = 91,
    d => d.rows[0].B.changed = true,
  ]) {
    const data = workflow();
    mutate(data);
    assert.throws(() => compareWorkflow(data));
  }
});

test("workflow requires plan approval and a positive assertion for the current candidate", () => {
  const { compareWorkflow } = require("./workflow");
  const data = workflow();
  data.rows[0].B.planVerdict = "FAIL";
  data.rows[1].B.probe.passed = false;
  delete data.rows[2].B.probe;
  data.rows[3].B.probe.matched = "1";
  data.rows[4].B.candidate = data.rows[4].B.reviewed = data.rows[4].B.probe.candidate = "";
  assert.equal(compareWorkflow(data).B.delivered, 0);
});
