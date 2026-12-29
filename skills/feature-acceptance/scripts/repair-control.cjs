"use strict";

const { performance } = require("node:perf_hooks");

// Only model calls are charged. A writer must settle (including child process
// cleanup) before its workspace can safely be inspected or restored.
function allowance(budget) {
  if (budget === undefined) return undefined;
  const { tokens, ms } = budget;
  if (!Number.isSafeInteger(tokens) || tokens < 0 || !Number.isInteger(ms) || ms < 1 || ms > 2147483647) {
    throw Error("Invalid model budget");
  }
  let used = 0;
  let elapsed = 0;
  let reason;
  function available() {
    if (elapsed >= ms) reason = "Model time budget exhausted";
    if (used >= tokens) reason ??= "Model token budget exhausted";
    return !reason;
  }

  async function call(fn) {
    if (!available()) throw Error(reason);
    const start = performance.now();
    const remaining = Math.max(1, Math.ceil(ms - elapsed));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    let result;
    try {
      result = await fn({ tokens: tokens - used, ms: remaining, signal: controller.signal });
    } finally {
      clearTimeout(timer);
      elapsed += performance.now() - start;
      if (!Number.isSafeInteger(result?.tokens) || result.tokens < 0 ||
          !Number.isSafeInteger(used + result.tokens)) reason = "Missing or invalid token usage";
      else {
        used += result.tokens;
        if (used > tokens) reason = "Model token budget exceeded";
      }
      if (controller.signal.aborted || elapsed >= ms) reason = "Model time budget exhausted";
    }
    if (reason) throw Error(reason);
    return result.value;
  }

  return { call, available, get reason() { return reason; },
    usage: () => ({ tokens: used, ms: Math.ceil(elapsed) }) };
}

// Compare the same assertions on the pinned suite. An equal count of failures
// can hide a regression, and a newly missing stage is never an improvement.
function improves(previous, results) {
  const key = item => JSON.stringify([item.id, item.stage, item.failedRevision]);
  const remaining = new Map(previous.map(item => [key(item), item]));
  let better = false;
  for (const result of results) {
    const before = remaining.get(key(result));
    remaining.delete(key(result));
    if (result.status === "PASS") {
      if (before?.status === "FAIL") better = true;
      continue;
    }
    // Independent checks are unreachable until the project gate first passes.
    if (!before && result.stage === "independent" && result.status === "FAIL" &&
        previous.some(r => r.id === result.id && r.stage === "project" && r.status === "FAIL")) continue;
    if (before?.status === "FAIL" && result.status === "FAIL" && !before.suite && !result.suite) continue;
    if (result.status !== "FAIL" || before?.status !== "FAIL" ||
        !result.suite || result.suite !== before.suite ||
        !result.failed.every(n => before.failed.includes(n))) return false;
    if (result.failed.length < before.failed.length) better = true;
  }
  return better && remaining.size === 0;
}

function checkpoints(adapter) {
  if (adapter === undefined) return undefined;
  if (typeof adapter?.save !== "function" || typeof adapter.restore !== "function") {
    throw Error("Invalid checkpoint adapter");
  }
  let best;
  return {
    get revision() { return best?.revision; },
    accepts: results => !best || improves(best.results, results),
    async save(context, results, read) {
      // The current tree has already superseded the previous one. Never fall
      // back to a stale handle if persisting the new best version fails.
      best = undefined;
      const handle = await adapter.save({ ...context });
      if (handle == null || read().revision !== context.revision) throw Error("Invalid checkpoint");
      best = { revision: context.revision, handle, results: structuredClone(results) };
    },
    async restore(read) {
      const current = read().revision;
      if (!best || best.revision === current) return false;
      await adapter.restore(best.handle, { revision: best.revision, current });
      if (read().revision !== best.revision) throw Error("Restore mismatch");
      return true;
    },
  };
}

module.exports = { allowance, checkpoints };
