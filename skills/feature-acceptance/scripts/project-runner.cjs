"use strict";

const { spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");

// Explicit local execution is for a trusted, isolated project. Never use npx,
// npm lifecycle hooks, command interpolation or a tool from a parent project.
function runLocal(entry, { root, requiredIds }) {
  const { framework, file } = entry;
  const python = framework === "pytest";
  const command = python ? (process.platform === "win32" ? "python" : "python3") : process.execPath;
  const local = (...names) => path.join(root, "node_modules", ...names);
  const args = {
    "node:test": ["--test", "--test-reporter=tap"],
    ava: [local("ava", "entrypoints", "cli.mjs"), "--tap", "--no-cache"],
    jest: [local("jest", "bin", "jest.js"), "--runInBand", "--json"],
    vitest: [local("vitest", "vitest.mjs"), "run", "--reporter=json"],
    pytest: ["-B", "-m", "pytest", "-q", "-p", "no:cacheprovider"],
  }[framework];
  if (!args) return { status: "BLOCKED", evidence: "Custom entry requires an authorized host" };
  if (file) args.push(file);
  const result = spawnSync(command, args, {
    cwd: root, encoding: "utf8", timeout: 120000, maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, NODE_TEST_CONTEXT: undefined, CI: "1", NO_COLOR: "1" },
  });
  const report = verdict(framework, result, root, entry.exact ? file : undefined);
  if (requiredIds && report.status === "PASS") {
    const names = framework === "jest" || framework === "vitest"
      ? JSON.parse(result.stdout).testResults.flatMap(suite =>
        suite.assertionResults.filter(item => item.status === "passed").map(item => item.title))
      : [...result.stdout.matchAll(/^ok \d+ - (cew-[0-9a-f]{24})\r?$/gm)].map(match => match[1]);
    report.passedIds = requiredIds.filter(id => names.includes(id));
  }
  return report;
}

function verdict(framework, result, root, target) {
  const { stdout, status } = result;
  const blocked = { status: "BLOCKED", evidence: framework + " unavailable or inconclusive" };
  if (result.error || ![0, 1].includes(status)) return blocked;
  let passed;
  let failed;
  if (framework === "pytest") {
    const summary = stdout.trim().split("\n").at(-1);
    passed = Number(/\b(\d+) passed/.exec(summary)?.[1] || 0);
    failed = Number(/\b(\d+) failed/.exec(summary)?.[1] || 0);
    if (failed && (stdout.match(/^E +(?:assert |AssertionError)/gm) || []).length !== failed) return blocked;
    if (/\b(?:skipped|errors?|xfailed|xpassed)\b/.test(summary)) return blocked;
  } else if (framework === "jest" || framework === "vitest") {
    const counts = JSON.parse(stdout);
    if (target && (counts.testResults.length !== 1 ||
        path.resolve(root, counts.testResults[0].name) !== path.resolve(root, target))) return blocked;
    passed = counts.numPassedTests;
    failed = counts.numFailedTests;
    if (failed) {
      const assertions = counts.testResults.flatMap(suite => suite.assertionResults)
        .filter(item => item.status === "failed");
      if (assertions.length !== failed || assertions.some(item =>
        !item.failureMessages?.some(message => /AssertionError|expect\(received\)/.test(message)))) return blocked;
    }
    if (counts.numTotalTests !== passed + failed || counts.success !== (status === 0)) return blocked;
  } else {
    const count = label => Number(new RegExp("^# " + label + " (\\d+)\\r?$", "m").exec(stdout)?.[1]);
    // Node reports a passing file-level subtest even for an empty JS file.
    if (framework === "node:test" && !stdout.split(/\r?\n/).some(line =>
      /^\s*# Subtest: .+/.test(line) && (!/\.[cm]?[jt]s$/.test(line) ||
        !fs.existsSync(path.resolve(root, line.split("Subtest: ")[1]))))) return blocked;
    passed = count("pass");
    failed = count("fail");
    if (count("tests") !== passed + failed || /^# (?:skipped|cancelled|todo) [1-9]/m.test(stdout)) return blocked;
    const diagnostic = framework === "node:test"
      ? /^ +code: ['"]ERR_ASSERTION['"]\r?$/gm : /^ +name: AssertionError\r?$/gm;
    if (failed && (stdout.match(diagnostic) || []).length !== failed) return blocked;
  }
  if (![passed, failed].every(n => Number.isSafeInteger(n) && n >= 0) ||
      !(passed + failed) || Boolean(status) !== Boolean(failed)) return blocked;
  return { status: failed ? "FAIL" : "PASS", evidence: framework + ": " + passed + " passed, " + failed + " failed" };
}

module.exports = { runLocal, verdict };
