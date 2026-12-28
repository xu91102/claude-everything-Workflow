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
