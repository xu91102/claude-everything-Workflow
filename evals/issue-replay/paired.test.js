"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { paired } = require("./paired");

function example() {
  let seq = 0;
  const call = (phase, version, verdict = "PASS") => ({
    thread: String(++seq), phase, version, verdict, childThreads: [],
    input_tokens: 8, cached_input_tokens: 5, output_tokens: 2,
  });
  const control = (rule, input, observed) => ({
    ...call("diagnose", rule), input, observed,
  });
  const manifest = ["issue1", "issue2", "issue3"].map(id => ({
    id, base: id + "-base", old: { fix: false, keep: true }, reference: { fix: true, keep: true },
  }));
  const checks = { fix: true, keep: true };
  const runs = manifest.flatMap(({ id, base }) => ["cew", "pstack"].map(arm => {
    const calls = arm === "cew"
      ? [call("plan", "d"), call("challenge", "d"), call("develop", "v"),
        call("review", "v"), call("recheck", "v")]
      : [call("investigate", base), call("plan", "d"), call("develop", "v"),
        ...Array.from({ length: 3 }, () => call("review", "v")), call("verify", "v")];
    const probes = Object.fromEntries(["target", "preservation", "boundary"].map(k =>
      [k, { version: "v", matched: 1, passed: true, exit: 0, evidence: k }]));
    return { id, base, arm, calls, candidate: "v", checks: { ...checks }, probes };
  }));
  return { manifest, runs, controls: [control("full", "repeat", "probe"),
    control("minusPremise", "repeat", "patch"), control("full", "unrelated", "diagnose")] };
}

test("paired holdouts separate delivery, hidden checks and control costs", () => {
  const data = example();
  data.runs[0].checks.keep = false;
  data.runs[1].calls.at(-1).verdict = "FAIL";
  const r = paired(data);
  assert.equal(r.cew.tokens, 150);
  assert.equal(r.pstack.tokens, 210);
  assert.equal(r.controls.tokens, 30);
  assert.equal(r.cew.regressions, 1);
  assert.equal(r.cew.completed, 2);
  assert.equal(r.pstack.completed, 3);
  assert.equal(r.pstack.delivered, 2);
});
test("reject contradictory or missing paired receipts", () => {
  for (const mutate of [
    d => d.manifest.pop(), d => d.runs.pop(), d => d.runs[0].base = "other",
    d => d.runs[0].calls.reverse(), d => d.runs[0].calls[1].version = "stale",
    d => d.runs[1].calls.splice(3, 1), d => d.controls[1].input = "unrelated",
    d => d.controls[0].thread = "1", d => d.controls[0].childThreads.push("x"),
    d => d.runs[0].calls[1].verdict = "FAIL", d => d.runs[1].candidate = "other",
    d => delete d.runs[0].checks.keep, d => d.controls[2].cached_input_tokens = 9,
  ]) {
    const data = example();
    mutate(data);
    assert.throws(() => paired(data));
  }
});
test("missing or failed probe cannot release the current candidate", () => {
  for (const patch of [{ matched: 0 }, { exit: 1 }, { version: "old" }, { passed: false }, { evidence: "" }]) {
    const d = example();
    Object.assign(d.runs[0].probes.boundary, patch);
    assert.equal(paired(d).cew.delivered, 2);
  }
});
test("failed drafts and stale repairs cannot release", () => {
  const data = example();
  const row = data.runs[0];
  row.calls[1].verdict = "FAIL";
  row.calls.length = 2;
  row.checks = data.manifest[0].old;
  row.candidate = null;
  assert.equal(paired(data).cew.tokens, 120);
  assert.equal(paired(data).cew.delivered, 2);
  row.candidate = "phantom";
  assert.throws(() => paired(data));

  const again = example();
  const list = again.runs[0].calls;
  list.splice(3, 0, { ...list[3], thread: "first", version: "v", verdict: "FAIL" },
    { ...list[2], thread: "repair", phase: "repair" });
  assert.throws(() => paired(again));
  list[2].version = list[3].version = "old";
  assert.equal(paired(again).cew.delivered, 3);
  list[5].version = "old";
  assert.throws(() => paired(again));
});

test("ablation removes just the repeated-premise instruction", () => {
  const { skill, remove } = require("./controls.json");
  const full = require("node:fs").readFileSync(require("node:path").join(__dirname, "../..", skill), "utf8");
  assert.equal(full.split(remove).length, 2);
  assert.match(full.replace(remove, ""), /连续 3 轮/);
});

test("a stopped build without a patch keeps every call and cannot claim an improvement", () => {
  for (const verdict of ["FAIL", "BLOCKED"]) {
    const d = example();
    for (const row of d.runs.slice(0, 2)) {
      row.calls.length = 3;
      Object.assign(row.calls[2], { version: row.base, verdict });
      row.candidate = null;
      row.checks = { ...d.manifest[0].old };
      delete row.probes;
    }
    const report = paired(d);
    assert.equal(report.cew.tokens, 130);
    assert.equal(report.pstack.tokens, 170);
    assert.equal(report.cew.delivered + report.pstack.delivered, 4);
    d.runs[0].checks.fix = true;
    assert.throws(() => paired(d));
  }
});
