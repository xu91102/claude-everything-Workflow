"use strict";

const assert = require("node:assert/strict");
const cases = require("./cases.json");

function failed(checks, keys) {
  assert.deepEqual(Object.keys(checks).sort(), [...keys].sort());
  for (const key of keys) assert.equal(typeof checks[key], "boolean");
  return keys.filter(key => !checks[key]);
}

function count(summary, completed, misses, regressions) {
  summary.issues++;
  summary.completed += Number(completed);
  summary.misses += misses.length;
  summary.regressions += regressions.length;
}

function summarize(rows, arm) {
  const empty = () => ({ issues: 0, completed: 0, misses: 0, regressions: 0 });
  const summary = {
    ...empty(), projects: {}, details: [], total: 0, cachedInput: 0, uncachedInput: 0, output: 0,
  };
  for (const { id, project, fixes, guards } of cases) {
    const row = rows.find(item => item.id === id);
    assert.ok(row, "Missing case " + id);
    const keys = [...fixes, ...guards];
    assert.deepEqual(failed(row.old, keys), fixes);
    assert.deepEqual(failed(row.reference, keys), []);
    const { self, checks, usage } = row[arm];
    assert.equal(typeof self, "boolean");
    const failures = failed(checks, keys);
    const misses = failures.filter(key => fixes.includes(key));
    const regressions = failures.filter(key => guards.includes(key));
    const completed = self && !failures.length;
    count(summary, completed, misses, regressions);
    count(summary.projects[project] ??= empty(), completed, misses, regressions);
    const { input_tokens: input, cached_input_tokens: cached, output_tokens: output } = usage;
    assert.ok([input, cached, output].every(n => Number.isSafeInteger(n) && n >= 0));
    assert.ok(input > 0 && cached <= input && output > 0);
    summary.total += input + output;
    summary.cachedInput += cached;
    summary.uncachedInput += input - cached;
    summary.output += output;
    summary.details.push({ id, self, completed, misses, regressions, tokens: input + output });
  }
  return summary;
}

function compare(rows) {
  assert.ok(Array.isArray(rows) && rows.length === cases.length);
  return { A: summarize(rows, "A"), B: summarize(rows, "B") };
}

module.exports = { compare };
if (require.main === module) {
  const rows = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  console.log(JSON.stringify(compare(rows), null, 2));
}
