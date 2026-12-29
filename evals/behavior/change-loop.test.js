"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { verifyChange } = require("../../skills/feature-acceptance/scripts/change-loop.cjs");

const pass = () => ({ status: "PASS", evidence: "assertions.log" });
const fail = () => ({ status: "FAIL", evidence: "preview lost its fractional part" });

function project(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cew-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root });
  const write = (file, value) => fs.writeFileSync(path.join(root, file), value);
  git("init", "-q");
  write("price", "original");
  write("prices", "different");
  git("add", ".");
  git("-c", "user.name=fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "base");
  write("price", "broken");
  const check = { id: "preview", paths: ["price"], testPaths: ["preview.test"], run: pass };
  return { root, git, write, check, run: (c = check, options = {}) => verifyChange({ root, checks: [c], ...options }) };
}

test("a change runs only matching paths, including staged deletions and new files", async t => {
  const { run, check, git, write } = project(t);
  const other = { id: "other", paths: ["prices", "new file"], run: fail };
  const verify = () => run(check, { checks: [check, other] });
  assert.equal((await verify()).status, "PASS");
  write("new file", "1");
  assert.equal((await verify()).status, "FAIL");
  git("add", "new file");
  git("rm", "-q", "prices");
  const result = await verify();
  assert.deepEqual(result.rounds[0].files, ["new file", "price", "prices"]);
  assert.equal(result.repairs, 0);
});

test("a failed independent check triggers limited feedback, a regression and fresh checks", async t => {
  const { run, check, root, write } = project(t);
  let tests = 0;
  const high = { ...check, highRisk: true, run() { tests++; return pass(); },
    independent: () => fs.readFileSync(path.join(root, "price"), "utf8") === "fixed" ? pass() : fail() };
  const result = await run(high, { repair({ failures }) {
    assert.deepEqual(failures, [{ id: "preview", stage: "independent", ...fail() }]);
    write("price", "fixed");
    write("preview.test", "preserve decimals");
  }, regression: () => ({ ...pass(), file: "preview.test" }) });
  assert.equal(result.status, "PASS");
  assert.equal(result.repairs, 1);
  assert.equal(tests, 2);
  assert.deepEqual(result.rounds.map(r => r.status), ["FAIL", "PASS"]);
  assert.notEqual(result.rounds[0].revision, result.rounds[1].revision);
  assert.equal(result.rounds[1].results.at(-1).file, "preview.test");
});

test("unknown files fail safe to all routes and previously selected checks stay selected", async t => {
  const { run, write, git, check } = project(t);
  write("outside", "new");
  const other = { ...check, id: "other", paths: ["prices"], run: fail };
  const r = await run(check, { checks: [check, other], repair() {
    git("add", "outside");
    git("rm", "-fq", "outside");
    write("price", "fixed");
  } });
  assert.equal(r.status, "FAIL");
  assert.equal(r.repairs, 1);
});

test("no repair on infrastructure failures, missing evidence or missing independent verification", async t => {
  const { run, check } = project(t);
  let repairs = 0;
  for (const c of [{ ...check, highRisk: true }, { ...check, highRisk: true, independent: pass },
    ...[() => null, () => ({ status: "PASS" }), () => ({ ...fail(), status: "BLOCKED" }),
      () => { throw Error("tool unavailable"); }].map(fn => ({ ...check, run: fn }))]) {
    assert.equal((await run(c, { repair() { repairs++; } })).status, "BLOCKED");
  }
  assert.equal(repairs, 0);
});

test("no stale passes, no unchecked repairs, no repair without progress", async t => {
  const { run, write, check } = project(t);
  const broken = { ...check, run: fail };
  assert.equal((await run({ ...check, run() { write("price", "drift"); return pass(); } })).status, "BLOCKED");
  assert.equal((await run(broken, { repair() {}, maxRepairs: 2 })).repairs, 1);
  for (const file of [undefined, "../escape", "missing", "prices", "price"]) {
    let n = 0;
    const result = await run({ ...check, run: () => n++ ? pass() : fail() },
      { repair() { write("price", "fixed " + file); }, regression: () => ({ ...pass(), file }) });
    assert.equal(result.status, "BLOCKED");
  }
});

