"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { createHarnessContext } = require("./core");
const { SCENARIOS_PATH, validateScenarios, runScenarioChecks } = require("./scenario-checks");
const { buildSampleRecord } = require("../eval-scenarios");

const root = path.resolve(__dirname, "../..");
const context = createHarnessContext(root);
runScenarioChecks(context);
assert.deepEqual(context.errors, [], `scenario checks failed:\n${context.errors.join("\n")}`);

const data = JSON.parse(fs.readFileSync(path.join(root, SCENARIOS_PATH), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(root, "harness/manifest.json"), "utf8"));

function checkMutation(id, changes, read = context.read) {
  const scenarios = data.scenarios.map((s) => (s.id === id ? { ...s, ...changes } : s));
  return validateScenarios({ ...data, scenarios }, { exists: context.exists, read, manifest });
}

for (const expectedLane of ["INVALID", "none", "review", "delivery-parallel"]) {
  assert.match(checkMutation("direct-small-change", { expectedLane }).join("\n"), /expectedLane/);
}
assert.match(checkMutation("parallel-frontier-tickets", { expectedLane: "direct" }).join("\n"), /expectedLane/);
for (const scenario of data.scenarios.filter((s) => s.expectedReference)) {
  const { id, expectedReference } = scenario;
  for (const body of ["", "Unrelated documentation"]) {
    const errors = checkMutation(id, {}, (key) => key === expectedReference ? body : context.read(key));
    assert.ok(errors.some((error) => error.includes(expectedReference)), id);
  }
  const unlinked = checkMutation(id, {}, (key) =>
    key === scenario.expectedTarget ? context.read(key).replaceAll(path.basename(expectedReference), "other.md") : context.read(key));
  assert.ok(unlinked.some((error) => error.includes(expectedReference)), id);
}
assert.match(checkMutation("direct-small-change", { requiredSignals: [null] }).join("\n"), /requiredSignals/);

const unmapped = checkMutation("direct-small-change", { expectedTarget: "skills/nonexistent/SKILL.md" });
assert.match(unmapped.join("\n"), /invalid expectedLane/);
const missing = validateScenarios(data, {
  exists: (key) => key !== "skills/implement/SKILL.md" && context.exists(key),
  read: context.read, manifest,
});
assert.ok(missing.some((e) => e.includes("does not exist")), "missing target must fail");

// Negative test: too few scenarios must fail
const tooFewErrors = validateScenarios(
  { schemaVersion: 1, scenarios: data.scenarios.slice(0, 5) },
  { exists: context.exists, read: context.read, manifest },
);
assert.ok(tooFewErrors.some((e) => e.includes("at least")), "too few scenarios must fail");

// Exercise selection and preview without requiring a model on any platform.
function preview(...args) {
  const result = spawnSync(process.execPath, ["scripts/eval-scenarios.js", "--dry-run", ...args], {
    cwd: root, encoding: "utf8",
  });
  assert.ifError(result.error);
  return result;
}

const unknown = preview("--id", "direct-small-chang");
assert.equal(unknown.status, 1, unknown.stdout);
assert.match(unknown.stderr, /direct-small-chang/);
assert.doesNotMatch(unknown.stdout, /passed/);

const dry = preview("--id", "direct-small-change", "--repeat", "3");
assert.equal(dry.status, 0, dry.stderr);
assert.match(dry.stdout, /\[dry-run\] direct-small-change/);
assert.match(dry.stdout, /1 scenario\(s\) selected, 0 executed/);
assert.doesNotMatch(dry.stdout, /passed/);

const limited = preview("--limit", "2");
assert.equal(limited.status, 0, limited.stderr);
assert.equal(limited.stdout.match(/^\[dry-run\]/gm)?.length, 2);

