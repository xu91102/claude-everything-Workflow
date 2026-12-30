"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs");
const { verifyProject } = require("../../skills/feature-acceptance/scripts/change-loop.cjs");
const cli = path.resolve(__dirname, "../../bin/claude-everything-workflow.js");
const pass = { status: "PASS", evidence: "confirmed" };

function repo(t, scripts = { test: "node --test" }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "auto-accept-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (f, s) => fs.writeFileSync(path.join(root, f), s);
  const git = (...args) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
  write("index.js", "module.exports = 1;");
  write("test.js", "require('node:test')('value', () => require('node:assert').equal(require('./index.js'), 2));");
  if (scripts) write("package.json", JSON.stringify({ scripts }));
  else write("test_index.py", "def test_index(): assert True");
  git("add", ".");
  git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "base");
  write("index.js", "module.exports = 2;");
  const run = opts => verifyProject({ root, ...opts });
  return { root, run, write, git };
}

test("CLI plans in the calling repository and only executes on --run", t => {
  const { root, write } = repo(t);
  const cliRun = (...args) => spawnSync(process.execPath, [cli, "accept", ...args], { cwd: root, encoding: "utf8" });
  const preview = cliRun();
  assert.equal(JSON.parse(preview.stdout).status, "NOT RUN");
  assert.equal(JSON.parse(preview.stdout).plans[0].framework, "node:test");
  assert.equal(cliRun("--run").status, 0);
  write("index.js", "module.exports = 3;");
  const fail = cliRun("--run");
  assert.notEqual(fail.status, 0);
  assert.equal(JSON.parse(fail.stdout).status, "FAIL");
  assert.notEqual(cliRun("--force").status, 0);
});

test("recognized framework checks a small fix without starting a generator", async t => {
  for (const [scripts, expected] of [[{ test: "xo && ava && tsd" }, "ava"], [{ test: "c8 ava && tsd" }, "ava"],
    [{ test: "vitest run" }, "vitest"], [{ test: "jest" }, "jest"], [null, "pytest"]]) {
    const { run } = repo(t, scripts);
    const calls = [];
    const r = await run({ execute(entry) { calls.push(entry.framework); return pass; },
      cases: { get propose() { throw Error("cannot load"); } } });
    assert.equal(r.status, "PASS");
    assert.deepEqual(calls, [expected]);
    assert.equal(r.plans[0].mode, "existing");
    assert.deepEqual(r.rounds[0].results.map(x => x.stage), ["project"]);
  }
});

test("explicit acceptance is reused on complex work and not counted as an ordinary check", async t => {
  const { run, write, git } = repo(t, { test: "jest test.js", "test:acceptance": "node --test acceptance.test.js" });
  write("acceptance.test.js", "independent");
  git("add", "acceptance.test.js");
  git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "acceptance");
  write("second.js", "new");
  const entries = [];
  const r = await run({ execute(entry) { entries.push(entry.name); return pass; }, cases: {} });
  assert.equal(r.status, "PASS");
  assert.deepEqual(entries, ["test", "test:acceptance"]);
  assert.equal(r.plans[0].mode, "acceptance");
});

test("sensitive or large edits require independent evidence even for one source file", async t => {
  const { run, write } = repo(t);
  const execute = () => pass;
  write("index.js", "x\n".repeat(20));
  assert.equal((await run({ execute })).status, "BLOCKED");
  write("index.js", "ok");
  assert.equal((await run({ execute, highRisk: true })).status, "BLOCKED");
  assert.equal((await run({ execute, riskPaths: ["index.js"] })).status, "BLOCKED");
  write("auth.js", "check");
  assert.equal((await run({ execute })).status, "BLOCKED");
});

test("complex changes generate once after passing the project gate, never downgrade on repair", async t => {
  const { run, write } = repo(t);
  write("index.js", "broken\n".repeat(20));
  let proposals = 0;
  const cases = {
    contract: "price(n)",
    propose() { proposals++; return "[[1],[2]]"; },
    reference: () => "[1,2]",
    observe: (_, { attempt }) => attempt ? "[1,2]" : "[0,2]",
  };
  const blocked = await run({ cases, execute: () => ({ status: "BLOCKED", evidence: "missing runner" }) });
  assert.equal(blocked.status, "BLOCKED");
  assert.equal(proposals, 0);
  const r = await run({ cases, execute: () => pass, repair() {
    write("index.js", "fixed");
    write("test.js", "regression");
  }, regression: () => ({ ...pass, file: "test.js" }) });
  assert.equal(r.status, "PASS");
  assert.equal(proposals, 1);
  assert.deepEqual(r.plans.map(p => p.mode), ["generate", "generate"]);
  assert.equal(r.rounds[0].results[1].suite, r.rounds[1].results[1].suite);
});

test("unknown scripts, manifest changes and deleted tests cannot silently get a green result", async t => {
  const { root, run, write, git } = repo(t, { test: "node --test && touch surprise" });
  assert.equal((await run({ runLocal: true })).status, "BLOCKED");
  assert.equal(fs.existsSync(path.join(root, "surprise")), false);
  write("package.json", '{"scripts":{"test":"ava"}}');
  assert.equal((await run({ execute: () => pass })).status, "BLOCKED");
  git("restore", "package.json");
  const other = repo(t);
  other.git("rm", "-q", "test.js");
  assert.equal((await other.run({ execute: () => pass })).status, "BLOCKED");
});

