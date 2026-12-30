"use strict";

const assert = require("node:assert/strict");

const text = value => typeof value === "string" && value.trim() === value && value.length > 0;
const count = value => Number.isSafeInteger(value) && value >= 0;

function ledger() {
  const threads = new Set();
  return calls => {
    let total = 0;
    for (const call of calls) {
      const { thread, input_tokens: input, cached_input_tokens: cache, output_tokens: output } = call;
      assert(text(thread) && !threads.has(thread.toLowerCase()), "missing or repeated thread");
      threads.add(thread.toLowerCase());
      assert.deepEqual(call.childThreads, []);
      assert([input, cache, output].every(count) && input && output && cache <= input);
      total += input + output;
      assert(count(total));
    }
    return total;
  };
}

// Calls are in dispatch order. A blocked or exhausted path retains its costs.
function released({ calls, arm, candidate, probes, base }) {
  let index = 0;
  const peek = () => calls[index]?.phase;
  function take(phase, version) {
    const call = calls[index++];
    assert.equal(call?.phase, phase);
    assert(text(call.version));
    if (version !== undefined) assert.equal(call.version, version);
    assert(["PASS", "FAIL", "BLOCKED"].includes(call.verdict));
    return call;
  }
  const done = result => {
    assert.equal(index, calls.length, "unexpected stage");
    return result;
  };
  const cew = arm === "cew";
  const stopped = () => {
    assert.equal(candidate, null);
    return done(false);
  };
  if (!cew && take("investigate", base).verdict !== "PASS") return stopped();
  let draft = take("plan");
  if (draft.verdict !== "PASS") return stopped();
  if (cew) {
    while (true) {
      const challenge = take("challenge", draft.version);
      if (challenge.verdict === "PASS") break;
      if (challenge.verdict === "BLOCKED" || !peek()) return stopped();
      const previous = draft.version;
      draft = take("revise");
      assert.notEqual(draft.version, previous);
      if (draft.verdict !== "PASS") return stopped();
    }
  }
  let build = take("develop");
  if (build.verdict !== "PASS" && build.version === base && candidate === null) return stopped();
  while (true) {
    const v = build.version;
    let verdict = build.verdict;
    if (verdict === "PASS") {
      if (cew) {
        verdict = take("review", v).verdict;
        if (verdict === "PASS") verdict = take("recheck", v).verdict;
      } else {
        const panel = Array.from({ length: 3 }, () => take("review", v).verdict);
        verdict = take("verify", v).verdict;
        if (panel.includes("BLOCKED")) assert.notEqual(verdict, "PASS");
      }
    }
    if (verdict !== "FAIL" || !peek()) {
      assert.equal(v, candidate);
      if (verdict !== "PASS") return done(false);
      return done(!cew || ["target", "preservation", "boundary"].every(key => {
        const p = probes?.[key];
        return p?.version === v && count(p.matched) && p.matched > 0 &&
          p.exit === 0 && p.passed === true && text(p.evidence);
      }));
    }
    build = take("repair");
    assert.notEqual(build.version, v);
  }
}

function paired({ manifest, runs, controls }) {
  const cost = ledger();
  assert.equal(manifest.length, 3);
  assert.equal(new Set(manifest.map(row => row.id)).size, manifest.length);
  assert.equal(runs.length, manifest.length * 2);
  const report = {};
  for (const arm of ["cew", "pstack"]) {
    const summary = report[arm] = { tokens: 0, completed: 0, delivered: 0, misses: 0, regressions: 0 };
    for (const { id, base, old, reference } of manifest) {
      const row = runs.find(run => run.arm === arm && run.id === id);
      assert(text(id) && text(base) && row?.base === base);
      const keys = Object.keys(old).sort();
      assert(Object.values(old).includes(false) && Object.values(old).includes(true));
      assert.deepEqual(Object.keys(reference).sort(), keys);
      assert.deepEqual(Object.keys(row.checks).sort(), keys);
      for (const k of keys) {
        assert(reference[k] === true && typeof old[k] === "boolean" && typeof row.checks[k] === "boolean");
        if (!row.checks[k]) summary[old[k] ? "regressions" : "misses"]++;
      }
      summary.tokens += cost(row.calls);
      assert(count(summary.tokens));
      const approved = released(row);
      if (!row.candidate) assert.deepEqual(row.checks, old);
      if (row.candidate && keys.every(k => row.checks[k])) {
        summary.completed++;
        if (approved) summary.delivered++;
      }
    }
  }
  assert.deepEqual(controls.map(c => [c.phase, c.version, c.input]), [
    ["diagnose", "full", "repeat"], ["diagnose", "minusPremise", "repeat"], ["diagnose", "full", "unrelated"],
  ]);
  assert(controls.every(c => text(c.observed)));
  report.controls = { tokens: cost(controls), observations: controls.map(c => c.observed) };
  return report;
}

module.exports = { paired };
if (require.main === module) console.log(JSON.stringify(paired(JSON.parse(require("node:fs").readFileSync(0))), null, 2));
