"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const root = path.resolve(__dirname, "../..");
const skill = "skills/continuous-learning-v2";
const observer = `${skill}/hooks/observe-v2.js`;

function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "cew-learning-"));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const data = path.join(cwd, "data");
  const config = { homunculus: { data_root: data } };
  const configPath = path.join(cwd, skill, "config.json");
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(config));
  return { cwd, data };
}

function run(cwd, script, args, input) {
  const result = spawnSync(process.execPath, [path.join(root, script), ...args], {
    cwd, input, encoding: "utf8", env: { ...process.env, HOME: cwd, USERPROFILE: cwd, XDG_DATA_HOME: cwd },
    timeout: 10000,
  });
  assert.ifError(result.error);
  return result;
}

function writeInstinct(base, filename, confidence) {
  const directory = path.join(base, "personal");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, filename), `---\nconfidence: ${confidence}\n---\nA fixture instinct.\n`);
}

test("review keeps boolean-looking legacy identifiers and domains as strings", (t) => {
  const { cwd, data } = fixture(t);
  const dir = path.join(data, "projects/example/instincts/personal");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "legacy.md"), '---\nid: "false"\ndomain: "true"\nconfidence: 0.8\n---\n');
  const review = run(cwd, "scripts/learning/review-confidence.js", ["--project-id", "example", "--json", "--scope", "project"]);
  assert.equal(review.status, 0, review.stderr);
  const [record] = JSON.parse(review.stdout).instincts;
  assert.equal(record.id, "false");
  assert.equal(record.domain, "true");
  assert.equal(Object.hasOwn(record, "attribution"), false);
});

test("review and promotion agree on boolean-looking attribution text", (t) => {
  const { cwd, data } = fixture(t);
  const dir = path.join(data, "projects/example/instincts/personal");
  fs.mkdirSync(dir, { recursive: true });
  const content = [
    "---", "confidence: 0.8", "component: flags", 'trigger: "false"', 'change: "true"',
    "evidence: report#1,report#2", "verdict: helped", "rollback: revert", "---", "local",
  ].join("\n");
  fs.writeFileSync(path.join(dir, "flags.md"), content);
  const args = ["--project-id", "example"];
  const review = run(cwd, "scripts/learning/review-confidence.js", [...args, "--json", "--scope", "project"]);
  assert.equal(review.status, 0, review.stderr);
  assert.equal(JSON.parse(review.stdout).instincts[0].attribution.verdict, "helped");
  const preview = run(cwd, "scripts/learning/promote.js", [...args, "--dry-run"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /flags\.md/);
  assert.equal(fs.existsSync(path.join(data, "global")), false);
});

test("review and preview retain quoted numeric attribution text without accepting untyped numbers", (t) => {
  const { cwd, data } = fixture(t);
  const dir = path.join(data, "projects/example/instincts/personal");
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, trigger] of [["quoted", '"429"'], ["bare", "429"]]) {
    const content = [
      "---", 'confidence: "0.8"', "component: http", "trigger: " + trigger,
      "change: '001'", "rollback: revert", "evidence: report#1,report#2",
      'token_delta: "-10"', "verdict: helped", "---", "local",
    ].join("\n");
    fs.writeFileSync(path.join(dir, name + ".md"), content);
  }
  const args = ["--project-id", "example"];
  const review = run(cwd, "scripts/learning/review-confidence.js", [...args, "--json", "--scope", "project"]);
  assert.equal(review.status, 0, review.stderr);
  const { instincts } = JSON.parse(review.stdout);
  const quoted = instincts.find(i => i.id === "quoted");
  assert.equal(quoted.attribution.trigger, "429");
  assert.equal(quoted.attribution.change, "001");
  assert.equal(quoted.attribution.verdict, "helped");
  assert.equal(quoted.attribution.token_delta, -10);
  assert.equal(quoted.confidence, 0.8);
  assert.equal(instincts.find(i => i.id === "bare").attribution.verdict, "confounded");
  const preview = run(cwd, "scripts/learning/promote.js", [...args, "--dry-run"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /quoted\.md/);
  assert.doesNotMatch(preview.stdout, /bare\.md/);
  assert.equal(fs.existsSync(path.join(data, "global")), false);
});

test("review retains counterexamples and promotion filters attribution even at high confidence", (t) => {
  const { cwd, data } = fixture(t);
  const dir = path.join(data, "projects/example/instincts/personal");
  fs.mkdirSync(dir, { recursive: true });
  for (const verdict of ["helped", "hurt", "no observed effect", "confounded", "unknown", "incomplete", "duplicate", "insufficient-samples"]) {
    const fields = [
      "confidence: 0.9", "component: tdd", "trigger: loop", "change: bounded mock",
      "rollback: revert", "token_delta: -10", "verdict: " + (["duplicate", "incomplete"].includes(verdict) ? "helped" : verdict),
    ];
    if (verdict === "duplicate") fields.push("evidence: report#1, report#1");
    else if (verdict !== "incomplete") fields.push("evidence: report#1,report#2");
    fs.writeFileSync(path.join(dir, verdict + ".md"), ["---", ...fields, "---", "local"].join("\n"));
  }
  const args = ["--project-id", "example"];
  const review = run(cwd, "scripts/learning/review-confidence.js", [...args, "--json", "--scope", "project"]);
  assert.equal(review.status, 0, review.stderr);
  const { instincts } = JSON.parse(review.stdout);
  assert.equal(instincts.length, 8);
  const hurt = instincts.find(i => i.id === "hurt");
  assert.equal(hurt.attribution.verdict, "hurt");
  assert.equal(hurt.attribution.token_delta, -10);
  assert.equal(hurt.attribution.evidence, "report#1,report#2");
  assert.equal(instincts.find(i => i.id === "incomplete").attribution.verdict, "confounded");
  assert.equal(instincts.find(i => i.id === "duplicate").attribution.verdict, "confounded");
  assert.equal(instincts.find(i => i.id === "insufficient-samples").attribution.verdict, "confounded");
  assert.equal(fs.existsSync(path.join(data, "global")), false);
  for (const flag of ["--dry-run", "--apply"]) {
    const result = run(cwd, "scripts/learning/promote.js", [...args, flag]);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /helped\.md/);
    assert.doesNotMatch(result.stdout, /hurt\.md|unknown\.md|confounded\.md|incomplete\.md|effect\.md|insufficient-samples\.md/);
  }
  assert.deepEqual(fs.readdirSync(path.join(data, "global/instincts/personal")), ["helped.md"]);
  assert.equal(fs.readdirSync(dir).length, 8);
});