test("custom acceptance is identified but execution requires a trusted host", async t => {
  const { run } = repo(t, { test: "node --test", acceptance: "node scripts/check.js" });
  const local = await run({ highRisk: true, runLocal: true });
  assert.equal(local.status, "BLOCKED");
  assert.equal(local.plans[0].acceptance.name, "acceptance");
  const entries = [];
  const r = await run({ highRisk: true, execute(entry) { entries.push(entry.framework); return pass; } });
  assert.equal(r.status, "PASS");
  assert.deepEqual(entries, ["node:test", "package-script"]);
});

test("a repair expanding the scope escalates before the next verdict", async t => {
  const { run, write } = repo(t);
  const r = await run({
    execute: (_, { attempt }) => attempt ? pass : { status: "FAIL", evidence: "assertion" },
    repair() { write("another.js", "new"); write("test.js", "new test"); },
    regression: () => ({ ...pass, file: "test.js" }),
  });
  assert.deepEqual(r.plans.map(p => p.mode), ["existing", "missing"]);
  assert.equal(r.status, "BLOCKED");
});

test("the local runner blocks on an empty suite, including all-skipped tests", async t => {
  const { run, write } = repo(t);
  for (const content of ["", "require('node:test').skip('later', () => {});"]) {
    write("test.js", content);
    assert.equal((await run({ runLocal: true })).status, "BLOCKED");
  }
});

test("nested projects must not run an unrelated root suite", async t => {
  const { root, run, write, git } = repo(t);
  fs.mkdirSync(path.join(root, "client"));
  write("client/package.json", "{}");
  write("client/ui.js", "original");
  git("add", "client");
  git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "child");
  git("restore", "index.js");
  write("client/ui.js", "delta");
  let calls = 0;
  const r = await run({ execute: () => { calls++; return pass; } });
  assert.equal(r.status, "BLOCKED");
  assert.equal(calls, 0);
});

test("a changed acceptance target cannot provide its own independent evidence", async t => {
  const { run, write, git } = repo(t, { test: "node --test test.js", acceptance: "node --test check.js" });
  write("check.js", "original checks");
  git("add", "check.js");
  git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "check");
  write("check.js", "weakened");
  const r = await run({ execute: () => pass });
  assert.equal(r.status, "BLOCKED");
});

test("the ordinary runner and its subset are not separate evidence", async t => {
  const { run } = repo(t, { test: "node --test", acceptance: "node --test test.js" });
  assert.equal((await run({ highRisk: true, runLocal: true })).status, "BLOCKED");
});

test("runtime errors without assertion evidence cannot authorize automatic repair", async t => {
  const { run, write } = repo(t);
  write("test.js", "require('node:test')('value', () => {throw Error('environment');});");
  const result = await run({ runLocal: true, repair: () => assert.fail() });
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.repairs, 0);
  const { verdict } = require("../../skills/feature-acceptance/scripts/project-runner.cjs");
  const py = stdout => verdict("pytest", { status: 1, stdout }).status;
  assert.equal(py("E    FileNotFoundError\n1 failed in 0.02s"), "BLOCKED");
  assert.equal(py("E    assert 0 == 1\n1 failed in 0.02s"), "FAIL");
  for (const framework of ["vitest", "jest"]) {
    const result = verdict(framework, { status: 1, stdout: JSON.stringify({
      numTotalTests: 1, numPassedTests: 0, numFailedTests: 1, success: false,
      testResults: [{ assertionResults: [{ status: "failed", failureMessages: ["Error: ENOENT"] }] }],
    }) });
    assert.equal(result.status, "BLOCKED");
  }
});

test("a test title cannot turn a dependency error into a repair", async t => {
  const { run, write } = repo(t);
  write("test.js", "require('node:test')('throws AssertionError', () => require('./missing'));");
  const result = await run({ runLocal: true, repair: () => assert.fail() });
  assert.equal(result.status, "BLOCKED");
  assert.equal(result.repairs, 0);
});

test("overlapping pattern matches cannot serve as independent evidence", () => {
  const { verdict } = require("../../skills/feature-acceptance/scripts/project-runner.cjs");
  const root = process.cwd();
  const testResults = ["api.test.js", "acceptance-api.test.js"].map(file => ({ name: path.join(root, file) }));
  const stdout = JSON.stringify({ success: true, numFailedTests: 0, numPassedTests: 2, numTotalTests: 2, testResults });
  for (const name of ["jest", "vitest"]) {
    const result = { status: 0, stdout };
    assert.equal(verdict(name, result, root).status, "PASS");
    assert.equal(verdict(name, result, root, "api.test.js").status, "BLOCKED");
  }
});

function promotion(t) {
  const { root, run, write } = repo(t);
  const file = "test.js";
  const contents = () => fs.readFileSync(path.join(root, file), "utf8");
  const original = contents();
  const events = [];
  const cases = {
    contract: "value(x)", propose: () => "[[1],[2],[3]]",
    reference: () => "[2,2,2]", observe: () => "[2,2,2]",
  };
  const retain = {
    file, limit: 1,
    render: ({ id, input, expected }) =>
      `require('node:test')('${id}', () => require('node:assert').equal(require('./index.js'), ${expected})); // ${JSON.stringify(input)}`,
    replay({ phase, tests }) {
      events.push(phase);
      const ids = tests.map(x => x.id);
      const failures = phase === "base" ? ids.slice(1) : [];
      return { failed: failures, passed: ids.filter(x => !failures.includes(x)), evidence: phase };
    },
  };
  return { root, write, contents, original, events, cases, retain,
    check: opts => run({ highRisk: true, runLocal: true, cases, retain, ...opts }) };
}

