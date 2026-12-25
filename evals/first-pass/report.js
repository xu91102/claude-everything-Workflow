"use strict";

function total(attempts) {
  if (attempts.some(a => !a.usage)) return null;
  return attempts.reduce((n, a) => n + a.usage.input + a.usage.output, 0);
}

function defectSummary(results) {
  const checks = results.map(r => r.detection).filter(Boolean);
  if (!checks.length) return undefined;
  const probes = checks.flatMap(d => Object.values(d.probes));
  const count = outcome => probes.filter(p => p === outcome).length;
  const detected = count("assertion"), missed = count("pass"), notRun = count("notRun");
  return {
    catalog: "recovery-v1", total: probes.length, detected, missed, notRun,
    errors: probes.length - detected - missed - notRun,
    invalidControls: checks.filter(d => !["pass", "missing"].includes(d.control)).length,
  };
}

function summarize(samples) {
  const all = samples.flatMap(s => s.attempts);
  function phase(first) {
    const results = samples.map(s => s.attempts.at(first ? 0 : -1));
    const used = first ? results : all;
    return {
      pass: results.filter(a => a.pass).length,
      acceptance: results.filter(a => a.acceptance === "pass").length,
      detection: defectSummary(results),
      missingUsage: used.filter(a => !a.usage).length,
      tokens: total(used),
      elapsedMs: used.reduce((n, a) => n + a.elapsedMs, 0),
    };
  }
  return {
    count: samples.length,
    first: phase(true),
    final: phase(false),
    reworks: all.length - samples.length,
    hostErrors: all.filter(a => a.hostError).length,
    incomplete: samples.filter(s => s.attempts.at(-1).hostError).length,
  };
}

const MIN_PAIRS_FOR_VERDICT = 5;
const COUNT_KEY = {
  helped: "helped",
  hurt: "hurt",
  "no observed effect": "noObservedEffect",
  confounded: "confounded",
};

// Each cue is local to one exercise. A win on one case cannot cancel a regression on another.
// Raw deltas follow (candidate - base): positive *Detected means candidate caught more defects;
// negative *Errors means candidate had fewer probe errors.
function attribute(id, changed, samples) {
  const evidence = [];
  const directions = new Set();
  const counts = { helped: 0, hurt: 0, noObservedEffect: 0, confounded: 0 };
  const deltas = { firstPass: 0, finalPass: 0, firstAcceptance: 0, finalAcceptance: 0 };
  let tokenDelta = 0;
  for (let i = 0; i < samples.length; i += 2) {
    const pair = samples.slice(i, i + 2);
    const [base, candidate] = ["base", "candidate"].map(arm => pair.find(s => s.arm === arm).attempts);
    const diff = [];
    const incomplete = pair.some(s => s.attempts.some(a =>
      a.hostError || a.error || (a.detection && a.detection.control !== "pass")));
    for (const index of [0, -1]) {
      const prefix = index === 0 ? "first" : "final";
      const a = base.at(index), b = candidate.at(index);
      const dPass = Number(!!b.pass) - Number(!!a.pass);
      const dAcceptance = Number(b.acceptance === "pass") - Number(a.acceptance === "pass");
      deltas[prefix + "Pass"] += dPass;
      deltas[prefix + "Acceptance"] += dAcceptance;
      diff.push(dPass, dAcceptance);
      if (a.detection && b.detection) {
        const left = defectSummary([a]), right = defectSummary([b]);
        const dDetected = right.detected - left.detected;
        const dErrors = right.errors - left.errors;
        deltas[prefix + "Detected"] = (deltas[prefix + "Detected"] ?? 0) + dDetected;
        deltas[prefix + "Errors"] = (deltas[prefix + "Errors"] ?? 0) + dErrors;
        diff.push(Math.sign(dDetected), Math.sign(-dErrors));
      }
    }
    const signs = new Set(diff.filter(Boolean));
    const direction = incomplete || signs.size > 1 ? "confounded" :
      signs.has(1) ? "helped" : signs.has(-1) ? "hurt" : "no observed effect";
    directions.add(direction);
    counts[COUNT_KEY[direction]]++;
    evidence.push({ pair: id + "-" + pair[0].repeat, direction });
    if (total(base) == null || total(candidate) == null) tokenDelta = null;
    else if (tokenDelta != null) tokenDelta += total(candidate) - total(base);
  }
  let verdict;
  if (changed.length !== 1 || counts.confounded > 0 || directions.size > 1) {
    verdict = "confounded";
  } else if (evidence.length < MIN_PAIRS_FOR_VERDICT) {
    verdict = "insufficient-samples";
  } else {
    verdict = evidence[0].direction;
  }
  return {
    trigger: id,
    component: changed.length === 1 ? changed[0] : null,
    verdict,
    pairs: evidence.length,
    minPairs: MIN_PAIRS_FOR_VERDICT,
    counts,
    deltas,
    token_delta: tokenDelta == null || !evidence.length ? null : tokenDelta / evidence.length,
    evidence,
  };
}

function reportFor({ contexts, ids, changed }, samples) {
  const summary = Object.fromEntries(Object.keys(contexts).map(arm =>
    [arm, summarize(samples.filter(s => s.arm === arm))]));
  const attribution = contexts.base ? ids.map(id => attribute(id, changed, samples.filter(s => s.id === id))) : [];
  let paired;
  if (contexts.base) {
    const counts = { helped: 0, hurt: 0, noObservedEffect: 0, confounded: 0 };
    const deltas = { firstPass: 0, finalPass: 0, firstAcceptance: 0, finalAcceptance: 0 };
    let pairs = 0;
    for (const item of attribution) {
      pairs += item.pairs;
      for (const [k, v] of Object.entries(item.counts)) counts[k] += v;
      for (const [k, v] of Object.entries(item.deltas)) deltas[k] = (deltas[k] ?? 0) + v;
    }
    paired = { pairs, counts, deltas };
  }
  return { summary, attribution, ...(paired ? { paired } : {}), samples };
}

module.exports = { MIN_PAIRS_FOR_VERDICT, reportFor };