test("project migration preview creates neither registry nor instinct files", (t) => {
  const { cwd, data } = fixture(t);
  const legacy = path.join(cwd, "legacy");
  writeInstinct(legacy, "keep.md", 0.8);
  const args = ["--source", legacy];
  for (const flags of [[], ["--dry-run"]]) {
    const preview = run(cwd, "scripts/learning/migrate-homunculus.js", [...args, ...flags]);
    assert.equal(preview.status, 0, preview.stderr);
    assert.match(preview.stdout, /keep\.md/);
    assert.equal(fs.existsSync(data), false);
  }
  const applied = run(cwd, "scripts/learning/migrate-homunculus.js", [...args, "--apply"]);
  assert.equal(applied.status, 0, applied.stderr);
  const registry = JSON.parse(fs.readFileSync(path.join(data, "projects.json"), "utf8"));
  const [id] = Object.keys(registry.projects);
  assert.equal(fs.existsSync(path.join(data, "projects", id, "instincts/personal/keep.md")), true);
});

test("conflicting preview and apply flags are rejected without writes", (t) => {
  const { cwd, data } = fixture(t);
  const instincts = path.join(data, "projects/example/instincts");
  writeInstinct(instincts, "candidate.md", 0.8);
  const commands = [
    ["scripts/learning/migrate-homunculus.js", "--source", instincts],
    ["scripts/learning/promote.js", "--project-id", "example"],
  ];
  for (const [script, ...args] of commands) {
    const result = run(cwd, script, [...args, "--dry-run", "--apply"]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--dry-run.*--apply/);
    assert.deepEqual(fs.readdirSync(data), ["projects"]);
    assert.deepEqual(fs.readdirSync(path.join(data, "projects")), ["example"]);
  }
});

test("an invalid promotion threshold fails before any global write", (t) => {
  const { cwd, data } = fixture(t);
  writeInstinct(path.join(data, "projects/example/instincts"), "candidate.md", 0.8);
  for (const value of [[], [""], ["abc"], ["0.4oops"], ["0x0"], ["Infinity"], ["-0.1"], ["1.1"]]) {
    const result = run(cwd, "scripts/learning/promote.js",
      ["--project-id", "example", "--apply", "--min-confidence", ...value]);
    assert.notEqual(result.status, 0, JSON.stringify(value));
    assert.match(result.stderr, /--min-confidence/);
    assert.equal(fs.existsSync(path.join(data, "global")), false);
  }
  for (const flags of [["--min-confidence=abc"], ["--min-confidence", "0.7", "--min-confidence", "abc"]]) {
    const result = run(cwd, "scripts/learning/promote.js", ["--project-id", "example", "--apply", ...flags]);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /--min-confidence/);
    assert.equal(fs.existsSync(path.join(data, "global")), false);
  }
});

test("promotion copies only candidates with a valid confidence at or above the threshold", (t) => {
  const { cwd, data } = fixture(t);
  const instincts = path.join(data, "projects/example/instincts");
  writeInstinct(instincts, "at-threshold.md", 0.7);
  writeInstinct(instincts, "low.md", 0.6);
  writeInstinct(instincts, "malformed.md", "0.9oops");
  writeInstinct(instincts, "out-of-range.md", 1.5);
  const args = ["--project-id", "example", "--min-confidence", "0.7"];
  const preview = run(cwd, "scripts/learning/promote.js", [...args, "--dry-run"]);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(fs.existsSync(path.join(data, "global")), false);
  const result = run(cwd, "scripts/learning/promote.js", [...args, "--apply"]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(fs.readdirSync(path.join(data, "global/instincts/personal")), ["at-threshold.md"]);
});

test("observation leaves the profile untouched with default, missing or invalid config", (t) => {
  const { cwd } = fixture(t);
  const configPath = path.join(cwd, ".claude", skill, "config.json");
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  const input = JSON.stringify({ tool: "Edit", tool_name: "Edit", cwd, session_id: "fixture" });
  const shipped = fs.readFileSync(path.join(root, skill, "config.json"), "utf8");
  for (const config of [null, "{", shipped, '{"observation":{"enabled":"false"}}', "null"]) {
    if (config !== null) fs.writeFileSync(configPath, config);
    const result = run(cwd, observer, ["post"], input);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(fs.readdirSync(cwd).sort(), [".claude", "skills"]);
    assert.deepEqual(fs.readdirSync(path.join(cwd, ".claude")), ["skills"]);
  }
});
