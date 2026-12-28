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
