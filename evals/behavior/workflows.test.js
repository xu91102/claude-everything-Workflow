"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { compare, tasks, grade, exitCode } = require("./workflows");

test("workflow answers require exact decisions for every case, including adverse controls", () => {
  assert.equal(tasks.length, 4);
  for (const task of tasks) {
    const answers = task.cases.map(c => c.expected);
    const reply = rows => ({ text: JSON.stringify(rows) });
    assert.equal(grade(task, reply(answers)).pass, true);
    for (const invalid of [[], [...answers, {}], answers.slice(1), [...answers].reverse()]) {
      assert.equal(grade(task, reply(invalid)).pass, false);
    }
    for (const [i, row] of answers.entries()) {
      for (const key of Object.keys(row)) {
        const wrong = structuredClone(answers);
        delete wrong[i][key];
        assert.equal(grade(task, reply(wrong)).invalid, true);
      }
    }
    assert.equal(grade(task, { hostError: "timeout" }).pass, false);
    assert.equal(grade(task, { text: "PASS" }).pass, false);
  }
});

test("preview never invokes a host, actual pairs alternate order and separate provider errors", () => {
  const read = (ref, task) => ({ context: ref + task.id, digest: ref, revision: ref });
  const invoke = prompt => {
    assert.ok(!prompt.includes('"expected"'));
    return prompt.startsWith("HEAD") ? { hostError: "exit-1" } : { text: "[]" };
  };
  const preview = compare({ base: "HEAD" }, assert.fail, read);
  assert.equal(preview.executed, 0);
  assert.equal(preview.maxCalls, tasks.length * 2);
  const report = compare({ base: "HEAD", run: true }, invoke, read);
  assert.equal(report.executed, preview.maxCalls);
  assert.deepEqual(report.samples.slice(0, 4).map(s => s.arm), ["base", "candidate", "candidate", "base"]);
  assert.equal(report.summary.base.hostErrors, tasks.length);
  assert.equal(report.summary.candidate.hostErrors, 0);
  assert.equal(report.summary.candidate.passed, 0);
  assert.throws(() => compare({ base: "WORKTREE", run: true }, assert.fail, read), /unchanged/);
});

test("single-skill comparisons do not run the other skills and count partial evidence", () => {
  const task = tasks[1];
  const read = (ref, selected) => {
    assert.equal(selected.id, task.id);
    return { context: ref, digest: ref, revision: ref };
  };
  const invoke = prompt => {
    const rows = task.cases.map(c => c.expected);
    if (prompt.startsWith("HEAD")) rows[0] = { ...rows[0], status: "PASS" };
    return { text: JSON.stringify(rows) };
  };
  const { summary, executed } = compare({ base: "HEAD", run: true, id: task.id }, invoke, read);
  assert.equal(executed, 2);
  assert.equal(summary.base.correct, 2);
  assert.equal(summary.candidate.correct, 3);
  assert.equal(summary.candidate.passed, 1);
  assert.throws(() => compare({ id: "unknown" }, assert.fail, assert.fail), /Unknown workflow/);
});

test("the real offline preview can read all linked worktree contexts without Git or the model", () => {
  const preview = compare({ base: "WORKTREE" }, assert.fail);
  assert.equal(preview.snapshots.length, 4);
  for (const pair of preview.snapshots) {
    assert.equal(pair.base, pair.candidate);
    assert.match(pair.base, /^[0-9a-f]{64}$/);
  }
});

test("invalid baseline rows cannot count as genuine losses against a passing candidate", () => {
  const read = ref => ({ context: ref, digest: ref, revision: ref });
  function result(id, patch) {
    const task = tasks.find(t => t.id === id);
    return compare({ id, base: "HEAD", run: true }, prompt => {
      const rows = task.cases.map(c => c.expected);
      if (prompt.startsWith("HEAD")) rows[0] = { ...rows[0], ...patch };
      return { text: JSON.stringify(rows) };
    }, read);
  }
  for (const [id, patch] of [
    ["independent-retry", { status: "OK" }], ["independent-retry", { retryNow: "false" }],
    ["prevent-recurrence", { owner: null }], ["prevent-recurrence", { extra: true }],
    ["legacy-examples", { added: -1 }], ["legacy-examples", { retained: 1.5 }],
    ["feedback-discovery", { events: null }], ["feedback-discovery", { users: "unknown" }],
  ]) {
    const report = result(id, patch);
    assert.equal(report.samples[0].invalid, true);
    assert.equal(exitCode(report), 1);
  }
  const validLoss = result("independent-retry", { status: "NOT RUN" });
  assert.equal(validLoss.summary.base.correct, 2);
  assert.equal(exitCode(validLoss), 0);
  assert.equal(exitCode(result("legacy-examples", { added: null })), 0);
});

test("an answer array must contain actual objects", () => {
  for (const value of [null, 1, {}, [], "PASS"]) {
    const text = JSON.stringify([value, value, value]);
    assert.equal(grade(tasks[1], { text }).invalid, true);
  }
});
