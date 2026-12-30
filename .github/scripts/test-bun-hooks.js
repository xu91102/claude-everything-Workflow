"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "../..");
const cli = path.join(root, "bin/claude-everything-workflow.js");
const windows = process.platform === "win32";

function fixture(t) {
  const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "cew bun "));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const env = { ...process.env, HOME: home, USERPROFILE: home, ECC_HOOK_PROFILE: "standard", ECC_DISABLED_HOOKS: "" };
  delete env.CLAUDE_PLUGIN_ROOT;
  const install = (args, overrides) => spawnSync(process.execPath, [cli, "install", ...args], {
    cwd: root, env: { ...env, ...overrides }, encoding: "utf8", timeout: 90000,
  });
  return { home, env, install };
}

test("invalid or missing Hook runtime fails before installation", t => {
  const { home, install } = fixture(t);
  const invalid = install(["--hook-runtime=unknown"]);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Unknown option/);
  const duplicate = install(["--hook-runtime=node", "--hook-runtime=bun"]);
  assert.equal(duplicate.status, 1);
  assert.match(duplicate.stderr, /only once/);
  const missing = install(["--hook-runtime=bun"], { PATH: home });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /Bun/);
  if (!windows) {
    const old = path.join(home, "bun");
    fs.writeFileSync(old, "#!/bin/sh\necho 1.2.14\n", { mode: 0o755 });
    const unsupported = install(["--hook-runtime=bun", "--dry-run"], { PATH: home });
    assert.match(unsupported.stderr, /Bun 1.4.2/);
    assert.equal(unsupported.status, 1);
  }
  assert.equal(fs.existsSync(path.join(home, ".claude")), false);
  assert.equal(fs.existsSync(path.join(home, ".codex")), false);
});

test("automatic selection falls back to Node and ignores npm-local Bun", { skip: windows }, t => {
  const { home, install } = fixture(t);
  const localBin = path.join(home, "node_modules", ".bin");
  fs.mkdirSync(localBin, { recursive: true });
  const marker = path.join(home, "probed");
  fs.writeFileSync(path.join(localBin, "bun"), '#!/bin/sh\ntouch "$HOME/probed"\necho 1.4.2\n', { mode: 0o755 });
  const bun = path.join(home, "bun");
  fs.writeFileSync(bun, "#!/bin/sh\necho 1.2.14\n", { mode: 0o755 });
  const result = install(["--codex-only"], { PATH: [localBin, home, process.env.PATH].join(path.delimiter) });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.existsSync(marker), false);
  assert.match(result.stdout, /Hook runtime: Node/);
  const hooks = JSON.parse(fs.readFileSync(path.join(home, ".codex/hooks.json"), "utf8"));
  assert.match(hooks.hooks.PostToolUse[0].hooks[0].command, /^node /);
});