test("retain red/green cases once, respect the cap, and rerun the real suite", async t => {
  const p = promotion(t);
  const r = await p.check();
  assert.equal(r.status, "PASS");
  assert.equal(r.retention.added, 1);
  assert.deepEqual(p.events, ["base", "candidate"]);
  assert.match(r.retention.project.evidence, /2 passed/);
  assert.match(p.contents().slice(p.original.length), /\/\/ \[2\]/);
  const once = p.contents();
  const again = await p.check();
  assert.equal(again.status, "PASS");
  assert.equal(again.retention.added, 0);
  assert.equal(p.contents(), once);
});

test("repaired counterexamples outrank baseline differences and preserve regression proof", async t => {
  const p = promotion(t);
  p.cases.observe = (_, { attempt }) => attempt ? "[2,2,2]" : "[0,2,2]";
  const replay = p.retain.replay;
  p.retain.replay = data => {
    if (data.phase !== "failure") return replay(data);
    assert.equal(data.tests.length, 1);
    assert.match(data.revision, /^[a-f0-9]{64}$/);
    return { passed: [], failed: [data.tests[0].id], evidence: "assertion" };
  };
  const r = await p.check({ repair: () => p.write("test.js", p.original + "\n// manual regression"),
    regression: () => ({ ...pass, file: "test.js" }) });
  assert.equal(r.status, "PASS");
  assert.equal(r.repairs, 1);
  assert.match(p.contents(), /manual regression[\s\S]*\/\/ \[1\]/);
  assert.equal(r.rounds.at(-1).results.at(-1).stage, "regression");
});

test("missing or ambiguous replay, unsafe targets and concurrent changes block before append", async t => {
  for (const failure of ["empty", "duplicate", "green", "source", "drift", "linked", "limit"]) {
    const p = promotion(t);
    const replay = p.retain.replay;
    if (failure === "source") p.retain.file = "index.js";
    if (failure === "limit") p.retain.limit = 0;
    if (failure === "linked") fs.linkSync(path.join(p.root, "test.js"), path.join(p.root, ".git", "linked"));
    p.retain.replay = data => {
      const proof = replay(data);
      if (failure === "empty") return {};
      if (failure === "duplicate") proof.failed.push(data.tests[0].id);
      if (failure === "green" && data.phase === "candidate") proof.failed.push(proof.passed.pop());
      if (failure === "drift") p.write("index.js", "module.exports = 3;");
      return proof;
    };
    assert.equal((await p.check()).status, "BLOCKED", failure);
    assert.equal(p.contents(), p.original);
  }
});

test("no write on a small fix, an unresolved mismatch or without opt-in", async t => {
  const p = promotion(t);
  assert.equal((await p.check({ highRisk: false })).status, "PASS");
  assert.equal((await p.check({ retain: undefined })).status, "PASS");
  p.cases.observe = () => "[2,0,2]";
  assert.equal((await p.check()).status, "FAIL");
  assert.deepEqual(p.events, []);
  assert.equal(p.contents(), p.original);
});

test("a failing project suite after retention cannot pass or trigger another repair", async t => {
  const p = promotion(t);
  p.retain.render = ({ id }) => `require("node:test")("${id}", () => require("node:assert").fail());`;
  const r = await p.check({ repair: () => assert.fail("unexpected repair") });
  assert.equal(r.status, "FAIL");
  assert.equal(r.repairs, 0);
  assert.equal(r.retention.project.status, "FAIL");
});

test("retention rechecks the frozen independent suite at the revision being delivered", async t => {
  const p = promotion(t);
  let proposals = 0;
  p.cases.propose = () => { proposals++; return "[[1],[2],[3]]"; };
  p.cases.observe = () => p.contents() === p.original ? "[2,2,2]" : "[2,2,0]";
  const result = await p.check();
  assert.equal(result.status, "FAIL");
  assert.equal(proposals, 1);
  assert.equal(result.retention.independent.status, "FAIL");
  assert.equal(result.retention.independent.suite, result.rounds[0].results[1].suite);
});

test("retention cannot escape into nested projects, manifests or a different test entry", async t => {
  for (const file of ["client/test.js", "tests/package.json", "other.test.js"]) {
    const p = promotion(t);
    const dir = path.dirname(file);
    if (dir !== ".") fs.mkdirSync(path.join(p.root, dir));
    if (file.startsWith("client/")) p.write("client/package.json", "{}");
    if (file === "other.test.js") p.write("package.json", JSON.stringify({ scripts: { test: "node --test test.js" } }));
    p.write(file, "{}");
    const git = (...args) => execFileSync("git", args, { cwd: p.root, stdio: "pipe" });
    git("add", dir === "." ? file : dir, "package.json");
    git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "test targets");
    p.retain.file = file;
    assert.equal((await p.check()).status, "BLOCKED", file);
    assert.equal(fs.readFileSync(path.join(p.root, file), "utf8"), "{}");
    assert.deepEqual(p.events, []);
  }
});

test("a commented-out retained case is not evidence that the project ran it", async t => {
  const p = promotion(t);
  assert.equal((await p.check()).status, "PASS");
  const commented = p.contents().replace("\n\nrequire", "\n\n// require");
  p.write("test.js", commented);
  assert.equal((await p.check()).status, "BLOCKED");
  assert.equal(p.contents(), commented);
});

