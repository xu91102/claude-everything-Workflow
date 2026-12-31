"use strict";

const { generatedCases } = require("./generated-cases.cjs");
const { runLocal } = require("./project-runner.cjs");

const testFile = file => /(?:^|\/)(?:tests?|__tests__|specs?)\/|(?:^|\/)(?:test_[^/]+|[^/]+_test)\.py$|(?:^|[./])(?:test|spec)\.[cm]?[jt]sx?$/i.test(file);
const sensitive = /(?:^|[\/._-])(?:auth\w*|permissions?|security|payments?|billing|schema|migrations?|credentials?|sessions?|tokens?|storage|database|public|contracts?|shared|config)(?:$|[\/._-])/i;

// Recognize a small grammar, never forward shell text or arbitrary flags.
function nodeEntry(name, script) {
  if (typeof script !== "string") throw Error("Invalid script");
  const match = /^(node --test|ava|jest|vitest(?: run)?)(?: ([\w./-]+))?$/.exec(script.trim());
  if (match) {
    const [, cmd, file] = match;
    if (file && (!/^[\w]/.test(file) || file.includes("..") || file.includes("//"))) throw Error("Invalid target");
    return { name, framework: cmd === "node --test" ? "node:test" : cmd.split(" ")[0], file };
  }
  // Select only the runtime suite from common AVA lint/coverage pipelines.
  if (name === "test" && /^(?:xo && )?(?:c8 )?ava(?: && tsd)?$/.test(script.trim())) {
    return { name, framework: "ava", runtimeOnly: true };
  }
  // Custom acceptance scripts need an authorized host that knows their evidence format.
  if (name !== "test" && script.trim()) return { name, framework: "package-script" };
  throw Error("Unsupported test entry");
}

const manifest = /(?:^|\/)(?:package\.json|pytest\.ini|pyproject\.toml|setup\.cfg)$/;

function discover(git, pinned) {
  const tracked = git("ls-tree", "-r", "-z", "--name-only", pinned).split("\0").filter(Boolean);
  const tests = tracked.filter(testFile);
  const nested = tracked.filter(f => f.includes("/") && manifest.test(f)).map(f => f.slice(0, f.lastIndexOf("/") + 1));
  if (tracked.includes("package.json")) {
    const pkg = JSON.parse(git("show", pinned + ":package.json"));
    const scripts = pkg.scripts || {};
    const acceptance = ["test:acceptance", "acceptance", "test:e2e"].find(k => Object.hasOwn(scripts, k));
    let primary;
    if (Object.hasOwn(scripts, "test")) primary = nodeEntry("test", scripts.test);
    else {
      const frameworks = ["ava", "jest", "vitest"].filter(k => pkg.devDependencies?.[k] || pkg.dependencies?.[k]);
      if (frameworks.length !== 1) throw Error("Ambiguous or missing test runner");
      primary = nodeEntry("dependencies", frameworks[0]);
    }
    const extra = acceptance && nodeEntry(acceptance, scripts[acceptance]);
    // A full suite and one of its files are not two independent checks.
    // Custom scripts are opaque and require the host to supply a trusted mapping.
    const distinct = extra && (extra.framework === "package-script" ||
      [primary.file, extra.file].every(file => tracked.includes(file)) &&
      primary.file.toLowerCase() !== extra.file.toLowerCase());
    return { tests, nested, primary, acceptance: distinct ? extra : undefined };
  }
  if (tracked.includes("pytest.ini") || tests.some(f => f.endsWith(".py")) &&
      tracked.some(f => ["pyproject.toml", "setup.cfg", "conftest.py"].includes(f) || /^test_.*\.py$/.test(f))) {
    return { tests, nested, primary: { name: "pytest", framework: "pytest" } };
  }
  throw Error("No supported entry");
}

