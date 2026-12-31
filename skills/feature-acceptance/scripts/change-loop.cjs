"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");

const { allowance, checkpoints } = require("./repair-control.cjs");
const { generatedCases, contractSession, replayVerification } = require("./generated-cases.cjs");

function relative(file) {
  return typeof file === "string" && !file.includes("\\") && !file.includes("\0") &&
    !path.win32.isAbsolute(file) && !file.split("/").some(p => ["", ".", ".."].includes(p));
}

function fileHash(root, file) {
  if (!relative(file)) throw Error("Unsupported filename");
  const full = path.join(root, file);
  if (fs.realpathSync(full) !== full) throw Error("Unexpected link");
  const stat = fs.lstatSync(full);
  if (!stat.isFile()) throw Error("Expected regular file");
  return [stat.mode, createHash("sha256").update(fs.readFileSync(full)).digest("hex")];
}

// Parse both modes, including the original mode for deleted or replaced links.
function diffPaths(raw) {
  const fields = raw.split("\0");
  const paths = new Map();
  for (let i = 0; i < fields.length - 1; i += 2) {
    const [modes, next] = fields[i].split(" ");
    const regular = mode => ["000000", "100644", "100755"].includes(mode);
    if (!regular(modes.slice(1)) || !regular(next) || !relative(fields[i + 1])) {
      throw Error("Unsupported change");
    }
    paths.set(fields[i + 1], next !== "000000");
  }
  return paths;
}

// Pin the comparison commit and include untracked tests without invoking diff tools.
function workspace(root, base, trackIndex) {
  const git = (...args) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    execFileSync("git", ["-C", root, ...args], { timeout: 15000, maxBuffer: 16 * 1024 * 1024 }),
  );
  if (git("rev-parse", "--show-prefix").trim()) throw Error("Expected repository root");
  const commit = ref => git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").trim();
  const pinned = commit(base);
  return () => {
    const changed = diffPaths(git("diff", "--no-ext-diff", "--no-textconv", "--no-renames",
      "--ignore-submodules=none", "--raw", "-z", pinned, "--"));
    const added = git("ls-files", "-z", "--others", "--exclude-standard");
    for (const file of added.split("\0").filter(Boolean)) changed.set(file, true);
    const files = [...changed.keys()].sort();
    const hashes = new Map();
    for (const file of files) {
      if (changed.get(file)) hashes.set(file, fileHash(root, file));
    }
    const head = commit("HEAD");
    const state = [pinned, head, files, [...hashes]];
    if (trackIndex) state.push(git("ls-files", "--stage", "-z"));
    const revision = createHash("sha256").update(JSON.stringify(state)).digest("hex");

    // Only failed routes need a baseline of unchanged tests. Permissions alone
    // must never count as new regression coverage.
    function tests(paths) {
      const before = new Map(hashes);
      const tracked = git("ls-files", "--cached", "-z").split("\0").filter(Boolean);
      for (const file of tracked) {
        if (!changed.has(file) && covers(paths, file)) before.set(file, fileHash(root, file));
      }
      return before;
    }
    return { files, hashes, revision, tests, git, pinned, head };
  };
}

function routes(checks, budget) {
  if (!Array.isArray(checks) || !checks.length) throw Error("Project checks required");
  const ids = new Set();
  return checks.map(({ id, paths, testPaths = [], run, highRisk = false, independent, cases }) => {
    if (typeof id !== "string" || !id.trim() || ids.has(id) || typeof run !== "function" ||
        typeof highRisk !== "boolean" || !Array.isArray(paths) || !paths.length || !paths.every(relative) ||
        !Array.isArray(testPaths) || !testPaths.every(relative)) {
      throw Error("Invalid check or duplicate id");
    }
    if (cases !== undefined) {
      if (!highRisk || independent !== undefined || !cases) throw Error("Expected one high-risk verifier");
      independent = generatedCases(cases, run, undefined, budget);
    }
    ids.add(id);
    return { id, paths: [...paths], testPaths: [...testPaths], run, highRisk, independent, generated: cases !== undefined,
      repairGuard: cases?.repairable !== undefined || cases?.premise !== undefined || cases?.tool !== undefined, contractGuard: cases?.consistent !== undefined };
  });
}

function covers(paths, file) {
  return paths.some(p => file === p || file.startsWith(p + "/"));
}

function select(checks, files, selected) {
  for (const file of files) {
    const matches = checks.filter(c => covers(c.paths, file) || covers(c.testPaths, file));
    for (const check of matches.length ? matches : checks) selected.add(check);
  }
}

function blocked(id, stage, evidence) {
  return { id, stage, status: "BLOCKED", evidence };
}

