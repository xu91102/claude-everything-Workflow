"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { spawnSync } = require("node:child_process");
const { scenario, acceptance } = require("../../evals/engineering");
const { checkConcurrency } = require("../../evals/pool-check");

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
  await assert.rejects(checkConcurrency(async (...args) =>
    Object.assign(await batches()(...args), { extra: true })), { code: "ERR_ASSERTION" });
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