for (const args of [
  ["--host", "--dry-run", "--host", "claude"],
  ["--id"], ["--id", ""], ["--id", "--repeat", "2"],
  ["--limit"], ["--limit", "0"], ["--limit", "-1"], ["--limit", "1.5"], ["--limit", "bad"],
  ["--repeat", "0"], ["--repeat", "9007199254740992"],
  ["--out"], ["--out", ""], ["--out", "--arm", "candidate"], ["--arm"], ["--run-id"],
]) {
  const invalid = preview(...args);
  assert.equal(invalid.status, 1, args.join(" "));
  assert.match(invalid.stderr, new RegExp(args[0]));
  assert.equal(invalid.stdout, "");
}

const sampleRecord = buildSampleRecord({
  runId: "test-run",
  arm: "candidate",
  host: "claude",
  model: null,
  reasoningEffort: null,
  task: "direct-small-change",
  attempt: 1,
  startedAt: "2026-01-01T00:00:00.000Z",
  durationMs: 5,
  hostExitCode: 0,
  hostFailed: false,
  expectedTarget: "skills/implement/SKILL.md",
  target: "skills/implement/SKILL.md",
  diagnostic: "",
});
assert.equal(sampleRecord.schemaVersion, 1);
assert.equal(sampleRecord.kind, "routing");
assert.equal(sampleRecord.routeCorrect, true);
assert.equal(sampleRecord.status, "pass");
const hostFailedRecord = buildSampleRecord({ ...sampleRecord, task: "x", attempt: 1, startedAt: "", durationMs: 0,
  hostExitCode: null, hostFailed: true, expectedTarget: "a", target: null, diagnostic: "e" });
assert.equal(hostFailedRecord.status, "host-error");
assert.equal(hostFailedRecord.routeCorrect, null);

const dryOut = path.join(os.tmpdir(), `cew-eval-dry-${process.pid}.jsonl`);
fs.rmSync(dryOut, { force: true });
const dryWithOut = preview("--id", "direct-small-change", "--out", dryOut, "--arm", "candidate");
assert.equal(dryWithOut.status, 0, dryWithOut.stderr);
assert.equal(fs.existsSync(dryOut), false, "--dry-run must not write records");

