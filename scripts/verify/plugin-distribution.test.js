"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "../..");
const readJson = (relative) => JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));

test("both marketplaces resolve to the same self-contained, versioned workflow package", () => {
  const pkg = readJson("package.json");
  const claude = readJson(".claude-plugin/plugin.json");
  const codex = readJson(".codex-plugin/plugin.json");
  for (const manifest of [claude, codex]) {
    assert.equal(manifest.name, pkg.name);
    assert.equal(manifest.version, pkg.version, "bump package and both plugin versions together");
  }
  const markets = [readJson(".claude-plugin/marketplace.json"), readJson(".agents/plugins/marketplace.json")];
  for (const market of markets) {
    assert.equal(market.name, "cew");
    assert.equal(market.plugins.length, 1);
    assert.equal(market.plugins[0].name, pkg.name);
    const source = market.plugins[0].source;
    assert.equal(path.resolve(root, typeof source === "string" ? source : source.path), root);
  }
  const mcp = readJson(".mcp.json");
  assert.equal(mcp.mcpServers["chrome-devtools"].command, "npx");
  assert.ok(mcp.mcpServers["chrome-devtools"].args.includes("--autoConnect"));
  assert.ok(fs.existsSync(path.join(root, codex.skills, "using-superpowers/SKILL.md")));
  const codexHooks = readJson(codex.hooks).hooks;
  assert.deepEqual(Object.keys(codexHooks), ["PostToolUse"]);
  const [patch] = codexHooks.PostToolUse;
  assert.equal(patch.matcher, "^apply_patch$");
  assert.match(patch.hooks[0].command, /PLUGIN_ROOT/);
  assert.ok(fs.existsSync(path.join(root, "hooks/runtime/post-edit.js")));
  const handler = patch.hooks[0];
  const result = spawnSync(process.platform === "win32" ? handler.commandWindows : handler.command, {
    shell: true, encoding: "utf8", timeout: 5000,
    env: { ...process.env, PLUGIN_ROOT: root, ECC_HOOK_PROFILE: "strict", ECC_DISABLED_HOOKS: "" },
    input: JSON.stringify({ tool_name: "apply_patch", tool_input: {
      command: "*** Begin Patch\n*** Add File: sample.ts\n+save().catch(() => {});\n*** End Patch",
    } }),
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(JSON.parse(result.stdout).hookSpecificOutput.additionalContext, /疑似吞错/);
  const hooks = readJson(claude.hooks).hooks;
  for (const groups of Object.values(hooks)) {
    for (const group of groups) {
      for (const hook of group.hooks) {
        assert.ok(hook.command.includes("${CLAUDE_PLUGIN_ROOT}"));
        assert.ok(!hook.command.includes("$HOME"));
        const entry = hook.command.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^\"]+)"/)[1];
        assert.ok(fs.existsSync(path.join(root, entry)), entry);
      }
    }
  }
});