test("a second failed attempt stops at the cap and a clean tree never counts as verified", async t => {
  const { run, check, write } = project(t);
  let n = 0;
  const result = await run({ ...check, run: fail }, { maxRepairs: 2, repair() { write("price", String(++n)); } });
  assert.equal(result.status, "FAIL");
  assert.equal(n, 2);
  assert.equal(result.rounds.length, 3);
  write("price", "original");
  assert.equal((await run()).status, "BLOCKED");
  await assert.rejects(run(check, { maxRepairs: 3 }));
  await assert.rejects(run(check, { checks: [check, check] }));
});

test("a real project regression survives another run and fails again if reverted", async t => {
  const { run, write, root, check } = project(t);
  const file = "preview.test";
  const verify = () => {
    const output = execFileSync(process.execPath, ["-p", "require('fs').readFileSync('price','utf8')"], { cwd: root });
    return output.toString().trim() === "fixed" ? pass() : fail();
  };
  const gate = { ...check, run: verify };
  const result = await run(gate, {
    repair() {
      write(file, 'require("node:assert/strict").equal(require("node:fs").readFileSync("price","utf8"), "fixed");');
      write("price", "fixed");
    },
    regression() {
      execFileSync(process.execPath, [file], { cwd: root });
      return { ...pass(), file };
    },
  });
  assert.equal(result.status, "PASS");
  write("price", "broken");
  assert.throws(() => execFileSync(process.execPath, [file], { cwd: root, stdio: "ignore" }), /Command failed/);
  assert.equal((await run(gate)).status, "FAIL");
});

test("a failed repair or absent proof cannot be reported as successful", async t => {
  const { run, write, check } = project(t);
  let first = true;
  const gate = { ...check, run: () => first ? fail() : pass() };
  const result = await run(gate, { repair() { throw Error("private-tool-message"); } });
  assert.equal(result.status, "BLOCKED");
  assert.doesNotMatch(JSON.stringify(result), /private-tool-message/);
  const missing = await run(gate, { repair() { first = false; write("price", "fixed"); } });
  assert.equal(missing.status, "BLOCKED");
});

test("preserves every failure when the independent check fails after the first fix", async t => {
  const { run, check, write } = project(t);
  const gate = { ...check, highRisk: true, run: ({ attempt }) => attempt ? pass() : fail(),
    independent: ({ attempt }) => attempt > 1 ? pass() : { ...fail(), evidence: "second defect" } };
  const seen = [];
  const r = await run(gate, {
    maxRepairs: 2,
    repair({ attempt }) { write("price", String(attempt)); write("preview.test", String(attempt)); },
    regression({ failure, failedRevision }) {
      seen.push([failure.stage, failedRevision]);
      return failure.stage === "project" ? { ...pass(), file: "preview.test" } : null;
    },
  });
  assert.equal(r.status, "BLOCKED");
  assert.deepEqual(seen, [["project", r.rounds[0].revision], ["independent", r.rounds[1].revision]]);
});

test("mixed results report FAIL and return only confirmed failures for repair", async t => {
  const { run, check, write } = project(t);
  const blocked = { ...check, id: "other", run: () => null };
  const r = await run(check, {
    checks: [{ ...check, run: ({ attempt }) => attempt ? pass() : fail() }, blocked],
    repair({ failures }) {
      assert.deepEqual(failures.map(f => f.id), ["preview"]);
      write("price", "fixed");
      write("preview.test", "new");
    },
    regression: () => ({ ...pass(), file: "preview.test" }),
  });
  assert.deepEqual(r.rounds.map(x => x.status), ["FAIL", "BLOCKED"]);
  assert.equal(r.status, "BLOCKED");
});

