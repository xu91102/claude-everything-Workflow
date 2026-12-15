"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { spawnSync } = require("node:child_process");
const { scenario, acceptance } = require("../../evals/engineering");
const { checkConcurrency } = require("../../evals/pool-check");
const { validateRecord, summarizeRecords } = require("../../evals/eval-records");
const { prepare } = require("../../evals/run-engineering");

test("checkConcurrency catches fixed limits, serial and unbounded execution", async () => {
  // Simulate executors that always run two workers or ignore the limit entirely.
  const batches = (width) => async (items, limit, worker) => {
    const size = width ?? limit;
    const result = [];
    for (let start = 0; start < items.length; start += size) {
      result.push(...await Promise.all(items.slice(start, start + size).map((v, i) => worker(v, start + i))));
    }
    return result;
  };
  await checkConcurrency(batches());
  await assert.rejects(checkConcurrency(batches(2)), /limit=1/);
  await assert.rejects(checkConcurrency(batches(4)), /limit=1/);
  await assert.rejects(checkConcurrency(batches(1)), /limit=3/);
});

for (const id of ["export", "queue", "trace"]) {
  test(`${id} keeps acceptance private and rejects the original implementation`, () => {
    const input = scenario(id);
    const check = acceptance(id);
    assert.ok(!JSON.stringify(input).includes("independent acceptance"));
    assert.ok(input.files[input.unstaged]);
    // Only repository-owned fixtures run here. Never execute model output in CI.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cew-engineering-"));
    try {
      for (const [name, body] of Object.entries(input.files)) {
        fs.writeFileSync(path.join(dir, name), body);
      }
      fs.writeFileSync(path.join(dir, "acceptance.js"), check);
      const env = { ...process.env };
      delete env.NODE_TEST_CONTEXT;
      const result = spawnSync(process.execPath, ["--test", "--test-reporter=tap", "acceptance.js"], {
        cwd: dir, env, encoding: "utf8", timeout: 10000,
      });
      assert.ifError(result.error);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stdout, /ERR_ASSERTION/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("eval records validate fields and summarize by arm", () => {
  const base = {
    schemaVersion: 1, kind: "first-pass", runId: "r1", arm: "baseline", task: "defaults",
    attempt: 1, host: "claude", firstPass: true, acceptancePass: true, finalPass: true,
    reworkCount: 0, invalidUserQuestions: 0, unexpectedFileChanges: 0, toolCalls: 3,
    inputTokens: 100, cachedInputTokens: 50, outputTokens: 20, durationMs: 1000, routeCorrect: true,
  };
  assert.deepEqual(validateRecord(base), []);
  assert.deepEqual(validateRecord({ ...base, attempt: 0 }), ["attempt must be a positive integer"]);
  assert.deepEqual(validateRecord({ ...base, firstPass: "yes" }), ["firstPass must be a boolean or null"]);
  const missingMetrics = { schemaVersion: 1, kind: "first-pass", runId: "r", arm: "a", task: "t", attempt: 1, host: "h" };
  assert.ok(validateRecord(missingMetrics).some((error) => error.includes("firstPass is required")));
  const summary = summarizeRecords([
    base,
    { ...base, arm: "candidate", firstPass: false, reworkCount: 1, inputTokens: 200 },
    { ...base, attempt: 2 },
  ]);
  const [baseline, candidate] = summary;
  assert.equal(baseline.samples, 2);
  assert.deepEqual(baseline.firstPassRate, { passed: 2, total: 2, rate: 1 });
  assert.deepEqual(candidate.firstPassRate, { passed: 0, total: 1, rate: 0 });
  assert.equal(baseline.averageInputTokens.mean, 100);
});

test("run-engineering prepare writes the public snapshot only", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cew-engineering-runner-"));
  const target = path.join(dir, "export-task");
  try {
    const data = prepare("export", target);
    assert.equal(fs.existsSync(path.join(target, "prompt.txt")), true);
    assert.equal(fs.existsSync(path.join(target, "snapshot.json")), true);
    assert.equal(fs.readFileSync(path.join(target, data.unstaged), "utf8"), data.files[data.unstaged]);
    assert.ok(!fs.readFileSync(path.join(target, "prompt.txt"), "utf8").includes("independent acceptance"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