async function evaluate(check, stage, fn, context) {
  const { id } = check;
  try {
    const result = await fn({ ...context, id });
    const { status, evidence } = result;
    if (["PASS", "FAIL", "BLOCKED"].includes(status) && typeof evidence === "string" && evidence.trim()) {
      if (stage === "project" && status === "PASS" && context.requiredIds &&
          (!Array.isArray(result.passedIds) || !context.requiredIds.every(key => result.passedIds.includes(key)))) {
        return blocked(id, stage, "Retained tests missing from project run");
      }
      const record = { id, stage, status, evidence };
      if (stage === "independent" && check.generated) {
        record.suite = result.suite;
        if (result.probes) record.probes = Object.freeze(result.probes);
        if (result.conflicts) record.conflicts = Object.freeze(result.conflicts);
        if (status === "FAIL") {
          if (result.deferred) record.deferred = Object.freeze(result.deferred);
          record.failed = Object.freeze(result.failed);
          record.protect = Object.freeze(result.protect);
        }
      }
      if (stage === "regression") record.file = result.file;
      return record;
    }
  } catch {
    // Raw tool exceptions can contain credentials. The adapter owns its diagnostic log.
  }
  return blocked(id, stage, "Missing or invalid verification evidence");
}

async function inspect(selected, snapshot, context, failures, regression) {
  const results = [];
  for (const check of selected) {
    const { id, highRisk, run, independent } = check;
    if (highRisk && (typeof independent !== "function" || independent === run)) {
      results.push(blocked(id, "independent", "A separate verifier is required"));
      continue;
    }
    const primary = await evaluate(check, "project", run, context);
    results.push(primary);
    if (primary.status !== "PASS") continue;
    if (highRisk) {
      const verification = await evaluate(check, "independent", independent, context);
      results.push(verification);
      if (verification.status !== "PASS") continue;
    }
    for (const previous of failures.get(id) || []) {
      const proof = await evaluate(check, "regression", regression, {
        ...context, failure: previous.result, failedRevision: previous.revision,
      });
      const digest = snapshot.hashes.get(proof.file)?.[1];
      const updated = digest && covers(check.testPaths, proof.file) && digest !== previous.hashes.get(proof.file)?.[1];
      const record = proof.status === "PASS" && !updated
        ? blocked(id, "regression", "Expected a new or updated regression file") : proof;
      results.push({ ...record, failedRevision: previous.revision });
    }
  }
  return results;
}

// The trusted host supplies all executable callbacks. No command strings, discovery
// of executable configuration, implicit installation, or authority to write by default.
function verifyChange(options) {
  return runLoop(options);
}

async function verifyProject(options) {
  const { projectRoute } = require("./project-route.cjs");
  const plans = [];
  const route = projectRoute(options, plans);
  return { ...await runLoop(options, route), plans };
}

async function retainVerified(check, snapshot, read, context) {
  const retention = await check.retention.apply(snapshot, read, context);
  const requiredIds = Object.freeze([...retention.ids, ...retention.existing]);
  if (requiredIds.length) {
    const final = { ...context, files: Object.freeze([...retention.files]), revision: retention.revision };
    retention.project = await evaluate(check, "project", check.run, { ...final, requiredIds });
    if (retention.project.status === "PASS") {
      retention.independent = await evaluate(check, "independent", check.independent, final);
    }
  }
  if (read().revision !== retention.revision) throw Error("Candidate changed during retention");
  return retention;
}

