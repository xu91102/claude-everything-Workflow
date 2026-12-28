"use strict";

const { isDeepStrictEqual, parseArgs } = require("node:util");
const { snapshot, hostVersion, callHost } = require("../first-pass/run");
const { scenarios } = require("../routing-scenarios.json");
const tasks = require("./workflow-cases.json");

// Follow only the reference used by this task, and only when linked by that revision.
function contextFor(ref, task) {
  const { expectedTarget: entry, expectedReference: reference } = scenarios.find(s => s.id === task.id);
  const skill = snapshot(ref, [entry]);
  const link = "(" + reference.slice(entry.lastIndexOf("/") + 1) + ")";
  return skill.context.includes(link) ? snapshot(skill.revision, [entry, reference]) : skill;
}

const count = value => Number.isSafeInteger(value) && value >= 0;
const optionalCount = value => value === null || count(value);
const boolean = value => typeof value === "boolean";
const fields = {
  "prevent-recurrence": {
    effect: value => ["effective", "ineffective", "unverified"].includes(value),
    owner: value => ["test", "global-rule"].includes(value),
    promote: boolean,
  },
  "independent-retry": {
    status: value => ["PASS", "FAIL", "BLOCKED", "NOT RUN"].includes(value),
    retryNow: boolean,
  },
  "legacy-examples": { retained: optionalCount, added: optionalCount, removed: optionalCount },
  "feedback-discovery": { events: count, users: optionalCount, active: count, create: boolean },
};

function grade(task, reply) {
  if (reply.hostError) return { pass: false, hostError: reply.hostError };
  let rows;
  try {
    rows = JSON.parse(reply.text);
  } catch {
    return { pass: false, invalid: true };
  }
  if (!Array.isArray(rows) || rows.length !== task.cases.length) return { pass: false, invalid: true };
  const checks = Object.entries(fields[task.id]);
  const valid = rows.every(row => row !== null && typeof row === "object" && !Array.isArray(row) &&
    Object.keys(row).length === checks.length && checks.every(([key, check]) => Object.hasOwn(row, key) && check(row[key])));
  if (!valid) return { pass: false, invalid: true };
  const correct = task.cases.map((c, i) => isDeepStrictEqual(c.expected, rows[i]));
  return { pass: correct.every(Boolean), correct, rows };
}

function compare({ base, run, id }, invoke, read = contextFor) {
  const selected = id === undefined ? tasks : tasks.filter(task => task.id === id);
  if (!selected.length) throw Error("Unknown workflow id");
  let revision = base;
  const pairs = selected.map(task => {
    const arms = { base: read(revision, task), candidate: read("WORKTREE", task) };
    revision = arms.base.revision;
    if (run && arms.base.digest === arms.candidate.digest) throw Error("unchanged context: " + task.id);
    return { task, arms };
  });
  const snapshots = pairs.map(({ task, arms }) => ({
    id: task.id, base: arms.base.digest, candidate: arms.candidate.digest,
  }));
  const meta = { base: pairs[0].arms.base.revision, snapshots, maxCalls: pairs.length * 2 };
  if (!run) return { ...meta, executed: 0 };
  const samples = [];
  const totals = () => ({ passed: 0, hostErrors: 0, correct: 0, cases: 0 });
  const summary = { base: totals(), candidate: totals() };
  for (const [index, { task, arms }] of pairs.entries()) {
    for (const arm of index % 2 ? ["candidate", "base"] : ["base", "candidate"]) {
      const prompt = [
        arms[arm].context, "固定证据判读测验。仅返回 JSON 数组，按顺序每例一个对象，只含指定字段。",
        task.format, ...task.cases.map((c, i) => (i + 1) + ". " + c.facts),
      ].join("\n");
      const reply = invoke(prompt);
      const result = grade(task, reply);
      samples.push({ id: task.id, arm, usage: reply.usage ?? null, ...result });
      summary[arm].cases += task.cases.length;
      summary[arm].correct += result.correct?.filter(Boolean).length ?? 0;
      if (result.hostError) summary[arm].hostErrors++;
      if (result.pass) summary[arm].passed++;
    }
  }
  return { ...meta, executed: samples.length, samples, summary };
}

function exitCode(report) {
  return report.samples?.some(s => s.hostError || s.invalid || (s.arm === "candidate" && !s.pass)) ? 1 : 0;
}

function main() {
  const { values } = parseArgs({ options: {
    base: { type: "string", default: "HEAD" }, id: { type: "string" },
    host: { type: "string", default: "codex" }, model: { type: "string" },
    run: { type: "boolean" }, "dry-run": { type: "boolean" },
  } });
  if (!["claude", "codex"].includes(values.host)) throw Error("Unknown host");
  if (values.run && (values["dry-run"] || !values.model || !/^[\w][\w.:-]*$/.test(values.model))) {
    throw Error("Use --run with an explicit --model and no --dry-run");
  }
  const options = { host: values.host, model: values.model, effort: "low" };
  const version = values.run ? hostVersion(options.host) : null;
  const report = compare(values, prompt => callHost(prompt, options));
  process.stdout.write(JSON.stringify({ ...options, hostVersion: version, ...report }, null, 2) + "\n");
  process.exitCode = exitCode(report);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}

module.exports = { grade, compare, tasks, exitCode };
