"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { execute } = require("./round");

const seed = [["target", 37], ["guard", null]];
const x = ["broken cache", 37], y = ["noise", 42];
function request(n = 0) {
  return { id: "14085", version: "v" + n, issue: "request", source: "base", diff: "production",
    api: "table", seed, history: [], seats: 1, blind: [{ id: "14085", version: "v" + n,
      thread: "seat" + n, rows: [seed[0], x, x] }], gap: [] };
}
function record(input, failures) {
  const inherited = execute("inherit", input);
  const precheck = { version: input.version, matrix: inherited.matrix, log: input.version + "/initial",
    states: inherited.rows.map(() => "PASS"), exit: 0 };
  const { rows, matrix } = execute("matrix", input);
  const result = { version: input.version, matrix, exit: failures.length ? 1 : 0, log: input.version + "/raw",
    states: rows.map((_, i) => failures.includes(i) ? "FAIL" : "PASS") };
  return { precheck, version: input.version, blind: input.blind, gap: input.gap,
    runs: [result, { ...structuredClone(result), log: input.version + "/rerun" }], verdict: "PASS" };
}

test("blind packet omits all prior evidence and peer answers, reveal waits for every seat", () => {
  const input = { ...request(), other: "OTHER", votes: "PASS", seats: 3 };
  assert.deepEqual(execute("blind", input), { id: "14085", version: "v0", issue: "request",
    source: "base", diff: "production", api: "table" });
  assert.throws(() => execute("reveal", input));
  const [first] = input.blind;
  input.blind.push({ ...first, thread: "b" }, { ...first, thread: "c" });
  assert.deepEqual(execute("reveal", input).added, [1, 0, 0]);
  for (const change of [{ id: "other" }, { version: "stale" }, { thread: "B" }, { rows: [] }]) {
    input.blind[2] = { ...first, thread: "c", ...change };
    assert.throws(() => execute("reveal", input));
  }
});

test("retain repaired rows across reordered and duplicate proposals, detect a second regression", () => {
  const first = request();
  const second = { ...request(1), history: [record(first, [2])], gap: [y, x] };
  const third = { ...request(2), history: [...second.history, record(second, [3])] };
  const result = execute("matrix", third);
  assert.deepEqual(result.rows, [...seed, x, y]);
  assert.deepEqual(result.history, ["PP", "PP", "FP", "F"]);
  assert.deepEqual(result.added, [0]);
  const closed = execute("finish", { ...third, ...record(third, [2]) });
  assert.equal(closed.gate, "FAIL");
  assert.deepEqual(closed.history, ["PPP", "PPP", "FPF", "FP"]);
  assert.deepEqual(closed.regressed, [2]);
  assert.equal(execute("finish", { ...third, ...record(third, []) }).gate, "PASS");
  third.blind[0].thread = "seat0";
  assert.throws(() => execute("matrix", third));
});

test("retain every failure and reject missing, stale, or skipped evidence", () => {
  const r = { ...request(), gap: Array.from({ length: 20 }, (_, i) => [i, false]) };
  const bad = record(r, Array.from({ length: 23 }, (_, i) => i));
  assert.equal(execute("finish", { ...r, ...bad }).history.filter(h => h === "F").length, 23);
  for (const change of [{ version: "stale" }, { matrix: "changed" }, { log: "" }, { states: [] },
    { states: Array(23).fill("SKIP") }, { exit: 1 }]) {
    const updated = record(r, []);
    Object.assign(updated.runs[1], change);
    assert.throws(() => execute("finish", { ...r, ...updated }));
  }
  const green = record(r, []);
  green.runs[1] = bad.runs[1];
  assert.equal(execute("finish", { ...r, ...green }).gate, "FAIL");
  assert.throws(() => execute("finish", { ...r, ...green, seed: [...seed].reverse() }));
});

test("a failing inherited case cannot be erased by two later passes", () => {
  const input = request();
  const green = record(input, []);
  const precheck = { version: input.version, matrix: green.precheck.matrix, states: ["FAIL", "PASS"],
    log: "first", exit: 1 };
  const result = execute("finish", { ...input, ...green, precheck });
  assert.throws(() => execute("finish", { ...input, ...green, precheck: undefined }));
  assert.equal(result.gate, "FAIL");
  assert.deepEqual(result.history, ["F", "P", "P"]);
});

test("one log cannot stand in for two separate runs", () => {
  const input = request();
  const green = record(input, []);
  green.runs[1] = green.runs[0];
  assert.throws(() => execute("finish", { ...input, ...green }));
});

test("reject evidence reused from another version and deduplicate reordered object keys", () => {
  const first = request();
  const next = { ...request(1), history: [record(first, [2])] };
  const green = record(next, []);
  green.runs[1].log = next.history[0].runs[0].log;
  assert.throws(() => execute("finish", { ...next, ...green }));
  first.gap = [[{ a: 1, b: 2 }, false], [{ b: 2, a: 1 }, false]];
  assert.equal(execute("matrix", first).gapAdded, 1);
});

test("CLI refuses lossy numeric probes before deduplication", () => {
  const { spawnSync } = require("node:child_process");
  const args = [require.resolve("./round"), "reveal"];
  const input = request();
  input.seed = [[{ id: "9007199254740992" }, true]];
  input.blind[0].rows = [[{ id: "9007199254740993" }, true]];
  const json = JSON.stringify(input);
  const good = spawnSync(process.execPath, args, { input: json, encoding: "utf8" });
  assert.equal(good.status, 0);
  assert.deepEqual(JSON.parse(good.stdout).added, [1]);
  for (const raw of [json.replace(/"(900719925474099[23])"/g, "$1"),
    json.replace('"9007199254740993"', "-0"), json.replace('"9007199254740993"', "1e999")]) {
    const bad = spawnSync(process.execPath, args, { input: raw, encoding: "utf8" });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /exact numbers/);
  }
});