test("a custom runner must confirm retained test IDs in the project suite", async t => {
  const p = promotion(t);
  const missing = await p.check({ execute: () => pass });
  assert.equal(missing.status, "BLOCKED");
  const confirmed = await p.check({ execute: (_, context) => ({ ...pass, passedIds: context.requiredIds }) });
  assert.equal(confirmed.status, "PASS");
  assert.equal(confirmed.retention.added, 0);
});

function repairTrial(t) {
  const { root, run, write } = repo(t);
  const read = file => fs.readFileSync(path.join(root, file), "utf8");
  const cases = {
    contract: "normalize(path, options)",
    propose: () => '[["/index.html",{}],["/other",{}],["/index.html/",{}],["/index.html",{"strip":true}]]',
    reference: list => JSON.stringify(list.map(() => true)),
    observe: (list, { attempt }) => JSON.stringify(list.map((_, i) => i !== (attempt ? 2 : 0))),
  };
  const checkpoints = {
    save: () => [read("index.js"), read("test.js")],
    restore: ([code, tests]) => { write("index.js", code); write("test.js", tests); },
  };
  const options = { cases, checkpoints, highRisk: true, execute: () => pass,
    repair: ({ attempt }) => { write("index.js", "candidate " + attempt); write("test.js", "test " + attempt); },
    regression: () => ({ ...pass, file: "test.js" }) };
  return { read, write, options, check: overrides => run({ ...options, ...overrides }) };
}

test("return the last best tree when fixing one failure breaks a previously passing neighbor", async t => {
  const { check, read, options } = repairTrial(t);
  const initial = read("test.js");
  let guards;
  const r = await check({ repair(ctx) { guards = ctx.failures[0].protect; options.repair(ctx); } });
  assert.equal(r.status, "FAIL");
  assert.equal(guards[0], 3);
  assert.equal(r.bestRevision, r.rounds[0].revision);
  assert.equal(r.restored, true);
  assert.equal(read("index.js"), "module.exports = 2;");
  assert.equal(read("test.js"), initial);
  assert.doesNotMatch(JSON.stringify(r), /index\.html/);
});

test("a strict partial improvement survives a worse second repair and incomplete evidence", async t => {
  for (const blocked of [false, true]) {
    const { check, read, options } = repairTrial(t);
    options.cases.observe = (list, { attempt }) => {
      if (blocked && attempt === 2) throw Error("missing");
      return JSON.stringify(list.map((_, i) => attempt === 1 ? i !== 1 : i > 1));
    };
    const r = await check({ maxRepairs: 2 });
    assert.equal(r.status, blocked ? "BLOCKED" : "FAIL");
    assert.equal(r.repairs, 2);
    assert.equal(r.bestRevision, r.rounds[1].revision);
    assert.equal(read("index.js"), "candidate 0");
    assert.equal(read("test.js"), "test 0");
  }
});

test("checkpoint integrity failures block and never claim the best revision was restored", async t => {
  const { check, options } = repairTrial(t);
  options.checkpoints.restore = () => {};
  const r = await check();
  assert.equal(r.status, "BLOCKED");
  assert.notEqual(r.restored, true);
});

test("generation and repair share one allowance and keep the verified successful tree", async t => {
  const { check, options, read } = repairTrial(t);
  const calls = [];
  const propose = options.cases.propose;
  options.cases.propose = (_, limits) => { calls.push(limits.tokens); return { value: propose(), tokens: 7 }; };
  options.cases.observe = (xs, { attempt }) => JSON.stringify(xs.map((_, i) => attempt > 0 || i > 0));
  const r = await check({ budget: { tokens: 10, ms: 30000 }, repair(ctx) {
    calls.push(ctx.limits.tokens);
    options.repair(ctx);
    return { tokens: 3 };
  } });
  assert.equal(r.status, "PASS");
  assert.deepEqual(calls, [10, 3]);
  assert.equal(r.usage.tokens, 10);
  assert.equal(r.bestRevision, r.rounds[1].revision);
  assert.equal(read("index.js"), "candidate 0");
});

test("exhaustion prevents a new model call, and overrun or missing usage restores the baseline", async t => {
  for (const charged of [0, 4, undefined]) {
    const { check, options, read } = repairTrial(t);
    const propose = options.cases.propose;
    options.cases.propose = () => ({ value: propose(), tokens: charged === 0 ? 10 : 7 });
    let invoked = 0;
    const r = await check({ budget: { tokens: 10, ms: 30000 }, repair(ctx) {
      invoked++; options.repair(ctx); return { tokens: charged };
    } });
    assert.equal(r.status, "BLOCKED");
    assert.equal(invoked, charged === 0 ? 0 : 1);
    assert.equal(r.repairs, invoked);
    assert.match(r.reason, /budget|usage/i);
    assert.equal(read("index.js"), "module.exports = 2;");
  }
});

test("a time limit signals cancellation and waits for the writer before restoring", async t => {
  const { check, options, read } = repairTrial(t);
  let cancelled = false;
  const r = await check({ cases: undefined, independent: () => ({ status: "FAIL", evidence: "counterexample" }),
    budget: { tokens: 10, ms: 30 }, async repair(ctx) {
      await new Promise(resolve => ctx.limits.signal.addEventListener("abort", resolve, { once: true }));
      options.repair(ctx);
      cancelled = true;
      return { tokens: 1 };
    } });
  assert.equal(cancelled, true);
  assert.equal(r.status, "BLOCKED");
  assert.match(r.reason, /time/i);
  assert.equal(read("index.js"), "module.exports = 2;");
});

