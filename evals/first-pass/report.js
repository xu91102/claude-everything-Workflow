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

// Each cue is local to one exercise. A win on one case cannot cancel a regression on another.
function attribute(id, changed, samples) {
  const evidence = [];
  const directions = new Set();
  let tokenDelta = 0;
  for (let i = 0; i < samples.length; i += 2) {
    const pair = samples.slice(i, i + 2);
    const [base, candidate] = ["base", "candidate"].map(arm => pair.find(s => s.arm === arm).attempts);
    const diff = [];
    const incomplete = pair.some(s => s.attempts.some(a =>
      a.hostError || a.error || (a.detection && a.detection.control !== "pass")));
    for (const index of [0, -1]) {
      const a = base.at(index), b = candidate.at(index);
      diff.push(Number(!!b.pass) - Number(!!a.pass),
        Number(b.acceptance === "pass") - Number(a.acceptance === "pass"));
      if (a.detection && b.detection) {
        const left = defectSummary([a]), right = defectSummary([b]);
        diff.push(Math.sign(right.detected - left.detected), Math.sign(left.errors - right.errors));
      }
    }
    const signs = new Set(diff.filter(Boolean));
    const direction = incomplete || signs.size > 1 ? "confounded" :
      signs.has(1) ? "helped" : signs.has(-1) ? "hurt" : "no observed effect";
    directions.add(direction);
    evidence.push({ pair: id + "-" + pair[0].repeat, direction });
    if (total(base) == null || total(candidate) == null) tokenDelta = null;
    else if (tokenDelta != null) tokenDelta += total(candidate) - total(base);
  }
  const isolated = changed.length === 1 && evidence.length >= 2 && directions.size === 1;
  return {
    trigger: id, component: changed.length === 1 ? changed[0] : null,
    verdict: isolated ? evidence[0].direction : "confounded",
    token_delta: tokenDelta == null ? null : tokenDelta / evidence.length,
    evidence,
  };
}

function reportFor({ contexts, ids, changed }, samples) {
  const summary = Object.fromEntries(Object.keys(contexts).map(arm =>
    [arm, summarize(samples.filter(s => s.arm === arm))]));
  const attribution = contexts.base ? ids.map(id => attribute(id, changed, samples.filter(s => s.id === id))) : [];
  return { summary, attribution, samples };
}

module.exports = { reportFor };
