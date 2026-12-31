"use strict";

const { randomInt, randomUUID } = require("node:crypto");

function shuffled(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function names(list) {
  return Array.isArray(list) && list.length > 0 && new Set(list).size === list.length &&
    [...list].every(x => typeof x === "string" && x.trim());
}

// Only a single isolated improvement may be promoted per experiment.
// The full combination is diagnostic, never a shortcut around that rule.
async function experiment({ tasks, controls, features, repeat, run, judge, minGain = 1 }) {
  if (![tasks, controls, features].every(names) || !controls.every(t => tasks.includes(t)) ||
      tasks.length <= controls.length || !Number.isSafeInteger(repeat) || repeat < 2 ||
      !Number.isSafeInteger(minGain) || minGain < 1) throw Error("Invalid experiment");
  const negative = new Set(controls);
  const variants = [[], ...features.map(x => [x])];
  if (features.length > 1) variants.push([...features]);
  const trials = [];
  for (let i = 0; i < repeat; i++) {
    for (const task of tasks) {
      for (const enabled of shuffled(variants)) {
        const artifact = await run(task, [...enabled], i);
        if (artifact == null) throw Error("Missing artifact");
        trials.push({ task, i, label: randomUUID(), enabled, artifact: structuredClone(artifact) });
      }
    }
  }
  for (const trial of shuffled(trials)) {
    const { passed, detected, calls, cost } = await judge(trial.artifact, trial.task, trial.label);
    if (typeof passed !== "boolean" || ![detected, calls].every(v => Number.isSafeInteger(v) && v >= 0) ||
        !Number.isFinite(cost) || cost < 0) throw Error("Invalid blind score");
    trial.score = { passed, detected, calls, cost };
    delete trial.artifact;
  }
  const baseline = trials.filter(t => !t.enabled.length);
  const decisions = features.map(feature => {
    let gain = 0, cost = 0, safe = true;
    const wins = new Set();
    for (const row of trials.filter(t => t.enabled.length === 1 && t.enabled[0] === feature)) {
      const prev = baseline.find(t => t.i === row.i && t.task === row.task).score;
      const next = row.score;
      if ((prev.passed && !next.passed) || next.detected < prev.detected ||
          (negative.has(row.task) && (next.calls > prev.calls || next.cost > prev.cost))) safe = false;
      const delta = Number(next.passed) - Number(prev.passed) + next.detected - prev.detected;
      if (!negative.has(row.task) && delta > 0) { gain += delta; wins.add(row.i); }
      cost += next.cost;
    }
    return { feature, gain, cost, eligible: safe && gain >= minGain && wins.size >= 2 };
  });
  const best = decisions.filter(x => x.eligible).sort((a, b) => b.gain - a.gain || a.cost - b.cost);
  return { keep: best.slice(0, 1).map(x => x.feature), decisions, rows: trials };
}

module.exports = { experiment };