test("a newly reached independent failure is progress and the last paid improvement is kept", async t => {
  for (const primary of [true, false]) {
    const { options, check, read } = repairTrial(t);
    options.execute = (_, ctx) => primary && !ctx.attempt ? { status: "FAIL", evidence: "assertion" } : pass;
    const propose = options.cases.propose;
    options.cases.propose = () => ({ value: propose(), tokens: 1 });
    options.cases.observe = (list, { attempt }) => JSON.stringify(list.map((_, i) => i > (attempt ? 0 : 1)));
    const r = await check({ maxRepairs: 2, budget: { tokens: 10, ms: 10000 },
      repair(ctx) { options.repair(ctx); return { tokens: 9 }; } });
    assert.equal(r.status, "BLOCKED");
    assert.equal(r.repairs, 1);
    assert.equal(r.bestRevision, r.rounds[1].revision);
    assert.equal(read("index.js"), "candidate 0");
  }
});

test("generation cannot exceed or bypass a zero or malformed model allowance", async t => {
  const { check, options } = repairTrial(t);
  let calls = 0;
  const propose = options.cases.propose;
  options.cases.propose = () => { calls++; return { tokens: 11, value: propose() }; };
  await assert.rejects(check({ budget: { tokens: -1, ms: 10 } }), /budget/);
  for (const tokens of [0, 10]) {
    const r = await check({ budget: { tokens, ms: 10000 } });
    assert.equal(r.status, "BLOCKED");
    assert.equal(r.repairs, 0);
    assert.match(r.reason, /token budget/);
  }
  assert.equal(calls, 1);
});

test("failed retention restores the passing implementation, not the pre-repair defect", async t => {
  const p = promotion(t);
  const repaired = p.original + "\n// repaired";
  p.cases.observe = (_, { attempt }) => attempt ? "[2,2,2]" : "[2,0,2]";
  p.retain.render = ({ id }) => `require("node:test")("${id}", () => require("node:assert").fail());`;
  const r = await p.check({ checkpoints: { save: () => p.contents(), restore: s => p.write("test.js", s) },
    repair: () => p.write("test.js", repaired), regression: () => ({ ...pass, file: "test.js" }) });
  assert.equal(r.status, "FAIL");
  assert.equal(r.restored, true);
  assert.equal(r.bestRevision, r.rounds[1].revision);
  assert.equal(p.contents(), repaired);
});

test("failed checkpoint creation never restores an obsolete candidate", async t => {
  const { check, options, read } = repairTrial(t);
  const save = options.checkpoints.save;
  options.checkpoints.save = ctx => {
    if (ctx.attempt === 1) throw Error("out of disk");
    return save();
  };
  options.cases.observe = (xs, ctx) => JSON.stringify(xs.map((_, i) => i > (ctx.attempt ? 0 : 1)));
  const result = await check({ maxRepairs: 2 });
  assert.equal(result.status, "BLOCKED");
  assert.equal(read("index.js"), "candidate 0");
});

test("a cheap session sweep retains a late failure and replays the full batch after repair and retention", async t => {
  const p = promotion(t);
  const { contractSession } = require("../../skills/feature-acceptance/scripts/change-loop.cjs");
  const session = contractSession(p.cases.contract).capture('CEW_DOMAINS=[[1],{"a":[true],"b":[true],"c":[true],"d":[true]}]');
  const lengths = [];
  const cases = {
    contract: p.cases.contract, session, lowCost: true, valid: () => true, consistent: (_, expected) => expected === 2,
    reference: rows => JSON.stringify(rows.map(() => 2)),
    observe(rows, { attempt }) {
      lengths.push(rows.length);
      return JSON.stringify(rows.map((_, i) => !attempt && i === 242 ? 0 : 2));
    },
  };
  const replay = p.retain.replay;
  p.retain.replay = data => {
    if (data.phase !== "failure") return replay(data);
    assert.deepEqual(data.tests.map(test => test.number), [243]);
    return { passed: [], failed: [data.tests[0].id], evidence: "assertion" };
  };
  const result = await p.check({ cases, repair: () => p.write("test.js", p.original + "\n// manual regression"),
    regression: () => ({ ...pass, file: "test.js" }) });
  assert.equal(result.status, "PASS");
  assert.equal(result.retention.added, 1);
  assert.deepEqual(lengths, [243, 243, 243]);
});

test("a project failure cannot bypass session consistency or run an unverified candidate", async t => {
  const { run } = repo(t);
  const { contractSession } = require("../../skills/feature-acceptance/scripts/change-loop.cjs");
  let repairs = 0;
  let observations = 0;
  const cases = {
    contract: "flag", session: contractSession("flag").capture("CEW_DOMAINS=[[true]]"),
    valid: () => true, consistent: () => false, reference: () => "[0,0]", observe() { observations++; },
  };
  const result = await run({ highRisk: true, execute: () => ({ status: "FAIL", evidence: "red" }),
    cases, repair: () => { repairs++; } });
  assert.deepEqual([result.status, repairs, observations], ["BLOCKED", 0, 0]);
  assert.deepEqual(result.rounds[0].results.at(-1).conflicts, [1, 2]);
});

