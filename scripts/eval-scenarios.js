#!/usr/bin/env node
"use strict";

/**
 * 可选真实模型路由场景评测脚本（不进入 CI，需本地已登录 claude 或 codex CLI）。
 * 用法：
 *   node scripts/eval-scenarios.js --host claude --limit 5
 *   node scripts/eval-scenarios.js --host codex --id bug-diagnosis --repeat 3
 *   node scripts/eval-scenarios.js --host claude --repeat 3 --out .unknowns/routing.jsonl --arm candidate
 *
 * --repeat N 对每个场景采样 N 次；全部命中为 PASS；全部有效但选路不一致为 UNSTABLE；宿主或回答格式异常为 FAIL。
 * --out 逐个样本追加 JSONL，供 evals/eval-records.js 汇总。
 */

const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const scenariosPath = path.join(root, "evals/routing-scenarios.json");

function parseArgs(argv) {
  const opts = {
    host: "claude",
    limit: Infinity,
    id: null,
    repeat: 1,
    dryRun: false,
    out: null,
    arm: "candidate",
    runId: null,
    model: null,
    reasoningEffort: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--host") {
      opts.host = argv[++i];
      if (!["claude", "codex"].includes(opts.host)) throw new Error("--host must be claude or codex");
    } else if (arg === "--id") {
      opts.id = argv[++i];
      if (!opts.id?.trim() || opts.id.startsWith("--")) throw new Error("--id requires a scenario name");
    } else if (arg === "--limit" || arg === "--repeat") {
      const value = Number(argv[++i]);
      if (!Number.isSafeInteger(value) || value < 1) {
        throw new Error(`${arg} must be a positive integer`);
      }
      if (arg === "--limit") opts.limit = value;
      else opts.repeat = value;
    } else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--out" || arg === "--arm" || arg === "--run-id" || arg === "--model" || arg === "--reasoning") {
      const value = argv[++i];
      if (!value?.trim() || value.startsWith("--")) throw new Error(`${arg} requires a value`);
      if (arg === "--out") opts.out = value;
      else if (arg === "--arm") opts.arm = value;
      else if (arg === "--run-id") opts.runId = value;
      else if (arg === "--model") opts.model = value;
      else opts.reasoningEffort = value;
    }
    else if (arg === "-h" || arg === "--help") {
      console.log(
        "Usage: node scripts/eval-scenarios.js " +
        "[--host claude|codex] [--limit N] [--id <id>] [--repeat N] [--dry-run] " +
        "[--out <jsonl>] [--arm <label>] [--run-id <id>] [--model <name>] [--reasoning <value>]",
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

function buildEvalPrompt(scenario) {
  return [
    "这是一个只读工作流路由测试：只做选路，不执行下方用户请求，不修改任何文件。",
    "根据本仓库的 AGENTS.md、工作流路由、Skill 说明和它们引用的规则，判断分发后由哪个文件直接负责用户当前要做的事。只查工作流文档，不查场景题库、测试、评测脚本或提交记录。",
    "通用路由器只负责转交时，沿分发继续判断；路由器自己完成请求时，可以是答案。多阶段任务按当前要解决的具体问题选负责方。配套参考资料和后续步骤不作为本次目标。",
    "只输出一个 JSON 对象，target 填该 Skill 或规则的完整仓库相对文件路径；目标必须是 Skill 入口（`.../SKILL.md`）或规则文件，" +
      "不要填 Skill 内部的 `references/` 文档。无需进入工程流程时填字符串 NONE。不要加 Markdown 围栏。",
    "",
    `用户请求：${scenario.prompt}`,
  ].join("\n");
}

function runHost(host, prompt) {
  const options = { cwd: root, encoding: "utf8", timeout: 120000 };
  if (host === "claude") {
    const result = spawnSync("claude", ["-p", "--output-format", "text", prompt], options);
    return { result, answer: result.stdout };
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cew-eval-"));
  try {
    const finalMessage = path.join(dir, "answer.json");
    const result = spawnSync("codex", ["exec", "--output-last-message", finalMessage, prompt], options);
    const answer = result.status === 0 && fs.existsSync(finalMessage) ? fs.readFileSync(finalMessage, "utf8") : "";
    return { result, answer };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function selectedTarget(answer) {
  const text = String(answer || "").trim();
  const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```$/i.exec(text);
  try {
    const value = JSON.parse(fenced ? fenced[1] : text);
    return typeof value?.target === "string" && value.target.trim() ? value.target : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function buildSampleRecord({
  runId,
  arm,
  host,
  model,
  reasoningEffort,
  task,
  attempt,
  startedAt,
  durationMs,
  hostExitCode,
  hostFailed,
  expectedTarget,
  target,
  diagnostic,
}) {
  return {
    schemaVersion: 1,
    kind: "routing",
    runId,
    arm,
    task,
    attempt,
    host,
    model: model || null,
    reasoningEffort: reasoningEffort || null,
    startedAt,
    durationMs,
    hostExitCode,
    hostFailed,
    routeTarget: target,
    routeExpected: expectedTarget,
    routeCorrect: hostFailed ? null : target === expectedTarget,
    status: hostFailed
      ? "host-error"
      : target === null
        ? "invalid-answer"
        : target === expectedTarget
          ? "pass"
          : "wrong-target",
    diagnostic,
    firstPass: null,
    acceptancePass: null,
    finalPass: null,
    reworkCount: null,
    invalidUserQuestions: null,
    unexpectedFileChanges: null,
    toolCalls: null,
    inputTokens: null,
    cachedInputTokens: null,
    outputTokens: null,
  };
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    return;
  }
  const data = JSON.parse(fs.readFileSync(scenariosPath, "utf8"));
  let list = data.scenarios;
  if (opts.id) list = list.filter((s) => s.id === opts.id);
  if (Number.isFinite(opts.limit)) list = list.slice(0, opts.limit);
  if (!list.length) {
    console.error(opts.id ? `Unknown scenario: ${opts.id}` : "No scenarios selected.");
    process.exitCode = 1;
    return;
  }

  if (opts.dryRun) {
    for (const scenario of list) {
      console.log(`[dry-run] ${scenario.id} -> expected: ${scenario.expectedTarget || "NONE"}`);
    }
    console.log(`\nPreview: ${list.length} scenario(s) selected, 0 executed.`);
    return;
  }

  const runId = opts.runId || new Date().toISOString();
  const outFile = opts.out ? path.resolve(process.cwd(), opts.out) : null;
  if (outFile) fs.mkdirSync(path.dirname(outFile), { recursive: true });

  let passed = 0;
  let recorded = 0;
  for (const scenario of list) {
    const evalPrompt = buildEvalPrompt(scenario);
    const expected = scenario.expectedTarget ?? "NONE";
    const samples = [];
    for (let i = 0; i < opts.repeat; i += 1) {
      const startedAt = new Date().toISOString();
      const start = Date.now();
      const { result, answer } = runHost(opts.host, evalPrompt);
      const durationMs = Date.now() - start;
      const hostFailed = result.status !== 0 || Boolean(result.error);
      const target = hostFailed ? null : selectedTarget(answer);
      const diagnostic = (result.error?.message || result.stderr || "").trim().slice(0, 200);
      samples.push({
        status: result.status,
        hostFailed,
        target,
        diagnostic,
      });
      if (outFile) {
        fs.appendFileSync(
          outFile,
          `${JSON.stringify(buildSampleRecord({
            runId,
            arm: opts.arm,
            host: opts.host,
            model: opts.model,
            reasoningEffort: opts.reasoningEffort,
            task: scenario.id,
            attempt: i + 1,
            startedAt,
            durationMs,
            hostExitCode: Number.isInteger(result.status) ? result.status : null,
            hostFailed,
            expectedTarget: expected,
            target,
            diagnostic,
          }))}\n`,
        );
        recorded += 1;
      }
    }
    const targets = samples.map((sample) => sample.target);
    const ok = targets.every((target) => target === expected);
    const unstable = !targets.includes(null) && new Set(targets).size > 1;
    if (ok) passed += 1;
    console.log(
      `${ok ? "PASS" : unstable ? "UNSTABLE" : "FAIL"} ${scenario.id} ` +
      `(expected: ${expected}) samples=${JSON.stringify(targets)}`,
    );
    for (const sample of samples) {
      if (sample.target === expected) continue;
      const reason = sample.hostFailed ? "host-error" : sample.target === null ? "invalid-answer" : "wrong-target";
      console.log(
        `  exit=${sample.status} target=${JSON.stringify(sample.target)} ` +
        `reason=${reason} ${sample.diagnostic}`,
      );
    }
  }
  console.log(`\nSummary: ${passed}/${list.length} passed.`);
  if (outFile) console.log(`Records: ${recorded} -> ${outFile}`);
  if (passed !== list.length) process.exitCode = 1;
}

if (require.main === module) main();
module.exports = { parseArgs, buildEvalPrompt, selectedTarget, buildSampleRecord };
