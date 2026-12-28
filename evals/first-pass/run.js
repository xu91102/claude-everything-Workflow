"use strict";

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync, spawnSync } = require("node:child_process");
const { parseArgs } = require("node:util");
const { createHash } = require("node:crypto");
const { cases, suites, score, probeDefects } = require("./score");
const { reportFor } = require("./report");

const root = path.resolve(__dirname, "../..");
function snapshot(ref, files) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true });
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_./~^-]*$/.test(ref)) throw Error("Invalid revision");
  const revision = ref === "WORKTREE" ? ref : git("rev-parse", "--verify", ref + "^{commit}").trim();
  const contents = files.map(file => {
    const content = revision === "WORKTREE" ? fs.readFileSync(path.join(root, file), "utf8") :
      git("show", revision + ":" + file);
    return content.replaceAll("\r\n", "\n");
  });
  const context = contents.join("\n\n");
  return { revision, contents, context, digest: createHash("sha256").update(context).digest("hex") };
}

function plan(args) {
  const { values: v } = parseArgs({ args, options: {
    base: { type: "string" }, candidate: { type: "string", default: "WORKTREE" },
    id: { type: "string" }, repeat: { type: "string", default: "1" },
    run: { type: "boolean" }, "dry-run": { type: "boolean" }, compare: { type: "boolean" },
    stdin: { type: "boolean" }, "keep-failures": { type: "boolean" }, "allow-identical": { type: "boolean" },
    model: { type: "string" }, effort: { type: "string", default: "low" },
    host: { type: "string", default: "claude" },
    suite: { type: "string", default: "first-pass" },
  }});
  if (v.compare && !v.base) throw Error("--compare requires --base");
  if (!["claude", "codex"].includes(v.host)) throw Error("--host must be claude or codex");
  if (v.run && v["dry-run"]) throw Error("Choose --run or --dry-run");
  if ((v.run && !v.model) || (v.model !== undefined && !/^[\w][\w.:-]*$/.test(v.model))) {
    throw Error("Explicit --model required for --run");
  }
  if (!["low", "medium", "high"].includes(v.effort)) throw Error("Invalid --effort");
  if (!Object.hasOwn(suites, v.suite) || (v.id !== undefined && !suites[v.suite].includes(v.id))) {
    throw Error("Invalid suite or id");
  }
  if (!/^[1-9]\d?$/.test(v.repeat)) throw Error("Expected --repeat from 1 to 99");
  if (v.stdin) {
    if (!v.id || v.run || v["dry-run"] || v.base !== undefined || v.repeat !== "1") {
      throw Error("Use --stdin with a single --id only");
    }
    return { stdin: true, id: v.id, suite: v.suite };
  }
  const files = ["AGENTS.md", "rules/02-implementation.md", "rules/common/testing.md",
    "skills/implement/SKILL.md", "skills/test-driven-development/SKILL.md"];
  if (v.suite === "recovery") files.splice(1, 0, "skills/using-superpowers/SKILL.md");
  const arms = v.base !== undefined ? { base: snapshot(v.base, files) } : {};
  arms.candidate = snapshot(v.candidate, files);
  const changed = files.filter((_, i) => arms.base && arms.base.contents[i] !== arms.candidate.contents[i]);
  if (v.base !== undefined && v.run && changed.length === 0 && !v["allow-identical"]) {
    throw Error("No watched instruction files changed between base and candidate; pass --allow-identical for an A/A run");
  }
  const ids = v.id ? [v.id] : suites[v.suite];
  const mapArms = fn => Object.fromEntries(Object.entries(arms).map(([key, arm]) => [key, fn(arm)]));
  return {
    run: !!v.run, suite: v.suite, ids, repeat: Number(v.repeat), watchedFiles: files, changed,
    host: v.host, model: v.model, effort: v.effort,
    keepFailures: !!v["keep-failures"], snapshots: mapArms(({ revision, digest }) => ({ revision, digest })),
    contexts: mapArms(arm => arm.context),
  };
}