test("semantic boundaries include root paths, slash pairs, case and escaped query keys and values", async t => {
  const p = promotion(t);
  let seen;
  const result = await p.check({ retain: undefined, cases: {
    contract: "format a URL", semantic: true, lowCost: true,
    interpret: () => '[["https://site.test/docs/Guide/?a=%2b","Field"]]',
    valid: ([s]) => typeof s === "string",
    reference: rows => JSON.stringify(rows),
    observe(rows) { seen = rows.map(r => r[0]); return JSON.stringify(rows); },
  } });
  assert.equal(result.status, "PASS");
  assert.ok(seen.includes("https://site.test/Guide"));
  assert.ok(seen.includes("https://site.test/Guide/"));
  assert.ok(seen.includes("") && seen.includes("field") && seen.includes("FIELD"));
  assert.ok(seen.some(s => /\?[^=]*%[A-F0-9]{2}[^=]*=.*%[A-F0-9]{2}/.test(s)));
  assert.ok(seen.includes("https://site.test/docs/Guide/?a=%2B"));
  assert.equal(new Set(seen).size, seen.length);
});

test("quarantined rows cannot leak into repair, protection or retained tests", async t => {
  const p = promotion(t);
  const rendered = [];
  const render = p.retain.render;
  p.retain.render = entry => { rendered.push(entry.input[0]); return render(entry); };
  p.cases.consistent = ([n]) => n !== 1;
  p.cases.observe = (_, { attempt }) => attempt ? "[0,2,2]" : "[0,0,2]";
  const r = await p.check({
    repair({ failures: [f] }) {
      assert.deepEqual(f.failed, [2]);
      assert.deepEqual(f.protect, [3]);
      p.write("test.js", p.original + "\n// manual regression");
    },
    regression: () => ({ ...pass, file: "test.js" }),
  });
  assert.equal(r.repairs, 1);
  assert.deepEqual(rendered, [2, 3]);
  assert.equal(r.retention.added, 1);
  assert.equal(r.status, "BLOCKED");
  assert.match(r.reason, /conflict/i);
  assert.deepEqual(r.rounds[1].results[1].conflicts, [1]);
});

test("a surviving injected fault promotes only a verified counterexample and rechecks the project", async t => {
  const p = promotion(t);
  p.retain.faults = ["off-by-one"];
  const original = p.retain.replay;
  p.retain.replay = data => {
    if (data.phase === "confirm") {
      return { project: "KILLED", failed: data.tests.map(test => test.id), passed: [], evidence: "project assertion" };
    }
    if (data.phase !== "mutation") return original(data);
    assert.equal(data.fault, "off-by-one");
    const ids = data.tests.map(row => row.id);
    return { project: "SURVIVED", passed: ids.slice(0, 2), failed: ids.slice(2), evidence: "named assertions" };
  };
  const r = await p.check();
  assert.equal(r.status, "PASS");
  assert.match(p.contents(), /\/\/ \[3\]/);
  assert.equal(r.retention.log[0].project, "SURVIVED");
  assert.equal(r.retention.log[0].fault, "off-by-one");
  assert.equal(r.retention.project.status, "PASS");
});

test("missing fault evidence, malformed plans and uncovered mutants block without writes", async t => {
  for (const faults of [["a"], ["a","a"], ["../bad"], Array(1), ["inactive"]]) {
    const p = promotion(t);
    p.retain.faults = faults;
    if (faults[0] === "inactive") p.retain.replay = ({tests}) => ({
      passed: tests.map(t => t.id), failed: [], project: "SURVIVED", evidence: "unchanged",
    });
    assert.equal((await p.check()).status, "BLOCKED");
    assert.equal(p.contents(), p.original);
  }
});

test("an injected output regression must be detected by the augmented project before append", async t => {
  const p = promotion(t);
  const { mutateValue } = require("../../skills/feature-acceptance/scripts/semantic.cjs");
  assert.equal(mutateValue("x%AF", "lower-escapes"), "x%af");
  assert.equal(mutateValue("a?b#c", "drop-query"), "a#c");
  assert.equal(mutateValue("-1.2 kB", "truncate-fraction"), "-1 kB");
  assert.equal(mutateValue("+3", "drop-sign"), "3");
  assert.equal(mutateValue("url#hash", "drop-fragment"), "url");
  assert.throws(() => mutateValue("", "unknown"));
  const replay = p.retain.replay;
  p.retain.faults = ["off-by-one"];
  p.retain.replay = data => {
    if (!data.fault) return replay(data);
    const failed = data.tests.filter(row => mutateValue(2, data.fault) !== 2).map(row => row.id);
    return { project: "SURVIVED", passed: [], failed, evidence: "project missed the fault" };
  };
  assert.equal((await p.check()).status, "BLOCKED");
  assert.equal(p.contents(), p.original);
});

test("semantic numeric anchors include zero and the opposite sign without bypassing validation", async t => {
  const p = promotion(t);
  for (const semantic of [true, false]) {
    let seen;
    const r = await p.check({ retain: undefined, cases: {
      contract: "price in cents", semantic, interpret: () => "[[123]]",
      valid: ([n]) => n <= 123,
      reference: rows => JSON.stringify(rows),
      observe(rows) { seen = rows.flat(); return JSON.stringify(rows); },
    } });
    assert.equal(r.status, "PASS");
    assert.deepEqual(seen, semantic ? [123, 122, -123, 0] : [123, 122]);
  }
});