async function runLoop(options, route) {
  const { checks, base = "HEAD", repair, regression, maxRepairs = 1 } = options;
  const budget = allowance(options.budget);
  const history = checkpoints(options.checkpoints);
  if (![0, 1, 2].includes(maxRepairs)) throw Error("Expected 0 to 2 repairs");
  if (repair !== undefined && typeof repair !== "function") throw Error("Invalid repair callback");
  const catalog = route ? [] : routes(checks, budget);
  const selected = new Set();
  const failures = new Map();
  const rounds = [];
  let repairs = 0;
  let read;
  const end = (status, reason) => ({ status, reason, repairs, rounds,
    ...(budget && { usage: budget.usage() }) });
  async function reject(status, reason) {
    const result = end(budget?.reason ? "BLOCKED" : status, budget?.reason || reason);
    if (!history?.revision) return result;
    try {
      return { ...result, bestRevision: history.revision, restored: await history.restore(read) };
    } catch {
      return end("BLOCKED", "Could not verify checkpoint restoration");
    }
  }
  try {
    const root = fs.realpathSync(options.root);
    read = workspace(root, base, Boolean(history));
    let snapshot = read();
    while (snapshot.files.length) {
      if (route) {
        const check = route(snapshot, budget);
        if (!check) return end("NOT RUN", "Plan only");
        catalog[0] = check;
        selected.clear();
        selected.add(check);
      } else {
        select(catalog, snapshot.files, selected);
      }
      const context = { root, revision: snapshot.revision, files: Object.freeze([...snapshot.files]), attempt: repairs };
      const results = await inspect(selected, snapshot, context, failures, regression);
      const failed = results.filter(r => r.status === "FAIL");
      const preflight = [];
      // A failed build cannot be observed. Before allowing any repair, check
      // the pinned reference for guarded routes skipped by the project gate.
      if (failed.length && repair && repairs < maxRepairs) {
        for (const c of selected) {
          if (!c.contractGuard || results.some(r => r.id === c.id && r.stage === "independent")) continue;
          const proof = await evaluate(c, "independent", ctx => c.independent(ctx, true), context);
          if (proof.status !== "PASS") results.push(proof);
          else if (proof.conflicts) preflight.push(proof);
        }
      }
      const unsafe = results.some(r => r.status === "BLOCKED" && r.stage === "independent" &&
        catalog.some(c => (c.contractGuard || c.repairGuard) && c.id === r.id));
      const status = unsafe ? "BLOCKED" : failed.length ? "FAIL" :
        results.some(r => r.status === "BLOCKED") ? "BLOCKED" : "PASS";
      if (read().revision !== snapshot.revision) return end("BLOCKED", "Candidate changed during verification");
      rounds.push({ revision: context.revision, files: context.files, attempt: repairs, results, status,
        ...(preflight.length && { preflight }) });
      const check = catalog[0];
      if (status === "PASS") {
        if (history && check.retention) await history.save(context, results, read);
        const retention = check.retention && await retainVerified(check, snapshot, read, context);
        const final = retention?.independent?.status ?? retention?.project?.status ?? status;
        if (final !== "PASS") return { ...await reject(final), retention };
        // Verified rows may be retained, but unresolved contract questions
        // are never evidence of a successful delivery.
        const pending = results.some(result => result.conflicts?.length);
        if (pending) rounds.at(-1).status = "BLOCKED";
        const outcome = pending ? end("BLOCKED", "Unresolved contract conflicts") : end(final);
        return { ...outcome, ...(retention && { retention }),
          ...(history && { bestRevision: retention?.revision ?? snapshot.revision }) };
      }
      if (budget?.reason || status === "BLOCKED" ||
          (history && results.some(result => result.status === "BLOCKED"))) return reject("BLOCKED");
      if (history && !history.accepts(results)) return reject("FAIL", "No strict improvement");
      // Filter only the repair request. The full failure set stays pinned for
      // scoring, checkpoint comparison and post-write verification.
      const actionable = failed.flatMap(result => {
        if (!result.deferred) return [result];
        const { deferred, ...feedback } = result;
        const pending = new Set(deferred);
        const ids = result.failed.filter(n => !pending.has(n));
        return ids.length ? [{ ...feedback, failed: ids, evidence: "Mismatch at case " + ids.join(", ") }] : [];
      });
      if (!repair || repairs >= maxRepairs || !actionable.length) {
        const reason = !actionable.length ? "No confirmed repair target" : undefined;
        if (check.retention?.partial && failed.length === 1 && failed[0].stage === "independent" &&
            results.every(r => r === failed[0] || r.status === "PASS")) {
          if (history) await history.save(context, results, read);
          const retention = await retainVerified(check, snapshot, read, context);
          const again = retention.independent;
          if (retention.project && (retention.project.status !== "PASS" || again?.status !== "FAIL" ||
              !require("node:util").isDeepStrictEqual(again, failed[0]))) {
            return { ...await reject("BLOCKED", "Partial retention changed verification"), retention };
          }
          return { ...end("FAIL", reason), retention, ...(history && { bestRevision: retention.revision }) };
        }
        return { ...end(status, reason), ...(history && { bestRevision: snapshot.revision }) };
      }
      if (budget && !budget.available()) {
        return { ...end("BLOCKED", budget.reason), ...(history && { bestRevision: snapshot.revision }) };
      }
      if (history) await history.save(context, results, read);
      for (const result of failed) {
        const { testPaths } = catalog.find(c => c.id === result.id);
        if (!failures.has(result.id)) failures.set(result.id, []);
        failures.get(result.id).push({
          result: Object.freeze(result), revision: snapshot.revision, hashes: snapshot.tests(testPaths),
        });
      }
      repairs++;
      if (budget) await budget.call(limits => repair({ ...context, failures: actionable, limits }));
      else await repair({ ...context, failures: actionable });
      snapshot = read();
      if (snapshot.revision === context.revision) return reject("FAIL", "Repair made no progress");
    }
    return reject("BLOCKED", "No candidate changes");
  } catch {
    return reject("BLOCKED", "Workspace or repair failed. Inspect host diagnostics.");
  }
}

module.exports = { verifyChange, verifyProject, contractSession, replayVerification };
