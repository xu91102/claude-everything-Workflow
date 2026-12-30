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

test("a net improvement cannot absorb a new failure, regression or failed precheck", () => {
  const first = request();
  const second = { ...request(1), history: [record(first, [0, 2])], gap: [y] };
  const current = record(second, [3]);
  current.precheck.states[1] = "FAIL";
  current.precheck.exit = 1;
  const result = execute("finish", { ...second, ...current });
  assert.deepEqual(result.fixed, [0, 2]);
  assert.deepEqual(result.firstFailed, [3]);
  assert.deepEqual(result.regressed, [1]);
  assert.equal(result.newFailureGate, "FAIL");
  assert.equal(result.gate, "FAIL");
  const persistent = execute("finish", { ...second, ...record(second, [0]) });
  assert.equal(persistent.newFailureGate, "PASS");
  assert.equal(persistent.gate, "FAIL");
});

test("repair requires current, reproduced failures, controls and opposite caller decisions", () => {
  const a = request();
  const r = { ...a, ...record(a, [2]), proof: {
    version: a.version, matrix: execute("matrix", a).matrix,
    contrasts: [{ failed: 2, control: 0, accept: 0, reject: 2,
      trigger: "broken envelope", prediction: "rescanning exposes cache", alternative: "decoder stops early" }],
  } };
  assert.deepEqual(execute("repair", r).failed, [2]);
  for (const change of [
    v => { v.proof.version = "old"; }, v => { v.proof.matrix = "old"; },
    v => { v.proof.contrasts = []; }, v => { v.proof.contrasts[0].control = 2; },
    v => { v.proof.contrasts[0].reject = 0; }, v => { v.proof.contrasts[0].reject = 1; },
    v => { v.proof.contrasts[0].prediction = "decoder stops early"; },
    v => { v.proof.contrasts[0].trigger = " "; },
    v => { v.runs[1].states[2] = "PASS"; v.runs[1].exit = 0; },
    v => { v.verdict = "BLOCKED"; },
    v => { for (const run of v.runs) run.states[1] = "FAIL"; },
  ]) {
    const candidate = structuredClone(r);
    change(candidate);
    assert.throws(() => execute("repair", candidate));
  }
});

test("paired replay cannot silently drop prior proof or accept a conflicting control", () => {
  const a = request();
  const prev = record(a, [2]);
  prev.pairs = [{ accept: 0, reject: 2, trigger: "prefix" }];
  const b = { ...request(1), paired: true, history: [prev] };
  assert.throws(() => execute("inherit", b));
  prev.proof = { version: a.version, matrix: prev.runs[0].matrix,
    contrasts: [{ failed: 2, control: 0, accept: 0, reject: 2, trigger: "prefix",
      prediction: "read cache", alternative: "reject whole input" }] };
  assert.deepEqual(execute("inherit", b).history, ["P", "P", "F"]);
  const conflict = { ...request(), gap: [[x[0], 90]] };
  const proof = structuredClone(prev.proof);
  proof.matrix = execute("matrix", conflict).matrix;
  proof.contrasts[0].control = 3;
  assert.throws(() => execute("repair", { ...conflict, ...record(conflict, [2]), proof }));
});

test("a paired PASS needs both caller inputs on this revision", () => {
  const r = request();
  const green = { ...r, ...record(r, []), paired: true };
  assert.throws(() => execute("finish", green));
  const pairs = [{ accept: 0, reject: 1, trigger: "eligibility" }];
  assert.equal(execute("finish", { ...green, pairs }).gate, "PASS");
  for (const reject of [0, -1, 3, "1"]) {
    assert.throws(() => execute("finish", { ...green, pairs: [{ ...pairs[0], reject }] }));
  }
});

test("a later round cannot hide an earlier pair behind another pair", () => {
  const a = request();
  const trigger = "broken envelope";
  const prior = record(a, [2]);
  const pair = { accept: 0, reject: 2, trigger };
  prior.pairs = [pair, { accept: 0, reject: 1, trigger: "shape" }];
  prior.proof = { version: a.version, matrix: prior.runs[0].matrix,
    contrasts: [{ ...pair, failed: 2, control: 0, prediction: "cache", alternative: "no result" }] };
  const b = { ...request(1), paired: true, history: [prior] };
  const full = { ...b, ...record(b, [2]), pairs: prior.pairs };
  assert.throws(() => execute("finish", { ...full, pairs: [pair] }));
  assert.deepEqual(execute("finish", full).persistent, [2]);
  for (const paired of [undefined, false]) {
    const omitted = { ...b, ...record(b, []), paired };
    assert.throws(() => execute("finish", omitted));
    assert.throws(() => execute("inherit", { ...omitted, history: [{ ...prior, proof: undefined }] }));
  }
});