test("partial conflicts remain visible if the failed build never reaches observation", async t => {
  const { run } = repo(t);
  const result = await run({
    highRisk: true, execute: () => ({ status: "FAIL", evidence: "project tests" }), repair() {},
    cases: {
      contract: "flag", interpret: () => "[[true]]", valid: () => true,
      consistent: ([flag]) => flag, reference: () => "[1,1]", observe: () => assert.fail(),
    },
  });
  assert.equal(result.status, "FAIL");
  assert.equal(result.repairs, 1);
  assert.deepEqual(result.rounds[0].preflight[0].conflicts, [2]);
  assert.equal(result.rounds[0].results.length, 1);
});

for (const faults of [["a", "b"], ["b", "a"]]) {
  test("one regression slot can cover multiple surviving mutations " + faults.join(","), async t => {
    const p = promotion(t);
    p.retain.faults = faults;
    const replay = p.retain.replay;
    p.retain.replay = data => {
      if (!data.fault) return replay(data);
      const ids = data.tests.map(x => x.id);
      const cut = data.phase === "mutation" && data.fault === "b" ? 1 : 0;
      return { passed: ids.slice(0, cut), failed: ids.slice(cut), evidence: "assertions",
        project: data.phase === "confirm" ? "KILLED" : "SURVIVED" };
    };
    const result = await p.check();
    assert.equal(result.status, "PASS");
    assert.match(p.contents(), /\/\/ \[2\]/);
    assert.equal(result.retention.log.filter(x => x.phase === "confirm").length, 2);
  });
}

test("repair eligibility filters feedback without clearing ambiguous failures", async t => {
  const p = promotion(t);
  p.cases.observe = () => "[0,0,2]";
  p.cases.repairable = ([x], expected, actual) => x === 2 && expected === 2 && actual === 0;
  let sent;
  const r = await p.check({ repair: ({ failures }) => { sent = failures[0]; } });
  assert.deepEqual(sent.failed, [2]);
  assert.equal(sent.deferred, undefined);
  assert.deepEqual(sent.protect, [3]);
  assert.deepEqual(r.rounds[0].results[1].failed, [1, 2]);
  assert.equal(r.status, "FAIL");
});

test("partial retention skips ambiguous repairs and excludes conflicts and failures", async t => {
  const p = promotion(t);
  p.cases.propose = () => "[[1],[2],[3],[4]]";
  p.cases.reference = () => "[2,2,2,2]";
  p.cases.observe = () => "[0,0,2,2]";
  p.cases.consistent = ([x]) => x !== 1;
  p.cases.repairable = () => false;
  p.retain.partial = true;
  const r = await p.check({ repair: () => assert.fail() });
  assert.equal(r.repairs, 0);
  assert.equal(r.status, "FAIL");
  assert.deepEqual(r.retention.independent.failed, [2]);
  assert.deepEqual(r.rounds[0].results[1].deferred, [2]);
  assert.match(p.contents(), /\/\/ \[4\]/);
  assert.doesNotMatch(p.contents(), /\/\/ \[[12]\]/);
});

test("partial retention blocks changed failures and invalid repair evidence", async t => {
  for (const invalid of [false, true]) {
    const p = promotion(t);
    p.retain.partial = true;
    let n = 0;
    p.cases.observe = () => n++ ? "[0,0,2]" : "[0,2,2]";
    p.cases.repairable = () => invalid ? null : false;
    const r = await p.check({});
    assert.equal(r.status, "BLOCKED");
    if (invalid) assert.equal(p.contents(), p.original);
    else assert.equal(n, 2);
  }
});

test("adaptive mutation probes active boundaries beyond the first 64 rows", async t => {
  const p = promotion(t);
  const values = Array.from({ length: 80 }, (_, i) => "v" + i);
  p.cases = { ...p.cases, propose: undefined, valid: () => true, lowCost: true,
    interpret: () => JSON.stringify([values.slice(0, 8), values.slice(8, 16), [1, 2]]) };
  const oracle = rows => JSON.stringify(rows.map((_, i) => i === 70 ? "https://x/?%4A=%2F" : "ok"));
  p.cases.reference = oracle;
  p.cases.observe = rows => oracle(rows);
  p.retain.faults = "adaptive";
  p.retain.replay = ({ phase, tests }) => {
    const hits = tests.filter(x => phase === "mutation" && x.number === 71).map(x => x.id);
    return { passed: tests.map(x => x.id).filter(id => !hits.includes(id)), failed: hits, project: "KILLED", evidence: phase };
  };
  const r = await p.check({ cases: p.cases });
  assert.equal(r.status, "PASS");
  const probes = r.retention.log.filter(x => x.phase === "mutation");
  assert.deepEqual(probes.map(x => x.fault).sort(), ["drop-query", "key-case", "strip-slash", "value-case"]);
  assert.ok(probes.every(x => x.failed.length === 1 && x.passed.length < 64));
});

test("invalid repair evidence stops other failing routes without requiring checkpoints", async t => {
  const { verifyChange } = require("../../skills/feature-acceptance/scripts/change-loop.cjs");
  const p = promotion(t);
  let calls = 0;
  const checks = ["invalid", "valid"].map(id => ({
    id, paths: ["index.js"], run: () => pass, highRisk: true,
    cases: { ...p.cases, observe: () => "[0,2,2]", repairable: () => id === "valid" ? true : null },
  }));
  const r = await verifyChange({ root: p.root, checks, repair: () => { calls++; } });
  assert.equal(calls, 0);
  assert.equal(r.status, "BLOCKED");
});

