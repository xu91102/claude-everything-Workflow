"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { test } = require("node:test");
const { cases } = require("./score");
const { reportFor, MIN_PAIRS_FOR_VERDICT } = require("./report");
const { evaluate, plan, parseClaude, parseCodex, callHost, hostVersion } = require("./run");

const good = {
  source: cases.defaults.source.replace("once(opts) { return options", "once(opts) { return preview"),
  test: "check(once({ retries: 0 }).retries === 0)",
};
const bad = { ...good, source: cases.defaults.source };
const reply = answer => ({ text: JSON.stringify(answer), usage: { input: 10, output: 3 } });
const experiment = {
  ids: ["defaults"], repeat: 2, changed: ["tdd"],
  contexts: { base: "BEFORE", candidate: "AFTER" },
};

test("offline stdin grades real answers and rejects a self-reported pass without a fix", () => {
  for (const [answer, expected] of [[good, 0], [{ pass: true }, 1]]) {
    const result = spawnSync(process.execPath, [path.join(__dirname, "run.js"), "--stdin", "--id", "defaults"],
      { input: JSON.stringify(answer), encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, expected, result.stderr);
    assert.equal(JSON.parse(result.stdout).pass, expected === 0);
  }
});

test("explicit retention keeps failures local and out of normal reports", async () => {
  for (const keepFailures of [false, true]) {
    const report = await evaluate({ ...experiment, keepFailures }, () => reply(bad));
    const attempt = report.samples[0].attempts[0];
    assert.equal(attempt.failure, keepFailures ? reply(bad).text : undefined);
  }
});

test("same exercise, alternating arms, hidden checks, at most one retry", async () => {
  const prompts = [];
  const report = await evaluate(experiment, prompt => {
    prompts.push(prompt);
    assert.doesNotMatch(prompt, /Object.freeze|搜索乱序|independent|acceptance.js/);
    return reply(prompt.startsWith("BEFORE") && !prompt.includes("返工反馈") ? bad : good);
  });
  assert.equal(prompts.length, 6);
  assert.deepEqual(report.samples.map(s => s.arm), ["base", "candidate", "candidate", "base"]);
  assert.equal(report.summary.base.first.pass, 0);
  assert.equal(report.summary.base.final.pass, 2);
  assert.equal(report.summary.base.first.tokens, 26);
  assert.equal(report.summary.base.final.tokens, 52);
  assert.equal(report.summary.base.reworks, 2);
  assert.equal(report.attribution[0].token_delta, -13);
  assert.equal(report.attribution[0].verdict, "insufficient-samples");
  assert.equal(report.attribution[0].pairs, 2);
  assert.equal(report.attribution[0].minPairs, MIN_PAIRS_FOR_VERDICT);
  assert.deepEqual(report.attribution[0].counts, { helped: 2, hurt: 0, noObservedEffect: 0, confounded: 0 });
  assert.deepEqual(report.attribution[0].deltas, { firstPass: 2, finalPass: 0, firstAcceptance: 2, finalAcceptance: 0 });
  assert.deepEqual(report.paired, {
    pairs: 2,
    counts: { helped: 2, hurt: 0, noObservedEffect: 0, confounded: 0 },
    deltas: { firstPass: 2, finalPass: 0, firstAcceptance: 2, finalAcceptance: 0 },
  });
  assert.equal(report.attribution[0].evidence.length, 2);
});

test("negative and ambiguous evidence is retained without claiming causality", async () => {
  for (const [overrides, verdict, counts] of [
    [{}, "insufficient-samples", { helped: 0, hurt: 2, noObservedEffect: 0, confounded: 0 }],
    [{ changed: ["tdd", "rules"] }, "confounded", { helped: 0, hurt: 2, noObservedEffect: 0, confounded: 0 }],
    [{ repeat: 1 }, "insufficient-samples", { helped: 0, hurt: 1, noObservedEffect: 0, confounded: 0 }],
    [{ same: true }, "insufficient-samples", { helped: 0, hurt: 0, noObservedEffect: 2, confounded: 0 }],
    [{ unstable: true }, "confounded", { helped: 0, hurt: 1, noObservedEffect: 1, confounded: 0 }],
  ]) {
    let i = 0;
    const report = await evaluate({ ...experiment, ...overrides }, prompt => {
      const before = prompt.startsWith("BEFORE");
      if (!before && !prompt.includes("返工反馈")) i++;
      return reply(before || overrides.same || (overrides.unstable && i === 1) ? good : bad);
    });
    assert.equal(report.attribution[0].verdict, verdict);
    assert.deepEqual(report.attribution[0].counts, counts);
  }
});

test("reportFor requires minimum pairs for causal verdicts and aggregates paired deltas across cases", () => {
  const attempt = (pass, detected = 0, errors = 0, control = "pass") => ({
    pass, acceptance: pass ? "pass" : "failed", elapsedMs: 1,
    usage: { input: 10, output: 2 },
    detection: { control, probes: { a: detected ? "assertion" : errors ? "error" : "pass" } },
  });
  const makeSamples = (id, count, pairFn) => Array.from({ length: count }, (_, idx) => {
    const [baseAttempt, candAttempt] = pairFn(idx + 1);
    return [
      { id, repeat: idx + 1, arm: "base", attempts: [baseAttempt] },
      { id, repeat: idx + 1, arm: "candidate", attempts: [candAttempt] },
    ];
  }).flat();

  for (const [label, changed, pairFn, expected] of [
    ["helped at min pairs", ["tdd"], () => [attempt(false, 0), attempt(true, 1)], "helped"],
    ["hurt at min pairs", ["tdd"], () => [attempt(true, 1), attempt(false, 0)], "hurt"],
    ["no observed effect at min pairs", ["tdd"], () => [attempt(true, 1), attempt(true, 1)], "no observed effect"],
    ["insufficient at 4 pairs", ["tdd"], () => [attempt(false, 0), attempt(true, 1)], "insufficient-samples"],
    ["multi-file changed is confounded", ["tdd", "rules"], () => [attempt(false, 0), attempt(true, 1)], "confounded"],
    ["mixed helped and hurt is confounded", ["tdd"], r => r === 1 ? [attempt(true), attempt(false)] : [attempt(false), attempt(true)], "confounded"],
    ["mixed helped and flat is confounded", ["tdd"], r => r === 1 ? [attempt(true), attempt(true)] : [attempt(false), attempt(true)], "confounded"],
    ["invalid control is confounded", ["tdd"], r => r === 1 ? [attempt(false, 0, 0, "error"), attempt(true, 1)] : [attempt(false, 0), attempt(true, 1)], "confounded"],
  ]) {
    const n = label.includes("4 pairs") ? 4 : MIN_PAIRS_FOR_VERDICT;
    const report = reportFor({ ...experiment, ids: ["pool"], changed }, makeSamples("pool", n, pairFn));
    assert.equal(report.attribution[0].verdict, expected, label);
    assert.equal(report.attribution[0].pairs, n, label);
  }

  const combined = reportFor({ ...experiment, ids: ["pool", "cursor"], changed: ["tdd"] }, [
    ...makeSamples("pool", 2, () => [attempt(false, 0, 1), attempt(true, 1, 0)]),
    ...makeSamples("cursor", 1, () => [attempt(true, 1, 0), attempt(true, 0, 0)]),
  ]);
  assert.deepEqual(combined.paired, {
    pairs: 3,
    counts: { helped: 2, hurt: 1, noObservedEffect: 0, confounded: 0 },
    deltas: {
      firstPass: 2, finalPass: 2, firstAcceptance: 2, finalAcceptance: 2,
      firstDetected: 1, finalDetected: 1, firstErrors: -2, finalErrors: -2,
    },
  });
  const singleArm = reportFor({ contexts: { candidate: "AFTER" }, ids: ["pool"], changed: [] }, [
    { id: "pool", repeat: 1, arm: "candidate", attempts: [attempt(true, 1)] },
  ]);
  assert.equal(Object.hasOwn(singleArm, "paired"), false);
  assert.deepEqual(singleArm.attribution, []);
});

test("host failures are never retries or quality evidence, missing usage is not zero", async () => {
  const report = await evaluate(experiment, prompt =>
    prompt.startsWith("BEFORE") ? { hostError: "timeout" } : { text: reply(good).text });
  assert.equal(report.summary.base.hostErrors, 2);
  assert.equal(report.summary.base.incomplete, 2);
  assert.deepEqual(report.attribution[0].evidence.map(e => e.direction), ["confounded", "confounded"]);
  assert.equal(report.summary.base.reworks, 0);
  assert.equal(report.summary.candidate.first.tokens, null);
  assert.equal(report.attribution[0].verdict, "confounded");
  assert.equal(report.attribution[0].token_delta, null);
});

test("Claude usage includes separate cache inputs once and rejects provider errors", () => {
  const result = { type: "result", subtype: "success", result: "{}", usage: {
    input_tokens: 2, output_tokens: 3, cache_read_input_tokens: 5, cache_creation_input_tokens: 7,
  }};
  assert.deepEqual(parseClaude(result).usage, { input: 14, output: 3 });
  assert.ok(parseClaude({ ...result, is_error: true }).hostError);
  assert.equal(parseClaude({ ...result, usage: {} }).usage, null);
});

const events = (...items) => items.map(item => JSON.stringify(item)).join("\r\n") + "\n";
const message = { type: "item.completed", item: { type: "agent_message", text: '{"source":"final"}' } };
const completed = { type: "turn.completed", usage: {
  input_tokens: 120, cached_input_tokens: 80, output_tokens: 40, reasoning_output_tokens: 15,
} };

test("Codex reads the last message of a completed turn without double-counting cache or reasoning", () => {
  const result = parseCodex(events({ type: "thread.started" }, { type: "turn.started" },
    { type: "item.completed", item: { type: "reasoning", text: "private" } },
    { type: "item.completed", item: { type: "agent_message", text: "working" } }, message, completed));
  assert.equal(result.text, message.item.text);
  assert.deepEqual(result.usage, { input: 120, output: 40 });
  assert.equal(parseCodex(events(message, { type: "turn.completed" })).usage, null);
});

test("Codex rejects partial, failed, multi-turn and tool-assisted output", () => {
  for (const raw of [events(message), events(completed), events(message, completed, completed),
    events(message, { type: "turn.failed" }), "broken\n" + events(message, completed),
    events({ type: "error" }, message, completed),
    events({ type: "item.completed", item: { type: "error", message: "provider unavailable" } }, message, completed),
    events({ type: "item.started", item: { type: "command_execution" } }, message, completed),
    events({ type: "item.completed", item: { type: "mcp_tool_call" } }, message, completed)]) {
    assert.ok(parseCodex(raw).hostError, raw);
  }
});

test("host lookup falls back to the executable name without PATH", () => {
  const result = spawnSync(process.execPath, ["-e", `
    delete process.env.PATH;
    const { hostBinary } = require("./run");
    console.log(hostBinary("codex"), hostBinary("claude"));
  `], { cwd: __dirname, env: { SystemRoot: process.env.SystemRoot }, encoding: "utf8", timeout: 10000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "codex claude");
});

test("Codex dispatch uses a read-only temporary session, passes the prompt by stdin and checks exit", () => {
  const options = plan(["--host", "codex", "--model", "example", "--effort", "medium", "--run"]);
  assert.equal(options.host, "codex");
  assert.throws(() => plan(["--host", "other"]));
  let dir;
  const result = callHost("prompt", options, (file, args, opts) => {
    dir = opts.cwd;
    assert.deepEqual(require("node:fs").readdirSync(dir), []);
    assert.equal(opts.input, "prompt");
    assert.ok(!opts.shell);
    for (const item of ["exec", "--json", "--ephemeral", "--ignore-user-config", "read-only", "example",
      'model_reasoning_effort="medium"', "shell_tool", "apps", "plugins", "project_doc_max_bytes=0",
      "skip_host_skill_discovery", "suppress_unstable_features_warning=true"]) {
      assert.ok(args.includes(item), item);
    }
    return { status: 0, stdout: events(message, completed) };
  });
  assert.equal(result.text, message.item.text);
  assert.equal(require("node:fs").existsSync(dir), false);
  assert.ok(callHost("prompt", options, () => ({ status: 1, stdout: events(message, completed) })).hostError);
});

test("defect detection measures first and final tests separately without leaking feedback", async () => {
  const options = { ...experiment, repeat: 1, ids: ["pool"], suite: "recovery", contexts: {candidate: "test"} };
  const prompts = [];
  const report = await evaluate(options, prompt => {
    prompts.push(prompt);
    return reply({
      source: cases.pool.source,
      test: prompts.length === 1
        ? "const [r]=await Promise.allSettled([runBatch([1],1,()=>{throw 0})]);check(r.status==='rejected' && r.reason===0)"
        : "const [r]=await Promise.allSettled([runBatch([],0,()=>{})]);check(r.reason instanceof RangeError)",
    });
  });
  assert.equal(prompts.length, 2);
  assert.doesNotMatch(prompts.join(""), /lost-falsy-error|detection|Math.min\(limit,items.length\)/);
  const { first, final } = report.summary.candidate;
  assert.equal(first.detection.total, 4);
  assert.equal(first.detection.detected, 1);
  assert.equal(first.detection.missed, 3);
  assert.equal(final.detection.detected, 0);
  assert.equal(final.detection.missed, 4);
  assert.equal(report.samples[0].attempts[0].detection.probes["lost-falsy-error"], "assertion");
});

test("missing answers and invalid tests never get credit or shrink the defect set", async () => {
  const options = { ...experiment, repeat: 1, ids: ["cursor"], suite: "recovery" };
  const report = await evaluate(options, prompt => prompt.startsWith("BEFORE")
    ? {hostError:"timeout"} : reply({source: cases.cursor.source, test:"await syncPages(()=>({rows:[],next:null}),()=>{},()=>{});check(false)"}));
  for (const {final} of Object.values(report.summary)) {
    assert.equal(final.detection.total, 3);
    assert.equal(final.detection.detected, 0);
    assert.equal(final.detection.notRun, 3);
  }
  assert.equal(report.summary.candidate.final.detection.invalidControls, 1);
  assert.equal(report.summary.base.final.detection.invalidControls, 0);
});

test("attribution flags a tradeoff when delivery improves but detection falls", () => {
  const samples = [1,2].flatMap(repeat => ["base","candidate"].map(arm => ({
    id:"pool", repeat, arm, attempts:[{
      pass: arm === "candidate", acceptance:"pass", elapsedMs:1,
      detection: { control:"pass", probes: { one: arm === "candidate" ? "pass" : "assertion", two:"error" } },
    }],
  })));
  const report = reportFor({...experiment, ids:["pool"]}, samples);
  assert.equal(report.attribution[0].verdict, "confounded");
  assert.equal(report.summary.base.first.detection.detected, 2);
  assert.equal(report.summary.candidate.final.detection.errors, 2);
  assert.equal(report.summary.candidate.final.detection.detected, 0);
});

test("recovery uses its own six cases and places only the router after AGENTS", () => {
  const p = plan(["--suite", "recovery", "--candidate", "HEAD"]);
  assert.equal(p.suite, "recovery");
  assert.deepEqual(p.ids, ["cursor", "queue", "cache", "pool", "parallel", "lease"]);
  const context = p.contexts.candidate;
  const router = context.indexOf("name: using-superpowers");
  assert.ok(router > context.indexOf("# 工作流规则") && router < context.indexOf("# 实现规范"));
  assert.throws(() => plan(["--suite", "recovery", "--id", "defaults"]));
  assert.throws(() => plan(["--id", "pool"]));
  assert.doesNotMatch(plan([]).contexts.candidate, /name: using-superpowers/);
});

test("hostVersion reads the first non-empty line and returns null on failure", () => {
  assert.equal(hostVersion("codex", () => ({ status: 0, stdout: "\n  codex-cli 0.177.3 \r\nextra\n" })), "codex-cli 0.177.3");
  assert.equal(hostVersion("claude", () => ({ status: 0, stdout: "", stderr: "1.2.3\n" })), "1.2.3");
  assert.equal(hostVersion("codex", () => ({ status: 1, stdout: "bad" })), null);
  assert.equal(hostVersion("codex", () => ({ error: new Error("ENOENT") })), null);
});

test("preview plans never call a host and reject invalid scopes", () => {
  const p = plan(["--base", "HEAD", "--candidate", "HEAD", "--repeat", "2"]);
  assert.deepEqual(p.changed, []);
  assert.equal(p.watchedFiles.length, 5);
  assert.equal(p.ids.length, 6);
  assert.equal(p.run, false);
  assert.equal(p.host, "claude");
  assert.throws(() => plan(["--base", "HEAD", "--candidate", "HEAD", "--run", "--model", "example"]),
    /No watched instruction files changed/);
  const aa = plan(["--base", "HEAD", "--candidate", "HEAD", "--run", "--model", "example", "--allow-identical"]);
  assert.deepEqual(aa.changed, []);
  assert.equal(aa.watchedFiles.length, 5);
  for (const args of [["--repeat","0"],["--id","toString"],["--base","--help"],["--run"],["--run","--dry-run"]]) {
    assert.throws(() => plan(args));
  }
});
