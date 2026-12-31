"use strict";

const assert = require("node:assert/strict");
const { outcomes } = require("./score");

const nonempty = value => typeof value === "string" && value.length > 0 && value.trim() === value;

// One ledger entry per model call, even when one reviewer covers multiple issues.
function compareWorkflow({ rows, calls }) {
  const threads = new Set();
  const arms = {};
  for (const arm of ["A", "B"]) {
    const details = outcomes(rows, arm);
    const seen = new Map(details.map(({ id }) => [id, new Set()]));
    let tokens = 0;
    for (const call of calls) {
      assert.ok(call.arm === "A" || call.arm === "B");
      if (call.arm !== arm) continue;
      const { thread, ids, phase, input_tokens: input, output_tokens: output, cached_input_tokens: cached } = call;
      assert.ok(nonempty(thread));
      assert.deepEqual(call.childThreads, [], "Missing delegation evidence or nested calls");
      const key = thread.toLowerCase();
      assert.ok(!threads.has(key), "Duplicate thread " + thread);
      threads.add(key);
      assert.ok(["plan", "challenge", "develop", "review", "repair", "recheck"].includes(phase));
      assert.ok(Array.isArray(ids) && ids.length && new Set(ids).size === ids.length);
      for (const id of ids) {
        assert.ok(seen.has(id));
        seen.get(id).add(phase);
      }
      assert.ok([input, output, cached].every(n => Number.isSafeInteger(n) && n >= 0));
      assert.ok(input > 0 && output > 0 && cached <= input);
      tokens += input + output;
      assert.ok(Number.isSafeInteger(tokens));
    }
    for (const item of details) {
      const { changed, candidate, reviewed, verdict, planVerdict, probe } = rows.find(row => row.id === item.id)[arm];
      assert.equal(typeof changed, "boolean");
      const required = ["plan", "develop", "review", "recheck"];
      if (arm === "B") required.push("challenge");
      if (changed) required.push("repair");
      for (const phase of required) assert.ok(seen.get(item.id).has(phase), item.id + " missing " + phase);
      const current = nonempty(candidate) && candidate === reviewed;
      const executed = probe?.candidate === candidate && Number.isSafeInteger(probe?.matched)
        && probe.matched > 0 && probe.passed === true;
      item.delivered = item.completed && current && verdict === "PASS" && (arm === "A" || (planVerdict === "PASS" && executed));
    }
    arms[arm] = { tokens, completed: details.filter(x => x.completed).length,
      delivered: details.filter(x => x.delivered).length, details };
  }
  return { ...arms, withinBudget: arms.B.tokens <= arms.A.tokens };
}

module.exports = { compareWorkflow };
if (require.main === module) {
  const data = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  console.log(JSON.stringify(compareWorkflow(data), null, 2));
}