function classify(snapshot, highRisk, riskPaths) {
  const { files, hashes, git, pinned } = snapshot;
  if (highRisk) return "explicit risk";
  if (files.some(f => sensitive.test(f) || riskPaths.some(p => f === p || f.startsWith(p + "/")))) {
    return "sensitive path";
  }
  if (files.some(f => !hashes.has(f))) return "deletion";
  const sources = files.filter(f => !testFile(f));
  if (!sources.length) return "tests only";
  if (sources.length > 1) return "multiple source files";
  const [file] = sources;
  const stats = git("diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--numstat",
    "-z", pinned, "--", ":(literal)" + file);
  const match = /^(\d+)\t(\d+)\t/.exec(stats);
  if (!match || !git("ls-tree", "-z", pinned, "--", ":(literal)" + file)) return "new or unknown source";
  return Number(match[1]) + Number(match[2]) > 10 ? "large diff" :
    require("./impact.cjs").impact(snapshot, file, testFile) || "local fix";
}

function projectRoute(options, plans) {
  const { riskPaths = [], highRisk = false, execute, independent } = options;
  if (typeof highRisk !== "boolean" || !Array.isArray(riskPaths) ||
      riskPaths.some(p => typeof p !== "string" || !p || p.includes("\\") || p.split("/").some(s => !s || s === ".." || s === "."))) {
    throw Error("Invalid project risk policy");
  }
  const runner = execute ?? (options.runLocal === true ? runLocal : null);
  if (runner !== null && typeof runner !== "function") throw Error("Invalid runner");
  let project;
  let escalation;
  let generated;
  let retention;
  return (snapshot, budget) => {
    project ??= discover(snapshot.git, snapshot.pinned);
    const { tests, primary, acceptance } = project;
    const excluded = f => manifest.test(f) || project.nested.some(dir => f.startsWith(dir));
    if (snapshot.files.some(excluded)) {
      throw Error("Test configuration changed");
    }
    if (acceptance?.file && snapshot.files.includes(acceptance.file)) {
      throw Error("Independent check modified");
    }
    const reason = classify(snapshot, highRisk, riskPaths);
    if (!["tests only", "local fix"].includes(reason)) escalation ??= reason;
    const complex = Boolean(escalation);
    const exact = Boolean(complex && !independent && acceptance?.file);
    const run = context => runner({ ...primary, exact }, context);
    const check = { id: "project", testPaths: [...new Set([...tests, ...snapshot.files.filter(testFile)])],
      run, highRisk: complex };
    let mode = "existing";
    if (complex) {
      if (independent !== undefined) {
        if (typeof independent !== "function" || independent === runner) throw Error("Invalid independent check");
        check.independent = independent;
        mode = "independent";
      } else if (acceptance) {
        check.independent = context => runner({ ...acceptance, exact }, context);
        mode = "acceptance";
      } else if (options.cases) {
        const cases = options.cases;
        check.contractGuard = cases.consistent !== undefined || cases.session !== undefined;
        check.independent = (context, preflight) => {
          if (!generated) {
            const retain = options.retain;
            if (retain !== undefined) {
              const { retentionPlan } = require("./retain.cjs");
              if (runner === runLocal && primary.framework === "pytest") throw Error("Named runner required");
              const targets = tests.filter(f => !excluded(f) && (!primary.file || primary.file === f) &&
                (primary.framework === "pytest" ? /\.py$/ : /\.[cm]?[jt]sx?$/).test(f));
              retention = retentionPlan(retain, targets);
            }
            generated = generatedCases(cases, runner, retention?.collect, budget);
          }
          check.retention = retention;
          return generated(context, preflight);
        };
        check.generated = true;
        mode = "generate";
      } else {
        check.independent = () => ({ status: "BLOCKED", evidence: "Independent acceptance required" });
        mode = "missing";
      }
    }
    plans.push({ framework: primary.framework, entry: primary, acceptance, mode, reason: escalation || reason });
    return runner ? check : null;
  };
}

module.exports = { projectRoute };