test("install, run and switch quality hooks in all three hosts", t => {
  const { home, env, install } = fixture(t);
  const ag = path.join(home, ".gemini/config/plugins/claude-everything-workflow");
  const read = file => JSON.parse(fs.readFileSync(path.join(home, file), "utf8"));
  const team = { type: "command", command: "node team.js" };
  for (const file of [".claude/settings.json", ".codex/hooks.json"]) {
    fs.mkdirSync(path.dirname(path.join(home, file)));
    fs.writeFileSync(path.join(home, file), JSON.stringify({
      hooks: { PostToolUse: [{ matcher: "^apply_patch$", hooks: [team] }] },
    }));
  }
  fs.mkdirSync(path.join(home, ".gemini"));
  const run = (...args) => {
    const result = install(args);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  };
  run("--hook-runtime=bun", "--dry-run");
  assert.equal(fs.existsSync(ag), false);
  run("--hook-runtime=node");
  const configs = () => [
    read(".claude/settings.json"), read(".codex/hooks.json"),
    read(".gemini/config/plugins/claude-everything-workflow/hooks.json"),
  ];
  const node = configs();
  assert.match(node[0].hooks.PreToolUse[0].hooks[0].command, /^node /);
  run();
  const bun = configs();
  run("--hook-runtime=bun");
  assert.deepEqual(configs(), bun);

  const [claude, codex, gravity] = bun;
  const [personal, edit, observe] = claude.hooks.PostToolUse;
  assert.equal(claude.hooks.PostToolUse.length, 3);
  assert.equal(claude.hooks.PreToolUse.length, 1);
  assert.deepEqual(personal.hooks, [team]);
  assert.match(observe.hooks[0].command, /^node /);
  assert.deepEqual(codex.hooks.PostToolUse[0].hooks, [team]);
  assert.equal(codex.hooks.PostToolUse.length, 2);
  const project = path.join(home, "project");
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, ".env"), "GIT_DIR=missing-repo\n");
  fs.writeFileSync(path.join(project, "bunfig.toml"), 'preload = ["./missing.js"]\n');
  const invoke = (hook, data, status = 0, cwd = project) => {
    const command = windows && hook.commandWindows || hook.command;
    assert.match(command, /^bun /);
    const result = spawnSync(command, {
      cwd, env, shell: true, encoding: "utf8", input: JSON.stringify(data), timeout: 15000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr);
    if (status === 0) assert.ok(result.stdout.trim(), `No output from ${command}: ${result.stderr}`);
    return result;
  };
  const content = "try { save() } catch {}";
  const file = path.join(project, "demo.ts");
  fs.writeFileSync(file, content);
  const warning = invoke(edit.hooks[0], { tool_input: { file_path: file } });
  assert.match(JSON.parse(warning.stdout).hookSpecificOutput.additionalContext, /疑似吞错/);
  if (!windows) {
    const alias = path.join(home, "alias");
    fs.symlinkSync(home, alias, "dir");
    const viaAlias = { ...edit.hooks[0], command: edit.hooks[0].command.replaceAll("$HOME/", "$HOME/alias/") };
    const linked = invoke(viaAlias, { tool_input: { file_path: file } });
    assert.equal(linked.stdout, warning.stdout);
  }
  const outside = path.join(project, "outside.js");
  fs.writeFileSync(outside, 'throw new Error("outside the Hook root")');
  const rejected = spawnSync("bun", [path.join(home, ".claude/hooks/runtime/run-with-flags.js"),
    "post:edit:quality", outside, "standard,strict"], { cwd: home, env, input: "{}", encoding: "utf8" });
  assert.match(rejected.stderr, /Path traversal rejected/);
  const patch = invoke(codex.hooks.PostToolUse[1].hooks[0], {
    tool_name: "apply_patch", tool_input: { command: `*** Begin Patch\n*** Add File: demo.ts\n+${content}\n*** End Patch` },
  });
  assert.match(JSON.parse(patch.stdout).hookSpecificOutput.additionalContext, /疑似吞错/);
  const post = invoke(gravity["cew-exception-handling"].PostToolUse[0].hooks[0], {
    toolCall: { name: "write_file", args: { Path: file, Content: content } }, result: "kept",
  }, 0, ag);
  assert.match(JSON.parse(post.stdout).overwriteResult, /^kept.*疑似吞错/s);
  const command = 'git commit -m "test: example"';
  fs.writeFileSync(file, 'const apiKey = "' + "x".repeat(24) + '";\n');
  for (const args of [["init", "-q"], ["add", "demo.ts"]]) {
    const result = spawnSync("git", args, { env, cwd: project });
    assert.equal(result.status, 0);
  }
  const blocked = invoke(claude.hooks.PreToolUse[0].hooks[0], { tool_input: { command } }, 2);
  assert.match(blocked.stderr, /demo\.ts:1/);
  const pre = invoke(gravity["cew-commit-quality"].PreToolUse[0].hooks[0], {
    cwd: project, toolCall: { name: "run_command", args: { CommandLine: command } },
  }, 0, ag);
  const decision = JSON.parse(pre.stdout);
  assert.equal(decision.decision, "deny");
  assert.match(decision.reason, /demo\.ts:1/);
  run("--hook-runtime=node");
  assert.deepEqual(configs(), node);
});
