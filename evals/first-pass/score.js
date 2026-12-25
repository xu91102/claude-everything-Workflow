"use strict";

const cases = require("./cases.json");
const acceptance = require("./acceptance");
const recovery = require("./recovery");
const defects = require("./defects");
const { isolated } = require("./isolated");

const suites = {
  "first-pass": Object.keys(acceptance),
  recovery: [...Object.keys(recovery), "parallel", "lease"],
};
const checks = { ...acceptance, ...recovery };
if (Object.keys(cases).join() !== Object.keys(checks).join()) throw Error("First-pass catalog mismatch");

// Serialized into the restricted runtime. Never evaluate model answers in Node.
async function judge(names, source, test, independent) {
  const AsyncFunction = (async () => {}).constructor;
  const api = Function('"use strict";\n' + source + '\nreturn {' + names.join() + '}')();
  if (names.some(name => typeof api[name] !== "function")) return "invalid";
  let called = false, checked = false, failed = false;
  const failure = {};
  const check = value => {
    if (value !== true) {
      failed = true;
      throw failure;
    }
    if (called) checked = true;
  };
  if (independent) {
    try {
      await independent(api, check);
      return failed ? "failed" : "pass";
    } catch (error) {
      return error === failure ? "failed" : "error";
    }
  }
  const entries = names.map(name => (...args) => { called = true; return api[name](...args); });
  try {
    await AsyncFunction(...names, "check", '"use strict";\n' + test)(...entries, check);
    return checked && !failed ? "pass" : "invalid";
  } catch (err) {
    return called && err === failure ? "assertion" : "error";
  }
}

async function run(id, source, test) {
  const names = Array.from(cases[id].source.matchAll(/^\s*(?:async )?function (\w+)/gm), m => m[1]);
  const args = [names, source, test].map(v => JSON.stringify(v) ?? "null");
  const code = "(" + judge + ")(" + args.join(",") + "," + (test == null ? checks[id] : "null") + ")";
  return isolated(code);
}

async function probeDefects(id, suite, test) {
  if (suite !== "recovery" || !Object.hasOwn(defects, id)) return {};
  const { source, mutations } = defects[id];
  const control = test ? await run(id, source, test) : "missing";
  const probes = {};
  for (const [name, [from, to]] of Object.entries(mutations)) {
    probes[name] = control === "pass" ? await run(id, source.replace(from, to), test) : "notRun";
  }
  return { detection: { control, probes } };
}

async function score(id, answer, suite = "first-pass") {
  if (!Object.hasOwn(suites, suite) || !suites[suite].includes(id)) throw Error("Unknown case");
  const valid = x => typeof x === "string" && x.trim() && x.length <= 32768;
  const detection = await probeDefects(id, suite, valid(answer?.test) ? answer.test : null);
  if (!valid(answer?.source)) return { pass: false, error: "invalid-source", ...detection };
  const accepted = await run(id, answer.source);
  const red = valid(answer.test) ? await run(id, cases[id].source, answer.test) : "invalid";
  const green = valid(answer.test) ? await run(id, answer.source, answer.test) : "invalid";
  const pass = red === "assertion" && green === "pass" && accepted === "pass";
  return { red, green, acceptance: accepted, pass, ...detection };
}

module.exports = { cases, suites, score, probeDefects };