// Exercise the evaluator CLI with a stand-in executable at the external host boundary.
function checkEvalCli() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), "cew-eval-test-"));
  const stub = `#!/usr/bin/env node
const fs = require("node:fs");
fs.writeFileSync(process.env.PROMPT_FILE, process.argv.at(-1));
const output = process.argv.indexOf("--output-last-message");
const samples = JSON.parse(fs.readFileSync(process.env.SAMPLES_FILE, "utf8"));
const { final, hostStatus = 0, diagnostics = "" } = samples.shift();
fs.writeFileSync(process.env.SAMPLES_FILE, JSON.stringify(samples));
if (output >= 0) fs.writeFileSync(process.argv[output + 1], final);
process.stdout.write(output >= 0 ? process.env.DECOY : final);
process.stderr.write(diagnostics);
process.exitCode = hostStatus;
`;
  const promptFile = path.join(bin, "prompt.txt");
  const samplesFile = path.join(bin, "samples.json");
  try {
    for (const host of ["claude", "codex"]) {
      fs.writeFileSync(path.join(bin, host), stub, { mode: 0o755 });
    }
    const target = "skills/implement/SKILL.md";
    const correct = JSON.stringify({ target });
    const excluded = JSON.stringify({ target: "NONE", reason: `Do not choose ${target}` });
    const runSamples = (host, id, samples, verdict, extraArgs = []) => {
      fs.writeFileSync(samplesFile, JSON.stringify(samples));
      const args = ["scripts/eval-scenarios.js", "--host", host, "--id", id, ...extraArgs];
      if (samples.length > 1) args.push("--repeat", String(samples.length));
      const result = spawnSync(process.execPath, args, {
        cwd: root, encoding: "utf8",
        env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH,
          SAMPLES_FILE: samplesFile, PROMPT_FILE: promptFile, DECOY: correct },
      });
      assert.ifError(result.error);
      assert.equal(result.status, verdict === "PASS" ? 0 : 1, `${host} ${id}: ${result.stdout} ${result.stderr}`);
      assert.ok(result.stdout.startsWith(`${verdict} ${id} `), result.stdout);
      assert.deepEqual(JSON.parse(fs.readFileSync(samplesFile, "utf8")), []);
      return result.stdout;
    };
    const run = (host, id, final, expectedStatus, diagnostics = "", hostStatus = 0) =>
      runSamples(host, id, [{ final, diagnostics, hostStatus }], expectedStatus === 0 ? "PASS" : "FAIL");
    for (const host of ["claude", "codex"]) {
      run(host, "direct-small-change", excluded, 1, correct);
      run(host, "direct-small-change", `Rejected example: ${correct}. Final choice: NONE.`, 1);
      const fence = "`".repeat(3);
      run(host, "direct-small-change", [fence + "json", correct, fence].join("\r\n"), 0);
      run(host, "direct-small-change", [fence, correct, fence].join("\n"), 0);
      run(host, "direct-small-change", [fence + "json", correct].join("\n"), 1);
      run(host, "direct-small-change", [correct, fence].join("\n"), 1);
      run(host, "direct-small-change", [correct, correct].join("\n"), 1);
      run(host, "direct-small-change", "NONE. Do not choose implement.", 1);
      run(host, "direct-small-change", "{}", 1, correct);
      run(host, "direct-small-change", correct, 0);
      const prompt = fs.readFileSync(promptFile, "utf8");
      assert.ok(!prompt.includes("第一个 Skill 或规则"), "the host question must not ask for the first routing hop");
      assert.ok(!prompt.includes(target), "keep the expected answer out of the host prompt");
      const router = JSON.stringify({ target: "skills/using-superpowers/SKILL.md" });
      run(host, "direct-small-change", router, 1);
      run(host, "workflow-advice", router, 0);
      const right = { final: correct };
      const wrong = { final: router };
      const repeat = (samples, verdict) => runSamples(host, "direct-small-change", samples, verdict);
      repeat([right, right], "PASS");
      repeat([wrong, wrong], "FAIL");
      repeat([right, wrong], "UNSTABLE");
      assert.match(repeat([right, { final: "", hostStatus: 1 }], "FAIL"), /host-error/);
      assert.match(repeat([right, { final: "{}" }], "FAIL"), /invalid-answer/);
      const incomplete = repeat([right, wrong, { final: "invalid" }, { final: correct, hostStatus: 1 }], "FAIL");
      assert.match(incomplete, /invalid-answer/);
      assert.match(incomplete, /host-error/);
      run(host, "direct-small-change", correct, 1, "", 1);
      run(host, "non-eng-translate", JSON.stringify({ target: "NONE" }), 0);
      const debug = JSON.stringify({ target: "skills/systematic-debugging/SKILL.md" });
      const acceptance = JSON.stringify({ target: "skills/feature-acceptance/SKILL.md" });
      run(host, "e2e-flaky-fix", debug, 0);
      run(host, "e2e-flaky-fix", acceptance, 1);
      run(host, "e2e-playwright-tests", acceptance, 0);
      const outPath = path.join(bin, `${host}-records.jsonl`);
      runSamples(host, "direct-small-change", [{ final: correct }], "PASS",
        ["--out", outPath, "--arm", "smoke", "--run-id", "rid", "--model", "m", "--reasoning", "low"]);
      const record = JSON.parse(fs.readFileSync(outPath, "utf8").trim());
      assert.equal(record.kind, "routing");
      assert.equal(record.arm, "smoke");
      assert.equal(record.task, "direct-small-change");
      assert.equal(record.routeCorrect, true);
      assert.equal(record.model, "m");
      assert.equal(record.reasoningEffort, "low");
    }
  } finally {
    fs.rmSync(bin, { recursive: true, force: true });
  }
}

// These executable shims use POSIX shebangs, as do the Linux and macOS CI jobs.
if (process.platform !== "win32") checkEvalCli();

console.log(`Scenario checks tests passed (${data.scenarios.length} routing scenarios verified).`);
