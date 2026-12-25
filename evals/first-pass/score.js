"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { getQuickJS } = require("quickjs-emscripten");
const acceptance = require("./acceptance");
const recovery = require("./recovery");
const defects = require("./defects");
const { isolated } = require("./isolated");

const text = fs.readFileSync(path.join(__dirname, "../first-pass.md"), "utf8").replaceAll("\r\n", "\n");
const suites = {
  "first-pass": Object.keys(acceptance),
  recovery: [...Object.keys(recovery), "parallel", "lease"],
};
const sections = [text.split("## 题目\n")[1].split("## 独立验收")[0],
  text.split("## 并发与恢复\n")[1].split("### 独立验收要点")[0]];
const cases = Object.fromEntries(sections.flatMap(section => Array.from(
  section.matchAll(/^### .+?（(\w+)）\n+([\s\S]*?)\n+```js\n([\s\S]*?)\n```/gm),
  ([, id, prompt, source]) => [id, { prompt, source }],
)));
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

async function run(id, suite, source, test) {
  const names = Array.from(cases[id].source.matchAll(/^\s*(?:async )?function (\w+)/gm), m => m[1]);
  const args = [names, source, test].map(v => JSON.stringify(v) ?? "null");
  const code = "(" + judge + ")(" + args.join(",") + "," + (test == null ? checks[id] : "null") + ")";
  if (suite === "recovery") return isolated(code);
  const vm = (await getQuickJS()).newContext();
  const deadline = Date.now() + 500;
  vm.runtime.setMemoryLimit(16 * 1024 * 1024);
  vm.runtime.setMaxStackSize(256 * 1024);
  vm.runtime.setInterruptHandler(() => Date.now() >= deadline);
  try {
    // QuickJS has no event loop. Resume a pending release only after all ready jobs drain.
    const turns = id === "lease" && test == null;
    const setup = turns ? "let resume; const turn = () => new Promise(r => { resume = r; });\n" : "";
    const result = vm.evalCode(setup + code);
    if (result.error) {
      result.error.dispose();
      return "error";
    }
    try {
      for (;;) {
        const jobs = vm.runtime.executePendingJobs(10000);
        if (jobs.error) {
          jobs.error.dispose();
          return "error";
        }
        if (Date.now() >= deadline || vm.runtime.hasPendingJob()) return "timeout";
        if (!turns) break;
        const tick = vm.evalCode("resume ? (resume(), resume = undefined, 1) : 0");
        if (tick.error) {
          tick.error.dispose();
          return "error";
        }
        if (!tick.value.consume(v => vm.getNumber(v))) break;
      }
      const state = vm.getPromiseState(result.value);
      if (state.type === "pending") return "pending";
      if (state.type === "rejected") {
        state.error.dispose();
        return "error";
      }
      return state.value.consume(handle => vm.getString(handle));
    } finally {
      result.value.dispose();
    }
  } finally {
    vm.dispose();
  }
}

async function probeDefects(id, suite, test) {
  if (suite !== "recovery" || !Object.hasOwn(defects, id)) return {};
  const { source, mutations } = defects[id];
  const control = test ? await run(id, suite, source, test) : "missing";
  const probes = {};
  for (const [name, [from, to]] of Object.entries(mutations)) {
    probes[name] = control === "pass" ? await run(id, suite, source.replace(from, to), test) : "notRun";
  }
  return { detection: { control, probes } };
}

async function score(id, answer, suite = "first-pass") {
  if (!Object.hasOwn(suites, suite) || !suites[suite].includes(id)) throw Error("Unknown case");
  const valid = x => typeof x === "string" && x.trim() && x.length <= 32768;
  const detection = await probeDefects(id, suite, valid(answer?.test) ? answer.test : null);
  if (!valid(answer?.source)) return { pass: false, error: "invalid-source", ...detection };
  const accepted = await run(id, suite, answer.source);
  const red = valid(answer.test) ? await run(id, suite, cases[id].source, answer.test) : "invalid";
  const green = valid(answer.test) ? await run(id, suite, answer.source, answer.test) : "invalid";
  const pass = red === "assertion" && green === "pass" && accepted === "pass";
  return { red, green, acceptance: accepted, pass, ...detection };
}

module.exports = { cases, suites, score, probeDefects };