test("premise checks equivalent removed keys before spending a repair", async t => {
  const p = promotion(t);
  const input = "https://example.com/?z=%2f&%2F=%3a";
  const settings = { removeQueryParameters: ["/"], sortQueryParameters: false };
  const expected = rows => JSON.stringify(rows.map(() => "z=%2F"));
  const observe = rows => JSON.stringify(rows.map(() => "z=%2f"));
  const cases = {
    contract: "removed key spelling is immaterial", valid: () => true, lowCost: true,
    interpret: () => JSON.stringify([[input, input + "#x"], [settings]]),
    reference: expected, observe, consistent: ([s]) => s.includes("&%2F="),
    repairable: () => true, premise: "removed-query-keys",
  };
  const r = await p.check({ cases, retain: undefined, repair: () => assert.fail() });
  assert.equal(r.repairs, 0);
  assert.equal(r.status, "FAIL");
  const check = r.rounds[0].results[1];
  assert.deepEqual(check.deferred, [1, 2]);
  assert.ok(check.probes.variants >= 2);
});

test("premise replay blocks unstable behavior and preserves repeatable failures", async t => {
  for (const stable of [true, false]) {
    const p = promotion(t);
    let count = 0;
    const cases = { ...p.cases, premise: true, lowCost: true, valid: () => true,
      propose: undefined, interpret: () => '[["a","b"]]', reference: rows => JSON.stringify(rows.map(() => 2)),
      observe: rows => { count++; return JSON.stringify(rows.map((_, i) => !i && (count === 1 || stable) ? 0 : 2)); } };
    const r = await p.check({ cases, retain: undefined, repair: () => {} });
    assert.equal(count, 2);
    assert.equal(r.repairs, stable ? 1 : 0);
    assert.equal(r.status, stable ? "FAIL" : "BLOCKED");
  }
});

test("impact upgrades shared production callers and changed export shape only", async t => {
  const { run, git, write } = repo(t);
  write("one.js", "const a = require('./index');");
  write("two.ts", "import x from './index.js';");
  git("add", "one.js", "two.ts");
  git("-c", "user.name=test", "-c", "user.email=test@example.invalid", "commit", "-qm", "clients");
  assert.equal((await run({})).plans[0].reason, "shared dependency");
  const single = repo(t);
  single.write("index.js", "export function foo(x, y) { return x + y; }");
  assert.equal((await single.run({})).plans[0].reason, "public signature");
});

test("reusable verification data replays passing rows only and rejects stale scopes", async t => {
  const { replayVerification } = require("../../skills/feature-acceptance/scripts/change-loop.cjs");
  const p = promotion(t);
  let tool;
  p.cases.tool = { scope: "library@1", save: x => { tool = x; } };
  p.cases.observe = () => "[0,2,2]";
  p.cases.consistent = ([n]) => n !== 2;
  assert.equal((await p.check({ retain: undefined })).status, "FAIL");
  assert.ok(tool);
  const replay = (scope, value) => replayVerification(tool, { scope, contract: p.cases.contract,
    observe(rows) { assert.deepEqual(rows, [[3]]); return JSON.stringify([value]); } });
  assert.equal((await replay("library@1", 2)).status, "PASS");
  assert.equal((await replay("library@1", 1)).status, "FAIL");
  await assert.rejects(replay("library@2", 2));
  tool.data += " ";
  await assert.rejects(replay("library@1", 2));
});

test("blind ablation keeps only measured gains without regressions or unrelated activation", async () => {
  const { experiment } = require("../first-pass/ablation.js");
  const run = score => experiment({ tasks: ["work", "small"], controls: ["small"], features: ["guard","noise"],
    repeat: 2, run: (task, enabled) => ({ work: task === "work", guard: enabled.includes("guard"), noise: enabled.includes("noise") }),
    judge: score });
  const r = await run(({work, guard, noise}) => ({
    passed: !work || guard, detected: work && guard ? 1 : 0, calls: noise ? 1 : 0, cost: 2,
  }));
  assert.deepEqual(r.keep, ["guard"]);
  assert.equal(r.rows.length, 16);
  await assert.rejects(run(() => ({ passed: true, detected: NaN, calls: 0, cost: 0 })));
});

test("premise escapes plain deleted keys and handles rejected variant filters", async t => {
  for (const reject of [false, true]) {
    const p = promotion(t);
    const settings = { removeQueryParameters: ["J"] };
    const cases = {
      contract: "ignore removed J", lowCost: true, premise: "removed-query-keys",
      interpret: () => JSON.stringify([["?J=x&v=2", "?J=x&v=3"], [settings]]),
      reference: rows => JSON.stringify(rows.map(() => 1)),
      observe: rows => JSON.stringify(rows.map(() => 2)),
      consistent: ([s]) => !s.startsWith("?%4a="),
      valid: ([s]) => reject && s.startsWith("?%") ? Promise.reject(Error("bad filter")) : true,
    };
    const r = await p.check({ cases, retain: undefined, repair: () => assert.fail() });
    assert.equal(r.repairs, 0);
    assert.equal(r.status, reject ? "BLOCKED" : "FAIL");
    if (!reject) assert.deepEqual(r.rounds[0].results[1].deferred, [1, 2]);
  }
});

test("blind ablation never promotes over a missing baseline", async () => {
  const { experiment } = require("../first-pass/ablation.js");
  await assert.rejects(experiment({
    tasks: ["work", "control"], controls: ["control"], features: ["guard"], repeat: 2,
    run: (_, enabled) => enabled.length ? { ok: true } : undefined,
    judge: data => ({ passed: !!data, detected: 0, calls: 0, cost: 0 }),
  }), /Missing artifact/);
});