function parseClaude(data) {
  if (data?.type !== "result" || data.is_error || data.subtype !== "success" || typeof data.result !== "string") {
    return { hostError: "provider-error" };
  }
  const u = data.usage || {};
  const inputs = [u.input_tokens, u.cache_read_input_tokens ?? 0, u.cache_creation_input_tokens ?? 0];
  const valid = [...inputs, u.output_tokens].every(n => Number.isSafeInteger(n) && n >= 0);
  const usage = valid ? { input: inputs.reduce((a, b) => a + b), output: u.output_tokens } : null;
  return { text: data.result, usage };
}

function parseCodex(stdout) {
  let text, completed, started = false;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return { hostError: "invalid-host-json" };
    }
    if (typeof event?.type !== "string" || completed) return { hostError: "unexpected-event" };
    if (event.type === "turn.started") {
      if (started) return { hostError: "multiple-turns" };
      started = true;
    } else if (event.type === "turn.completed") {
      completed = event;
    } else if (event.type.startsWith("item.")) {
      const item = event.item;
      if (!["reasoning", "agent_message"].includes(item?.type)) return { hostError: "unexpected-item" };
      if (event.type === "item.completed" && item.type === "agent_message") text = item.text;
    } else if (event.type !== "thread.started") {
      return { hostError: "provider-error" };
    }
  }
  if (!completed || typeof text !== "string" || !text.trim()) return { hostError: "incomplete-turn" };
  // Codex includes cached inputs and reasoning in its input and output totals.
  const { input_tokens: input, output_tokens: output } = completed.usage || {};
  const valid = [input, output].every(n => Number.isSafeInteger(n) && n >= 0);
  return { text, usage: valid ? { input, output } : null };
}

function hostBinary(host) {
  const override = host === "codex" ? process.env.CEW_CODEX_BIN : process.env.CEW_CLAUDE_BIN;
  if (override) return override;
  // npm on Windows exposes .cmd/.ps1 shims. Invoke the native binary without a shell.
  if (process.platform === "win32") {
    const arch = process.arch === "arm64" ? "aarch64" : "x86_64";
    const vendor = "vendor/" + arch + "-pc-windows-msvc";
    const npm = "node_modules/@openai/codex/node_modules/@openai/codex-win32-" + process.arch;
    const names = host === "codex" ? ["codex.exe", npm + "/" + vendor + "/bin/codex.exe",
      npm + "/" + vendor + "/codex/codex.exe"] : ["claude.exe", "node_modules/@anthropic-ai/claude-code/bin/claude.exe"];
    for (const dir of (process.env.PATH || "").split(path.delimiter).filter(path.isAbsolute)) {
      for (const name of names) {
        const file = path.join(dir, name);
        if (fs.existsSync(file)) return file;
      }
    }
  }
  return host;
}

function hostVersion(host, spawn = spawnSync) {
  const result = spawn(hostBinary(host), ["--version"], {
    encoding: "utf8", windowsHide: true, timeout: 5000, killSignal: "SIGKILL",
  });
  if (result.error || result.status !== 0) return null;
  const line = (result.stdout || result.stderr || "").split(/\r?\n/).map(s => s.trim()).find(Boolean);
  return line || null;
}