test("changing only permissions cannot supply a permanent regression", { skip: process.platform === "win32" }, async t => {
  const { run, root, git, write, check } = project(t);
  write("preview.test", "unchanged");
  git("config", "core.fileMode", "true");
  git("add", "preview.test");
  git("-c", "user.name=fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "test");
  const r = await run({ ...check, run: ({ attempt }) => attempt ? pass() : fail() }, {
    repair() { write("price", "fixed"); fs.chmodSync(path.join(root, "preview.test"), 0o755); },
    regression: () => ({ ...pass(), file: "preview.test" }),
  });
  assert.equal(r.status, "BLOCKED");
});

test("rejects deleted links and replacements before executing project callbacks", { skip: process.platform === "win32" }, async t => {
  const { root, git, run, write } = project(t);
  const link = path.join(root, "ref");
  fs.symlinkSync("price", link);
  git("add", "ref");
  git("-c", "user.name=fixture", "-c", "user.email=test@example.invalid", "commit", "-qm", "link");
  fs.unlinkSync(link);
  assert.equal((await run()).status, "BLOCKED");
  write("ref", "ordinary");
  assert.equal((await run()).status, "BLOCKED");
});

test("undecodable paths cannot silently become deletions", { skip: process.platform !== "linux" }, async t => {
  const { root, run } = project(t);
  const file = Buffer.concat([Buffer.from(root + "/invalid-"), Buffer.from([255])]);
  fs.writeFileSync(file, "content");
  try {
    assert.equal((await run()).status, "BLOCKED");
  } finally {
    fs.rmSync(file, { force: true });
  }
});

function generated(check, overrides = {}) {
  return { ...check, highRisk: true, cases: {
    contract: "price(value, options) preserves discounts",
    propose: async () => '[[1,{"off":false}],[2,{"off":true}]]',
    reference: inputs => JSON.stringify(inputs.map(([n, o]) => o.off ? n / 2 : n)),
    observe: inputs => JSON.stringify(inputs.map(([n, o]) => o.off ? n / 2 : n)),
    ...overrides,
  } };
}

test("independent generation crosses inputs, pins expectations and replays the same failures", async t => {
  const { run, check, write } = project(t);
  let proposed = 0;
  let references = 0;
  const seen = [];
  const route = generated(check, {
    propose(prompt) {
      proposed++;
      assert.match(prompt, /price\(value/);
      assert.doesNotMatch(prompt, /broken/);
      return '[[1,{"off":false}],[2,{"off":true}]]';
    },
    reference(inputs) {
      references++;
      return JSON.stringify(inputs.map(([n, o]) => o.off ? n / 2 : n));
    },
    observe(inputs, { attempt }) {
      seen.push(JSON.stringify(inputs));
      const values = inputs.map(([n, o]) => o.off && (n !== 1 || attempt) ? n / 2 : n);
      inputs.length = 0;
      return JSON.stringify(values);
    },
  });
  const result = await run(route, {
    repair({ failures }) {
      assert.equal(failures.length, 1);
      assert.equal(failures[0].stage, "independent");
      assert.match(failures[0].evidence, /case 3/);
      write("price", "fixed");
      write("preview.test", "one discounted");
    },
    regression: () => ({ ...pass(), file: "preview.test" }),
  });
  assert.equal(result.status, "PASS");
  assert.deepEqual([proposed, references, seen.length], [1, 1, 2]);
  assert.equal(seen[0], seen[1]);
  assert.equal(JSON.parse(seen[0]).length, 4);
  assert.equal(result.rounds[0].results[1].suite, result.rounds[1].results[1].suite);
  assert.match(result.rounds[0].results[1].suite, /^[a-f0-9]{64}$/);
});

test("invalid generation, missing observations and provider errors block without repair", async t => {
  const { run, check } = project(t);
  for (const overrides of [
    { propose: () => "[]" }, { propose: () => "[[1],[1]]" }, { propose: () => "[[1],[2,3]]" }, { propose: () => "[[1e999]]" },
    { propose: () => '[[{"__proto__":1}]]' }, { propose: () => "x".repeat(70000) },
    { propose: () => { throw Error("private"); } }, { reference: () => "[1]" },
    { observe: () => "[]" }, { observe: () => undefined }, { observe: () => "[1,2,3,4,5]" },
  ]) {
    const r = await run(generated(check, overrides), { repair: () => assert.fail() });
    assert.equal(r.status, "BLOCKED");
    assert.equal(r.repairs, 0);
    assert.doesNotMatch(JSON.stringify(r), /private/);
  }
});

test("generation cannot silently displace checks or run on unrelated paths", async t => {
  const { run, check } = project(t);
  const route = generated(check);
  for (const bad of [{ highRisk: false }, { independent: pass }, { cases: null },
    { cases: { ...route.cases, observe: route.cases.reference } }]) {
    await assert.rejects(run({ ...route, ...bad }));
  }
  const unused = generated({ ...check, id: "unused", paths: ["other"] }, {
    propose() { throw Error("should not generate"); },
  });
  assert.equal((await run(check, { checks: [check, unused] })).status, "PASS");
});

test("automatic suites are bounded, isolated between invocations and skipped on project failure", async t => {
  const { run, check } = project(t);
  let calls = 0;
  const route = generated(check, {
    propose() {
      calls++;
      return JSON.stringify(Array.from({ length: 20 }, (_, i) => [i, { n: i }]));
    },
    reference(inputs) {
      assert.equal(inputs.length, 64);
      return JSON.stringify(inputs);
    },
    observe: inputs => JSON.stringify(inputs),
  });
  assert.equal((await run({ ...route, run: fail })).status, "FAIL");
  assert.equal(calls, 0);
  assert.equal((await run(route)).status, "PASS");
  assert.equal((await run(route)).status, "PASS");
  assert.equal(calls, 2);
});

test("lossy JSON cannot manufacture a pass", async t => {
  const { run, check } = project(t);
  for (const text of ["[1e-999,1]", "[0,1.00000000000000000000001]", '[0,{"n":2,"n":1}]']) {
    const route = generated(check, {
      propose: () => "[[0],[1]]",
      reference: () => JSON.stringify(JSON.parse(text)),
      observe: () => text,
    });
    assert.equal((await run(route)).status, "BLOCKED");
  }
  const valid = () => '[0,{"key:1.0":"a\\"1e-999"}]';
  assert.equal((await run(generated(check, {
    propose: () => "[[0],[1]]", reference: valid, observe: () => valid(),
  }))).status, "PASS");
});

test("a still-failing ordinary check does not hide another check's verified improvement", async t => {
  const { run, check, write } = project(t);
  const r = await run(check, {
    checks: [{ ...check, run: ({ attempt }) => attempt ? pass() : fail() },
      { ...check, id: "second", run: ({ attempt }) => attempt === 2 ? pass() : fail() }],
    checkpoints: { save: c => c.revision, restore: () => assert.fail("unexpected rollback") },
    maxRepairs: 2,
    repair({ attempt }) { write("price", String(attempt)); write("preview.test", String(attempt)); },
    regression: () => ({ ...pass(), file: "preview.test" }),
  });
  assert.equal(r.status, "PASS");
  assert.equal(r.repairs, 2);
});

test("a rejected repair restores staged changes even with identical file content", async t => {
  const { run, check, git } = project(t);
  const r = await run({ ...check, run: fail }, {
    checkpoints: { save: c => c.revision, restore: () => git("restore", "--staged", "price") },
    repair() { git("add", "price"); throw Error("failed"); },
  });
  assert.equal(r.status, "BLOCKED");
  assert.equal(r.restored, true);
  assert.equal(git("diff", "--cached", "--name-only").length, 0);
});

function interpreted(check, overrides = {}) {
  return generated(check, {
    propose: undefined, interpret: () => '[[10],{"off":[true],"vip":[true]}]',
    valid: ([n, o]) => n <= 10 && !(o.vip === false && o.off === true),
    ...overrides,
  });
}

test("contract axes find a combined boundary, filter invalid tuples and replay without another model call", async t => {
  const { run, check, write } = project(t);
  let calls = 0;
  const seen = [];
  const route = interpreted(check, {
    interpret(prompt, limits) {
      assert.match(prompt, /price\(value/);
      assert.equal(limits.tokens, 50);
      calls++;
      return { value: '[[10,10],{"off":[true,true],"vip":[true]}]', tokens: 8 };
    },
    observe(rows, { attempt }) {
      seen.push(rows);
      return JSON.stringify(rows.map(([n, o]) =>
        !attempt && n === 9 && o.off === false && o.vip === true ? 0 : o.off ? n / 2 : n));
    },
  });
  const result = await run(route, {
    budget: { tokens: 50, ms: 5000 },
    repair({ failures, limits }) {
      assert.equal(limits.tokens, 42);
      assert.equal(failures[0].failed.length, 1);
      write("price", "fixed");
      write("preview.test", "combined");
      return { tokens: 10 };
    },
    regression: () => ({ ...pass(), file: "preview.test" }),
  });
  assert.equal(result.status, "PASS");
  assert.equal(result.repairs, 1);
  assert.equal(calls, 1);
  assert.deepEqual(seen[0], seen[1]);
  assert.equal(new Set(seen[0].map(row => JSON.stringify(row))).size, 16);
  assert.equal(seen[0].length, 16);
  assert.ok(seen[0].every(route.cases.valid));
});

test("large domains cover late fields deterministically and deduplicate unordered object choices", async t => {
  const { run, check } = project(t);
  const batches = [];
  let visits = 0;
  const keys = "abcdefghijk".split("");
  const options = Object.fromEntries(keys.map(k => [k, [true]]));
  const route = interpreted(check, {
    interpret: () => JSON.stringify([[{ x: 1, y: 2 }, { y: 2, x: 1 }], options]),
    valid(row) { visits++; row[1].mutated = true; return true; },
    reference: rows => JSON.stringify(rows),
    observe(rows) { batches.push(rows); return JSON.stringify(rows); },
  });
  for (let i = 0; i < 2; i++) assert.equal((await run(route)).status, "PASS");
  assert.deepEqual(batches[0], batches[1]);
  const rows = batches[0];
  assert.equal(rows.length, 64);
  assert.ok(visits <= 8192);
  assert.ok(rows.every(([obj, o]) => Object.keys(obj).join() === "x,y" && !o.mutated));
  for (const k of keys) for (const v of [undefined, true, false]) assert.ok(rows.some(([, o]) => o[k] === v));
  assert.equal(new Set(rows.map(row => JSON.stringify(row))).size, 64);
});

test("bad interpretations and untrusted filters cannot reach execution", async t => {
  const { run, check } = project(t);
  let actual = 0;
  for (const config of [{ valid: undefined }, { propose: () => "[[1],[2]]" }]) {
    await assert.rejects(run(interpreted(check, config)), /independent case adapters/);
  }
  for (const bad of [
    { valid: () => false }, { valid: () => 1 }, { valid: async () => true },
    { valid: () => { throw Error("secret"); } },
    { valid: require("node:vm").runInNewContext('async () => { throw Error("secret"); }') },
    ...['[{}]', '[[1],{"flag":true}]', '[[1],{"x":[]}]', '[["one","one"]]',
      '[[1],{"x":[1],"x":[2]}]', '[[1],{"constructor":[true]}]',
      JSON.stringify(Array(17).fill([true])), JSON.stringify([Array(40).fill(1)]),
      JSON.stringify([["x".repeat(17000)]])].map(text => ({ interpret: () => text })),
  ]) {
    const route = interpreted(check, { ...bad, reference() { actual++; return "[]"; } });
    const result = await run(route);
    assert.equal(result.status, "BLOCKED");
    assert.doesNotMatch(JSON.stringify(result), /secret/);
  }
  assert.equal(actual, 0);
});

test("a mutating API cannot contaminate another selected tuple", async t => {
  const { run, check } = project(t);
  const result = await run(interpreted(check, {
    interpret: () => '[[{"n":0}],[true]]',
    valid: () => true,
    reference: rows => JSON.stringify(rows.map(([o, flag]) => flag ? ++o.n : o.n)),
    observe: rows => JSON.stringify(rows.map(([o, flag]) => flag ? ++o.n : o.n || -1)),
  }));
  assert.equal(result.status, "FAIL");
  assert.deepEqual(result.rounds[0].results[1].failed, [2]);
});

test("session domains run every cheap combination, including late failures, with no model budget", async t => {
  const { run, check } = project(t);
  const cases = interpreted(check).cases;
  const plan = '[[10],{"off":[true],"b":[true],"c":[true],"d":[true]}]';
  const session = require("../../skills/feature-acceptance/scripts/change-loop.cjs").contractSession(cases.contract);
  assert.ok(session.instruction.includes(cases.contract));
  assert.throws(() => session.capture('CEW_DOMAINS=[["bad"],{"x":[1],"x":[2]}]'));
  const captured = session.capture("CEW_DOMAINS=" + plan);
  let count = 0;
  const route = interpreted(check, {
    session: captured, interpret: undefined, lowCost: true, valid: () => true,
    consistent: (args, expected) => typeof expected === "number" && args.length === 2,
    observe(rows) {
      count = rows.length;
      const values = JSON.parse(cases.reference(rows));
      values[values.length - 1] = -1;
      return JSON.stringify(values);
    },
  });
  const r = await run(route, { budget: { tokens: 0, ms: 100 } });
  assert.equal(count, 243);
  assert.equal(r.status, "FAIL");
  assert.deepEqual(r.rounds[0].results[1].failed, [243]);
  assert.equal(r.usage.tokens, 0);
  for (const bad of [{ contract: "different" }, { consistent: undefined }, { interpret: () => plan },
    { lowCost: 1 }, { session: { contract: cases.contract, text: "[]" } }]) {
    await assert.rejects(run(interpreted(check, { ...route.cases, ...bad })));
  }
});

test("low-cost domains exceed the sample cap but keep input bounds and default sampling", async t => {
  const { run, check } = project(t);
  const counts = [];
  for (const lowCost of [false,true]) {
    const r = await run(interpreted(check, {
      lowCost, valid: () => true, interpret: () => '[[10],{"off":[true],"b":[true],"c":[true],"d":[true]}]',
      reference(rows) { counts.push(rows.length); return JSON.stringify(rows); },
      observe: rows => JSON.stringify(rows),
    }));
    assert.equal(r.status, "PASS");
  }
  assert.deepEqual(counts, [64, 243]);
  let called = false;
  const result = await run(interpreted(check, {
    lowCost: true, valid: () => true,
    interpret: () => JSON.stringify([["x".repeat(10000)], { a:[true], b:[true], c:[true], d:[true], e:[true] }]),
    reference() { called = true; },
  }));
  assert.equal(result.status, "BLOCKED");
  assert.equal(called, false);
});

test("contract conflicts block repair even with a second failed check and never expose expected values", async t => {
  const { run, check } = project(t);
  let repairs = 0;
  for (const consistent of [() => false, () => "yes", () => { throw Error("secret"); }]) {
    const route = interpreted(check, { consistent, reference: rows => JSON.stringify(rows.map(() => "secret")) });
    const r = await run(route, {
      checks: [route, { ...check, id: "other", run: fail }],
      repair() { repairs++; },
    });
    assert.equal(r.status, "BLOCKED");
    assert.equal(r.repairs, 0);
    assert.doesNotMatch(JSON.stringify(r), /secret/);
  }
  assert.equal(repairs, 0);
  const r = await run(interpreted(check, { consistent: ([n]) => n !== 10 }));
  assert.equal(r.status, "BLOCKED");
  assert.equal(r.rounds[0].results[1].conflicts.length, 8);
});

test("a guarded primary failure checks the contract before repair without observing the failed build", async t => {
  const { run, check } = project(t);
  let called = 0;
  const route = interpreted({ ...check, run: fail }, { consistent: () => false, observe() { called++; } });
  const result = await run(route, { repair() { called++; } });
  assert.equal(result.status, "BLOCKED");
  assert.equal(called, 0);
  assert.equal(result.rounds[0].results.at(-1).conflicts.length, 16);
});

test("the low-cost batch permits exactly one MiB", async t => {
  const { run, check } = project(t);
  const values = "abcdefghijk".split("");
  const plan = [["X"], [...values], values, values];
  const size = length => Buffer.byteLength(JSON.stringify(Array(100).fill(["x".repeat(length),"a","b","c"])));
  const length = Math.floor((1048576 - size(0)) / 100);
  plan[0][0] = "x".repeat(length);
  plan[1][0] += "y".repeat(1048576 - size(length));
  let count = 0;
  let bytes;
  const result = await run(interpreted(check, {
    lowCost: true, interpret: () => JSON.stringify(plan),
    valid: ([, x, y, z]) => x.length > 1 ? y === "a" && z === "a" : ++count <= 99,
    reference(rows) { bytes = Buffer.byteLength(JSON.stringify(rows)); return JSON.stringify(rows.map(() => 0)); },
    observe: rows => JSON.stringify(rows.map(() => 0)),
  }));
  assert.equal(result.status, "PASS");
  assert.equal(bytes, 1048576);
});