function callHost(prompt, { host, model, effort }, spawn = spawnSync) {
  const args = host === "codex"
    ? ["exec", "--json", "--ephemeral", "--skip-git-repo-check", "--ignore-user-config",
      "--sandbox", "read-only", "--model", model, "-c", 'model_reasoning_effort="' + effort + '"',
      "-c", "project_doc_max_bytes=0", "-c", 'web_search="disabled"', "--enable", "skip_host_skill_discovery",
      // Codex 0.177 emits the experimental skill-discovery notice as an error item before the turn.
      "-c", "suppress_unstable_features_warning=true",
      "--disable", "shell_tool", "--disable", "apps", "--disable", "plugins", "--disable", "memories",
      "--disable", "multi_agent", "-"]
    : ["-p", "--bare", "--tools", "", "--no-session-persistence", "--output-format", "json",
      "--model", model, "--effort", effort];
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "cew-first-pass-"));
  try {
    const result = spawn(hostBinary(host), args,
      { input: prompt, cwd, encoding: "utf8", windowsHide: true, timeout: 120000, killSignal: "SIGKILL" });
    if (result.error || result.status !== 0) return { hostError: result.error?.code || "exit-" + result.status };
    if (host === "codex") return parseCodex(result.stdout);
    try {
      return parseClaude(JSON.parse(result.stdout));
    } catch {
      return { hostError: "invalid-host-json" };
    }
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

async function sample(id, context, invoke, { keepFailures, suite }) {
  const { prompt, source } = cases[id];
  const initial = [
    context, "仅作固定上下文编程测验。禁用工具、外部库、Node API 和定时器。只返回 JSON 对象。",
    '字段 source 为保留原函数名的完整 JS 声明源码，test 为一条最小回归测试的异步函数体字符串。',
    "测试中可直接调用原函数，使用 check(布尔表达式) 断言，先调用再断言。预期异常自行捕获后断言。",
    prompt, source,
  ].join("\n");
  let input = initial;
  const attempts = [];
  for (let round = 0; round < 2; round++) {
    const start = Date.now();
    const { text, usage = null, hostError } = await invoke(input);
    const elapsedMs = Date.now() - start;
    if (hostError) {
      attempts.push({ hostError, elapsedMs, usage, pass: false, ...await probeDefects(id, suite) });
      break;
    }
    let answer;
    try {
      answer = JSON.parse(text.trim().replace(/^```(?:json)?\s*\n([\s\S]*)\n```$/i, "$1"));
    } catch {
      answer = null;
    }
    const result = await score(id, answer, suite);
    attempts.push({ ...result, usage, elapsedMs, failure: keepFailures && !result.pass ? text : undefined });
    if (result.pass) break;
    // Keep the hidden defect catalog and results out of both prompts.
    const feedback = JSON.stringify(result, ["red", "green", "acceptance", "pass", "error"]);
    input = [initial, "上次答案", text.slice(0, 65536), "返工反馈", feedback,
      "仅返回修正后的完整 JSON。"].join("\n");
  }
  return attempts;
}

async function evaluate(options, invoke) {
  const samples = [];
  for (let repeat = 1; repeat <= options.repeat; repeat++) {
    for (const [i, id] of options.ids.entries()) {
      const arms = Object.keys(options.contexts);
      if ((repeat + i) % 2 === 0) arms.reverse();
      for (const arm of arms) {
        const attempts = await sample(id, options.contexts[arm], invoke, options);
        samples.push({ id, repeat, arm, attempts });
      }
    }
  }
  return reportFor(options, samples);
}

async function main() {
  const options = plan(process.argv.slice(2));
  if (options.stdin) {
    const result = await score(options.id, JSON.parse(fs.readFileSync(0, "utf8")), options.suite);
    process.stdout.write(JSON.stringify(result) + "\n");
    if (!result.pass) process.exitCode = 1;
    return;
  }
  const { contexts, ...meta } = options;
  const maxCalls = 2 * meta.repeat * meta.ids.length * Object.keys(contexts).length;
  const version = options.run ? hostVersion(options.host) : null;
  const report = options.run ? await evaluate(options, prompt => callHost(prompt, options)) : { executed: 0 };
  process.stdout.write(JSON.stringify({ ...meta, hostVersion: version, maxCalls, ...report }, null, 2) + "\n");
  if (report.samples?.some(s => !s.attempts.at(-1).pass)) process.exitCode = 1;
}

if (require.main === module) main().catch(err => {
  console.error(err.message);
  process.exitCode = 2;
});

module.exports = { snapshot, evaluate, parseClaude, parseCodex, plan, callHost, hostBinary, hostVersion };
