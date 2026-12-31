"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { installRules, finalizeBackups, BACKUP_ROOT_NAME } = require("../install-rules");
const { installAntigravity, parseFrontmatter } = require("../install-antigravity");

const sourceRoot = path.resolve(__dirname, "../..");
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cew-rules-"));
const read = (file) => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const messages = [];
const install = (name, host = "claude-code", dryRun = false) => installRules({
  sourceRoot, installRoot: path.join(tempRoot, name), host, dryRun,
  log: (message) => messages.push(message),
});

function checkLegacyMigration() {
  const fixture = path.join(tempRoot, "legacy-source");
  fs.mkdirSync(path.join(fixture, "rules/common"), { recursive: true });
  fs.mkdirSync(path.join(fixture, "scripts"));
  fs.writeFileSync(path.join(fixture, "rules/common/testing.md"), "Current distribution\n");
  const previous = "Previous distribution\n";
  const hash = crypto.createHash("sha256").update(previous).digest("hex");
  fs.writeFileSync(path.join(fixture, "rules/02-implementation.md"), "New resident distribution\n");
  fs.writeFileSync(path.join(fixture, "scripts/legacy-common-rule-hashes.json"),
    JSON.stringify({
      files: {
        "common/testing.md": [hash],
        "02-implementation.md": [hash],
        "common/performance.md": [hash],
      },
    }));
  const target = path.join(tempRoot, "legacy-target");
  fs.mkdirSync(path.join(target, "rules/common"), { recursive: true });
  fs.mkdirSync(path.join(target, "references/rules/common"), { recursive: true });
  const resident = path.join(target, "rules/02-implementation.md");
  fs.writeFileSync(resident, previous.replace(/\n/g, "\r\n"));
  fs.writeFileSync(path.join(target, "rules/common/testing.md"), previous.replace(/\n/g, "\r\n"));
  fs.writeFileSync(path.join(target, "references/rules/common/performance.md"), previous);
  fs.writeFileSync(path.join(target, "references/rules/common/hooks.md"), "Personal hook policy\n");
  const options = { sourceRoot: fixture, installRoot: target, host: "claude-code", log: () => {} };
  installRules({ ...options, dryRun: true });
  assert.equal(read(resident), previous);
  assert.equal(read(path.join(target, "rules/common/testing.md")), previous);
  assert.equal(read(path.join(target, "references/rules/common/performance.md")), previous);
  installRules(options);
  assert.equal(read(resident), "New resident distribution\n", "upgrade an unmodified resident rule");
  assert.equal(fs.existsSync(path.join(target, "rules/common/testing.md")), false);
  assert.equal(fs.existsSync(path.join(target, "references/rules/common/performance.md")), false);
  assert.equal(read(path.join(target, "references/rules/common/hooks.md")), "Personal hook policy\n");
  assert.equal(read(path.join(target, "references/rules/common/testing.md")), "Current distribution\n");

  const previousReference = path.join(target, "references/rules/02-implementation.md");
  fs.writeFileSync(previousReference, previous.replace(/\n/g, "\r\n"));
  fs.unlinkSync(path.join(target, "rules/02-implementation.md"));
  const cold = path.join(target, "references/rules/common/testing.md");
  fs.writeFileSync(cold, previous);
  installRules({ ...options, backupId: "20261125100000" });
  assert.equal(read(cold), "Current distribution\n");
  assert.equal(read(path.join(target, "rules/02-implementation.md")), "New resident distribution\n");
  assert.equal(fs.existsSync(previousReference), false);
  assert.equal(
    read(path.join(target, BACKUP_ROOT_NAME, "20261125100000/references/rules/common/testing.md")),
    previous,
  );
  assert.equal(fs.existsSync(cold + ".bak." + hash), false);

  // Legacy inline .bak.* files and older backup directories are cleaned on finalizeBackups.
  fs.writeFileSync(path.join(target, "AGENTS.md.bak.20260101000000"), "old top backup\n");
  fs.writeFileSync(path.join(target, "rules/01-base.md.bak.deadbeef"), "old rule backup\n");
  fs.writeFileSync(cold + ".bak." + hash, previous);
  const olderSnapshot = path.join(target, BACKUP_ROOT_NAME, "20261124000000");
  fs.mkdirSync(path.join(olderSnapshot, "references/rules/common"), { recursive: true });
  fs.writeFileSync(path.join(olderSnapshot, "references/rules/common/testing.md"), "Superseded backup\n");
  fs.writeFileSync(path.join(target, BACKUP_ROOT_NAME, "20261124000000/AGENTS.md"), "older\n");
  finalizeBackups({ installRoot: target, dryRun: true, log: () => {} });
  assert.equal(read(path.join(olderSnapshot, "references/rules/common/testing.md")), "Superseded backup\n");
  finalizeBackups({ installRoot: target, log: () => {} });
  assert.equal(fs.existsSync(path.join(olderSnapshot, "references")), false);
  assert.equal(read(path.join(target, BACKUP_ROOT_NAME, "20261125100000/references/rules/common/testing.md")), previous);
  assert.equal(fs.existsSync(path.join(target, "AGENTS.md.bak.20260101000000")), false);
  assert.equal(fs.existsSync(path.join(target, "rules/01-base.md.bak.deadbeef")), false);
  assert.equal(fs.existsSync(cold + ".bak." + hash), false);
  const backups = path.join(target, BACKUP_ROOT_NAME);
  assert.equal(read(path.join(backups, "legacy/AGENTS.md.bak.20260101000000")), "old top backup\n");
  assert.equal(read(path.join(backups, "legacy/rules/01-base.md.bak.deadbeef")), "old rule backup\n");
  assert.equal(read(path.join(backups, "20261124000000/AGENTS.md")), "older\n",
    "a later partial backup must preserve the only copy of each unchanged file");
}

function checkPromotedImplementationRule() {
  const filename = "02-implementation.md";
  const target = path.join(tempRoot, "promoted");
  const cold = path.join(target, "references/rules", filename);
  const resident = path.join(target, "rules", filename);
  const custom = "My implementation policy\r\n";
  fs.mkdirSync(path.dirname(cold), { recursive: true });
  fs.writeFileSync(cold, custom);
  install("promoted", "claude-code", true);
  assert.equal(fs.existsSync(resident), false);
  assert.equal(fs.readFileSync(cold, "utf8"), custom);
  install("promoted");
  assert.equal(fs.readFileSync(resident, "utf8"), custom, "promote personal rules byte-for-byte");
  install("promoted");
  assert.equal(fs.readFileSync(resident, "utf8"), custom, "preserve promoted rules on reinstall");
  assert.equal(fs.existsSync(cold), false);

  fs.writeFileSync(cold, "Separate personal reference\n");
  install("promoted");
  assert.equal(fs.readFileSync(resident, "utf8"), custom, "existing personal resident rules take priority");
  assert.equal(read(cold), "Separate personal reference\n", "preserve conflicting personal copies");

  fs.copyFileSync(path.join(sourceRoot, "rules", filename), resident);
  install("promoted");
  assert.equal(read(resident), "Separate personal reference\n", "repair a previously shadowed policy");
  assert.equal(fs.existsSync(cold), false);

  // Claude Code needs the last distributed hash to distinguish stock rules from personal edits.
  const legacyManifest = JSON.parse(
    fs.readFileSync(path.join(sourceRoot, "scripts/legacy-common-rule-hashes.json"), "utf8"),
  );
  for (const [label, expectedHash] of [
    ["v0.2.24", "83ea558be04af50d6f7f844d7e78aadc089da443b9eba58738e286b8b5345466"],
    ["v0.2.27", "cd5662294fde605a492bae6d036de053751cd159790a1e50872d370c2ed6848f"],
  ]) {
    assert.ok(
      legacyManifest.files[filename].includes(expectedHash),
      `${label} 02-implementation.md hash must be recorded for Claude Code upgrades`,
    );
  }
}

function checkCodexImplementationRuleUpgrades() {
  const fixture = path.join(tempRoot, "codex-release");
  const target = path.join(tempRoot, "codex-existing");
  const filename = "02-implementation.md";
  const source = path.join(fixture, "rules", filename);
  const active = path.join(target, "rules", filename);
  const old = "Original release\n";
  const initial = "# Implementation\nScope: fix bugs.\n\n# Checks\nRun unit tests.\n";
  const personal = initial.replace("fix bugs.", "fix bugs. Leave unrelated work alone.").replace(/\n/g, "\r\n");
  const updated = initial.replace("unit tests", "unit and integration tests");
  const base = path.join(target, ".cew-rule-state", "02-implementation.base.md");
  const incoming = path.join(target, ".cew-rule-state", "02-implementation.incoming.md");
  const run = (dryRun = false) => installRules({
    sourceRoot: fixture, installRoot: target, host: "codex", dryRun, log: () => {},
  });
  fs.mkdirSync(path.dirname(active), { recursive: true });
  fs.mkdirSync(path.join(fixture, "rules/common"), { recursive: true });
  fs.mkdirSync(path.join(fixture, "scripts"));
  const oldHash = crypto.createHash("sha256").update(old).digest("hex");
  fs.writeFileSync(path.join(fixture, "scripts/legacy-common-rule-hashes.json"),
    JSON.stringify({ files: { [filename]: [oldHash] } }));
  fs.writeFileSync(source, initial);
  fs.writeFileSync(active, personal);
  run(true);
  assert.deepEqual(fs.readdirSync(target), ["rules"], "dry-run leaves no installation state");
  run();
  run();
  assert.equal(fs.readFileSync(active, "utf8"), personal, "customizations must stay in the active Codex rule");

  fs.writeFileSync(source, updated);
  run(true);
  assert.equal(read(base), initial, "preview must not consume the upstream delta");
  assert.equal(fs.readFileSync(active, "utf8"), personal);
  run();
  const merged = personal.replace("unit tests", "unit and integration tests");
  assert.equal(fs.readFileSync(active, "utf8"), merged, "apply independent upstream edits and preserve CRLF");
  run();
  assert.equal(fs.readFileSync(active, "utf8"), merged, "a retry does not duplicate edits");

  fs.writeFileSync(source, updated.replace("Scope: fix bugs.", "Scope: add features."));
  run();
  assert.equal(fs.readFileSync(active, "utf8"), merged, "overlapping edits leave the personal rule intact");
  assert.equal(read(base), updated, "keep the last applied base for a retry");
  assert.equal(read(incoming), read(source), "offer the conflicting distribution outside active rules");
  run();
  assert.equal(fs.readFileSync(active, "utf8"), merged);

  // Apply a later non-conflicting release even if Git was unavailable on the first attempt.
  const later = updated.replace("Run unit and integration tests.", "Run the release checks.");
  fs.writeFileSync(source, later);
  const originalPath = process.env.PATH;
  try {
    process.env.PATH = path.join(tempRoot, "no-git");
    run();
  } finally {
    process.env.PATH = originalPath;
  }
  assert.equal(fs.readFileSync(active, "utf8"), merged, "missing Git preserves the usable rule");
  assert.equal(read(base), updated);
  assert.equal(read(incoming), later);
  run();
  assert.equal(read(active), later.replace("fix bugs.", "fix bugs. Leave unrelated work alone."));
  assert.equal(read(base), later);
  assert.equal(fs.existsSync(incoming), false);

  const stockRoot = path.join(tempRoot, "codex-stock");
  const stock = path.join(stockRoot, "rules", filename);
  fs.mkdirSync(path.dirname(stock), { recursive: true });
  fs.writeFileSync(stock, old.replace(/\n/g, "\r\n"));
  installRules({ sourceRoot: fixture, installRoot: stockRoot, host: "codex", log: () => {} });
  assert.equal(read(stock), read(source), "a known older distribution still upgrades");
}

function checkAntigravityImplementationRuleUpgrades() {
  const fixture = path.join(tempRoot, "ag-rule-source");
  const filename = "02-implementation.md";
  const source = path.join(fixture, "rules", filename);
  const old = [
    "# Implementation",
    "Scope: fix bugs.",
    "",
    "# Checks",
    "Run unit tests.",
    "",
  ].join("\n");
  const hash = crypto.createHash("sha256").update(old).digest("hex");
  fs.mkdirSync(path.join(fixture, "rules/common"), { recursive: true });
  fs.mkdirSync(path.join(fixture, "scripts"));
  fs.writeFileSync(source, old);
  fs.writeFileSync(path.join(fixture, "rules/common/testing.md"), "Run checks.\n");
  fs.writeFileSync(path.join(fixture, "scripts/legacy-common-rule-hashes.json"),
    JSON.stringify({ files: { [filename]: [hash] } }));

  const installRoot = path.join(tempRoot, "ag-rule-install");
  const active = path.join(installRoot, "references/rules", filename);
  const base = path.join(installRoot, ".cew-rule-state/02-implementation.base.md");
  const incoming = path.join(installRoot, ".cew-rule-state/02-implementation.incoming.md");
  const run = () => installRules({ sourceRoot: fixture, installRoot, host: "antigravity", log: () => {} });

  run();
  assert.equal(fs.existsSync(path.join(installRoot, "rules", filename)), false,
    "Antigravity must keep detailed rules out of auto-loaded rules/");
  assert.equal(read(active), old);
  assert.equal(read(path.join(installRoot, "references/rules/common/testing.md")), "Run checks.\n");

  const personal = old.replace("fix bugs.", "fix bugs. Leave unrelated work alone.").replace(/\n/g, "\r\n");
  fs.writeFileSync(active, personal);
  const updated = old.replace("unit tests", "unit and integration tests");
  fs.writeFileSync(source, updated);
  run();
  const merged = personal.replace("unit tests", "unit and integration tests");
  assert.equal(fs.readFileSync(active, "utf8"), merged, "Antigravity merges independent upstream edits");

  fs.writeFileSync(source, updated.replace("Scope: fix bugs.", "Scope: add features."));
  run();
  assert.equal(fs.readFileSync(active, "utf8"), merged, "overlapping edits keep personal rule intact");
  assert.equal(read(base), updated);
  assert.equal(read(incoming), read(source));
}

function checkInstallerCliOptions() {
  const profile = path.join(tempRoot, "invalid-cli-profile");
  for (const [options, message] of [
    [["--unknown-option"], /Unknown option: --unknown-option/],
    [["--claude-only", "--codex-only"], /cannot be used together/],
    [["--codex-only", "--claude-only"], /cannot be used together/],
    [["--claude-only", "--antigravity-only"], /cannot be used together/],
    [["--codex-only", "--antigravity-only"], /cannot be used together/],
    [["--claude-only", "--codex-only", "--help"], /cannot be used together/],
    [["--antigravity-only", "--claude-only", "--help"], /cannot be used together/],
  ]) {
    const result = spawnSync(process.execPath, [
      path.join(sourceRoot, "bin/claude-everything-workflow.js"), "install", ...options,
    ], {
      cwd: sourceRoot, env: { ...process.env, USERPROFILE: profile, HOME: profile },
      encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024,
    });
    assert.ifError(result.error);
    assert.notEqual(result.status, 0, "invalid CLI options must fail before installation");
    assert.match(result.stderr, message);
  }
  for (const host of [".claude", ".codex", ".gemini"]) {
    assert.equal(fs.existsSync(path.join(profile, host)), false);
  }
  for (const help of ["--help", "-h"]) {
    const result = spawnSync(process.execPath, [
      path.join(sourceRoot, "bin/claude-everything-workflow.js"), "install", help,
    ], {
      cwd: sourceRoot, env: { ...process.env, USERPROFILE: profile, HOME: profile },
      encoding: "utf8", timeout: 60000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, "install help must succeed without installing");
    assert.match(result.stdout, /Usage:/);
    for (const host of [".claude", ".codex", ".gemini"]) {
      assert.equal(fs.existsSync(path.join(profile, host)), false);
    }
  }
}

function checkBashHelpOptions() {
  const executable = process.env.CEW_TEST_BASH || (process.platform === "win32" ? null : "bash");
  if (!executable) return;
  const profile = path.join(tempRoot, "bash options profile");
  const invalidOptions = [
    ["--help", "--claude-only", "--codex-only"],
    ["--claude-only", "--help", "--codex-only"],
    ["--claude-only", "--codex-only", "--help"],
    ["--help", "--antigravity-only", "--codex-only"],
    ["--claude-only", "--antigravity-only", "--help"],
    ["--help", "--unknown-option"],
    ["--unknown-option", "--help"],
  ];
  for (const options of [...invalidOptions, ["--help"], ["-h"]]) {
    const result = spawnSync(executable, ["scripts/install.sh", ...options], {
      cwd: sourceRoot, env: { ...process.env, HOME: profile },
      encoding: "utf8", timeout: 60000,
    });
    assert.ifError(result.error);
    if (options.length === 1) {
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /Usage:/);
    } else {
      assert.notEqual(result.status, 0, `Bash must reject invalid options even with help: ${options.join(" ")}`);
      assert.match(result.stderr, /Unknown option|cannot be used together/);
    }
    for (const host of [".claude", ".codex", ".gemini"]) {
      assert.equal(fs.existsSync(path.join(profile, host)), false);
    }
  }
}

function checkInstallerLinkedRoots() {
  for (const [host, flag] of [
    [".claude", "--claude-only"],
    [".codex", "--codex-only"],
    [".gemini", "--antigravity-only"],
  ]) {
    const profile = path.join(tempRoot, "linked-profile" + host);
    const outside = path.join(tempRoot, "linked-outside" + host);
    fs.mkdirSync(profile);
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "AGENTS.md"), "Keep external user content\n");
    fs.symlinkSync(outside, path.join(profile, host), process.platform === "win32" ? "junction" : "dir");
    const result = spawnSync(process.execPath, [
      path.join(sourceRoot, "bin/claude-everything-workflow.js"), "install", flag,
    ], {
      cwd: sourceRoot,
      env: {
        ...process.env, USERPROFILE: profile, HOME: profile,
        ...(process.platform === "win32" ? {
          PSModulePath: path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/Modules"),
        } : {}),
      },
      encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024,
    });
    assert.ifError(result.error);
    assert.notEqual(result.status, 0, "linked install roots must be rejected");
    assert.match(result.stderr, /symlink/i);
    assert.deepEqual(fs.readdirSync(outside), ["AGENTS.md"], "reject links before any external writes");
    assert.equal(read(path.join(outside, "AGENTS.md")), "Keep external user content\n");
  }
}

function checkInstallerMergeFailure() {
  const codexRoot = path.join(tempRoot, "invalid-codex");
  fs.mkdirSync(codexRoot);
  const codexFile = path.join(codexRoot, "hooks.json");
  for (const invalid of ['{"hooks":{"PostToolUse":{}}}', '{"hooks":null}', 'private-invalid-data']) {
    fs.writeFileSync(codexFile, invalid);
    const failed = spawnSync(process.execPath, [
      path.join(sourceRoot, "scripts/install-rules.js"), "codex", codexRoot,
    ], { encoding: "utf8" });
    assert.ifError(failed.error);
    assert.equal(failed.status, 1);
    assert.match(failed.stderr, /Invalid Codex/);
    assert.doesNotMatch(failed.stderr, /private-invalid-data/);
    assert.equal(read(codexFile), invalid);
  }
  if (process.platform !== "win32") return;
  const profile = path.join(tempRoot, "merge failure profile");
  const settingsPath = path.join(profile, ".claude/settings.json");
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  const previous = JSON.stringify({ env: { KEEP: "yes" }, hooks: { SessionStart: null } });
  fs.writeFileSync(settingsPath, previous);
  const result = spawnSync(process.execPath, [
    path.join(sourceRoot, "bin/claude-everything-workflow.js"), "install", "--claude-only",
  ], {
    cwd: sourceRoot,
    env: {
      ...process.env, USERPROFILE: profile, HOME: profile,
      PSModulePath: path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/Modules"),
    },
    encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024,
  });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0, "a failed settings merge must fail the installation");
  assert.match(result.stderr, /Claude settings merge failed/);
  assert.doesNotMatch(result.stdout, /Install complete/);
  assert.equal(fs.readFileSync(settingsPath, "utf8"), previous);
}

function checkRetiredAgentCleanup() {
  const fixture = path.join(tempRoot, "retired-agent");
  const agents = path.join(fixture, "agents");
  const name = "harness-optimizer.md";
  const target = path.join(agents, name);
  const cleanup = path.join(fixture, "cleanup-retired-skills.js");
  const original = "Distributed agent\n";
  const manifest = JSON.parse(read(path.join(sourceRoot, "scripts/retired-skill-files.json")));
  manifest.retired_agent_hashes = { [name]: [crypto.createHash("sha256").update(original).digest("hex")] };
  fs.mkdirSync(agents, { recursive: true });
  fs.copyFileSync(path.join(sourceRoot, "scripts/cleanup-retired-skills.js"), cleanup);
  fs.writeFileSync(path.join(fixture, "retired-skill-files.json"), JSON.stringify(manifest));
  const run = (...args) => {
    const result = spawnSync(process.execPath, [cleanup, fixture, ...args], { encoding: "utf8" });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  };

  fs.writeFileSync(target, original.replace("\n", "\r\n"));
  fs.chmodSync(target, 0o444);
  run("--dry-run");
  assert.equal(read(target), original);
  run();
  assert.equal(fs.existsSync(target), false, "remove an unmodified distribution on upgrade");
  fs.writeFileSync(target, original + "My changes\n");
  run();
  assert.equal(read(target), original + "My changes\n");

  const outside = path.join(fixture, "personal-agents");
  fs.renameSync(agents, outside);
  fs.writeFileSync(path.join(outside, name), original);
  fs.symlinkSync(outside, agents, process.platform === "win32" ? "junction" : "dir");
  run();
  assert.equal(read(path.join(outside, name)), original, "preserve files outside the install root's agents directory");

  // File-level symlink inside a regular agents/ directory must also be preserved.
  if (process.platform === "win32") {
    fs.rmdirSync(agents);
  } else {
    fs.unlinkSync(agents);
  }
  fs.mkdirSync(agents);
  const linkedFileTarget = path.join(outside, "linked.md");
  fs.writeFileSync(linkedFileTarget, original);
  if (process.platform !== "win32") {
    fs.symlinkSync(linkedFileTarget, path.join(agents, name));
    const linkRun = spawnSync(process.execPath, [cleanup, fixture], { encoding: "utf8" });
    assert.ifError(linkRun.error);
    assert.equal(linkRun.status, 0, linkRun.stderr);
    assert.match(linkRun.stdout, /Preserving symlinked retired agent:/);
    assert.equal(read(linkedFileTarget), original);
  }

  // Retired reference cleanup: remove unmodified, preserve customized and symlinked, remove empty subdir.
  const refAgents = path.join(fixture, "references/agents");
  const refName = "security-reviewer.md";
  const refRel = `agents/${refName}`;
  const refTarget = path.join(refAgents, refName);
  fs.mkdirSync(refAgents, { recursive: true });
  const refManifest = JSON.parse(read(path.join(sourceRoot, "scripts/retired-skill-files.json")));
  refManifest.retired_reference_hashes = {
    [refRel]: [crypto.createHash("sha256").update(original).digest("hex")],
  };
  fs.writeFileSync(path.join(fixture, "retired-skill-files.json"), JSON.stringify(refManifest));
  fs.writeFileSync(refTarget, original.replace("\n", "\r\n"));
  run("--dry-run");
  assert.equal(read(refTarget), original);
  run();
  assert.equal(fs.existsSync(refTarget), false, "remove unmodified retired reference on upgrade");
  assert.equal(fs.existsSync(refAgents), false, "remove empty retired reference subdir");
  assert.equal(fs.existsSync(path.join(fixture, "references")), true, "keep references/ root");

  fs.mkdirSync(refAgents, { recursive: true });
  fs.writeFileSync(refTarget, original + "Custom checklist\n");
  run();
  assert.equal(read(refTarget), original + "Custom checklist\n");

  const refOutside = path.join(fixture, "personal-ref-agents");
  fs.mkdirSync(refOutside, { recursive: true });
  fs.writeFileSync(path.join(refOutside, refName), original);
  fs.rmSync(refAgents, { recursive: true, force: true });
  fs.symlinkSync(refOutside, refAgents, process.platform === "win32" ? "junction" : "dir");
  run();
  assert.equal(read(path.join(refOutside, refName)), original, "preserve symlinked retired reference dir");

  // Retire individual files without deleting the active skill or local edits.
  const skill = path.join(fixture, "skills/demo");
  const obsolete = path.join(skill, "references/old.md");
  const script = path.join(skill, "scripts/old.sh");
  const hash = crypto.createHash("sha256").update(original).digest("hex");
  refManifest.retired_skill_file_hashes = {
    "demo/references/old.md": [hash],
    "demo/scripts/old.sh": [hash],
  };
  fs.writeFileSync(path.join(fixture, "retired-skill-files.json"), JSON.stringify(refManifest));
  fs.mkdirSync(path.dirname(obsolete), { recursive: true });
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(path.join(skill, "SKILL.md"), original);
  fs.writeFileSync(obsolete, original.replace("\n", "\r\n"));
  fs.writeFileSync(script, original + "custom\n");
  run("--dry-run");
  assert.equal(read(obsolete), original);
  run();
  assert.equal(fs.existsSync(obsolete), false, "remove an unmodified file within an active skill");
  assert.equal(read(script), original + "custom\n");
  assert.equal(read(path.join(skill, "SKILL.md")), original);
  fs.renameSync(path.dirname(obsolete), path.join(fixture, "personal-notes"));
  fs.writeFileSync(path.join(fixture, "personal-notes/old.md"), original);
  fs.symlinkSync(path.join(fixture, "personal-notes"), path.dirname(obsolete),
    process.platform === "win32" ? "junction" : "dir");
  run();
  assert.equal(read(obsolete), original, "preserve files under a linked skill directory");

  for (const field of ["retired_agent_hashes", "retired_reference_hashes", "retired_skill_file_hashes"]) {
    const badManifest = { ...refManifest, [field]: null };
    fs.writeFileSync(path.join(fixture, "retired-skill-files.json"), JSON.stringify(badManifest));
    const invalidRes = spawnSync(process.execPath, [cleanup, "--validate"], { encoding: "utf8" });
    assert.notEqual(invalidRes.status, 0, `${field}: null must fail manifest validation`);
  }

  const realRetired = JSON.parse(
    fs.readFileSync(path.join(sourceRoot, "scripts/retired-skill-files.json"), "utf8"),
  );
  const upstreamHashes = realRetired.retired_skill_file_hashes["systematic-debugging/references/diagnosing-bugs.upstream.md"];
  assert.ok(Array.isArray(upstreamHashes));
  assert.ok(upstreamHashes.includes("122ff00f6fb967e64531bbab879de2ca4b0a32b39f737628be1c1a11caedcac2"));
  assert.ok(upstreamHashes.includes("d6b500136d2f26fcaab0b0b9288ea2d7834cb1eed01f4d9b42c2c796301d1f4d"));
}

function checkInstallerEntrypoint() {
  const profile = path.join(tempRoot, "installer-profile");
  const windows = process.platform === "win32";
  const executable = windows ? "powershell.exe" : (process.env.CEW_TEST_BASH || "bash");
  const args = windows
    ? ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(sourceRoot, "scripts/install.ps1")]
    : [path.join(sourceRoot, "scripts/install.sh")];
  // The child gets a disposable profile; never update this process's home or the user's installation.
  const env = { ...process.env, USERPROFILE: profile, HOME: profile };
  const invalid = spawnSync(executable, [...args, windows ? "-UnknownOption" : "--unknown-option"], {
    cwd: sourceRoot, env, encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024,
  });
  assert.ifError(invalid.error);
  assert.notEqual(invalid.status, 0, "direct installer must reject unknown options before writing");
  assert.equal(fs.existsSync(path.join(profile, ".claude")), false);
  assert.equal(fs.existsSync(path.join(profile, ".codex")), false);
  assert.equal(fs.existsSync(path.join(profile, ".gemini")), false);
  for (const only of [
    windows ? ["-ClaudeOnly", "-CodexOnly"] : ["--claude-only", "--codex-only"],
    windows ? ["-CodexOnly", "-ClaudeOnly"] : ["--codex-only", "--claude-only"],
    windows ? ["-ClaudeOnly", "-AntigravityOnly"] : ["--claude-only", "--antigravity-only"],
  ]) {
    const conflict = spawnSync(executable, [...args, ...only], {
      cwd: sourceRoot, env, encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024,
    });
    assert.ifError(conflict.error);
    assert.notEqual(conflict.status, 0, "direct installer must reject conflicting host options");
    assert.match(conflict.stderr, /cannot be used together/);
    for (const host of [".claude", ".codex", ".gemini"]) {
      assert.equal(fs.existsSync(path.join(profile, host)), false);
    }
  }
  const run = (extra = []) => {
    const result = spawnSync(executable, [...args, ...extra], {
      cwd: sourceRoot, env, encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result;
  };
  run([windows ? "-DryRun" : "--dry-run"]);
  assert.equal(fs.existsSync(path.join(profile, ".claude")), false);
  assert.equal(fs.existsSync(path.join(profile, ".codex")), false);
  assert.equal(fs.existsSync(path.join(profile, ".gemini")), false);
  // Seed an older installation to exercise retirement and policy replacement through the real CLI.
  const retiredCommands = JSON.parse(
    read(path.join(sourceRoot, "scripts/retired-commands.json")),
  ).retired_commands;
  for (const host of [".claude", ".codex"]) {
    const skills = path.join(profile, host, "skills");
    for (const retired of ["research", "wayfinder", "find-skills", "project-context", "iterative-retrieval", "using-git-worktrees", "verification-before-completion"]) {
      fs.mkdirSync(path.join(skills, retired), { recursive: true });
      const known = {
        research: ["SKILL.md"],
        "iterative-retrieval": ["SKILL.md"],
        "using-git-worktrees": ["SKILL.md"],
        "verification-before-completion": ["SKILL.md"],
        wayfinder: ["SKILL.md", "agents/openai.yaml"],
        "find-skills": ["SKILL.md", "agents/openai.yaml", "references/skills-cli.md"],
        "project-context": ["SKILL.md", "agents/openai.yaml", "references/project-context-template.md"],
      };
      for (const file of known[retired]) {
        const target = path.join(skills, retired, file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, "Old distributed content\n");
      }
      fs.writeFileSync(path.join(skills, retired, "personal-notes.md"), "Keep my notes\n");
    }
    fs.mkdirSync(path.join(skills, "handoff/agents"), { recursive: true });
    fs.writeFileSync(path.join(skills, "handoff/agents/openai.yaml"),
      "policy:\n  allow_implicit_invocation: false\n");
    const commandsDir = path.join(profile, host, "commands");
    fs.mkdirSync(commandsDir, { recursive: true });
    for (const cmd of retiredCommands) {
      fs.writeFileSync(path.join(commandsDir, cmd), `Old ${cmd}\n`);
    }
  }
  fs.writeFileSync(path.join(profile, ".claude/commands/custom-team.md"), "Keep my custom command\n");
  const settingsPath = path.join(profile, ".claude/settings.json");
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  const userHookGroup = {
    matcher: "Edit|Write|MultiEdit",
    hooks: [
      { type: "command", command: 'node "$HOME/.claude/my-hooks/observe.js"', timeout: 7 },
      { type: "command", command: 'node "$HOME/.claude/hooks/runtime/run-with-flags.js" post:edit:console-log "$HOME/.claude/hooks/my-team-check.js" standard,strict' },
      { type: "prompt", prompt: "Keep this user hook" },
    ],
  };
  const unrelatedHook = {
    matcher: "Bash",
    hooks: [{ type: "command", command: 'node "./hooks/session-start.js"' }],
  };
  const retiredSession = {
    type: "command",
    command: 'node "$HOME/.claude/hooks/runtime/run-with-flags.js" session:start "$HOME/.claude/hooks/session-start.js" minimal,standard,strict',
  };
  const retiredConsole = {
    type: "command",
    command: 'node scripts/hooks/run-with-flags.js post:write:console-log hooks/check-console-log.js standard,strict',
  };
  const claudeRootPrefix = windows ? path.join(profile, ".claude") : "$HOME/.claude";
  const oldEditHooks = [
    {
      type: "command",
      command: `node "${claudeRootPrefix}/hooks/runtime/run-with-flags.js" post:edit:console-log "${claudeRootPrefix}/hooks/check-console-log.js" standard,strict`,
      timeout: 5,
    },
    {
      type: "command",
      command: `node "${claudeRootPrefix}/hooks/runtime/run-with-flags.js" post:edit:code-size "${claudeRootPrefix}/hooks/check-code-size.js" standard,strict`,
      timeout: 5,
    },
  ];
  const legacyEditMatcherGroup = {
    matcher: "Edit",
    hooks: [
      {
        type: "command",
        command: `node "${claudeRootPrefix}/hooks/runtime/run-with-flags.js" post:edit:console-log "${claudeRootPrefix}/hooks/check-console-log.js" standard,strict`,
        timeout: 5,
      },
    ],
  };
  fs.writeFileSync(settingsPath, JSON.stringify({
    hooks: {
      PostToolUse: [
        { ...userHookGroup, hooks: [...userHookGroup.hooks, retiredConsole, ...oldEditHooks] },
        legacyEditMatcherGroup,
      ],
      SessionStart: [{ ...unrelatedHook, hooks: [...unrelatedHook.hooks, retiredSession] }],
    },
  }));
  fs.writeFileSync(path.join(profile, ".claude/AGENTS.md"), "My original instructions\n");
  const codexPath = path.join(profile, ".codex/hooks.json");
  const personal = { matcher: "^apply_patch$", hooks: [{ type: "command", command: "node team.js" }] };
  const original = JSON.stringify({ description: "Personal", hooks: { PostToolUse: [personal] } });
  fs.writeFileSync(codexPath, original);
  run([windows ? "-DryRun" : "--dry-run"]);
  assert.equal(read(codexPath), original);
  for (const host of [".claude", ".codex"]) {
    for (const cmd of retiredCommands) {
      assert.equal(fs.existsSync(path.join(profile, host, "commands", cmd)), true,
        `dry-run must not delete ${host}/commands/${cmd}`);
    }
  }
  run();
  // Give the first snapshot a distinct, earlier timestamp even on fast machines.
  const backups = path.join(profile, ".claude", BACKUP_ROOT_NAME);
  const [firstSnapshot] = fs.readdirSync(backups);
  const earlier = "20000101000000";
  fs.renameSync(path.join(backups, firstSnapshot), path.join(backups, earlier));
  const installedSettings = JSON.parse(read(settingsPath).replace(/^\uFEFF/, ""));
  assert.deepEqual(installedSettings.hooks.PostToolUse[0], userHookGroup);
  assert.deepEqual(installedSettings.hooks.SessionStart, [unrelatedHook]);
  assert.equal(installedSettings.hooks.PostToolUse.some((g) => g.matcher === "Edit"), false,
    "legacy matcher=Edit official console-log hook must be cleaned on upgrade");
  const allPostEditCommands = installedSettings.hooks.PostToolUse.flatMap(({ hooks }) => hooks)
    .map(({ command }) => command || "");
  assert.equal(allPostEditCommands.filter((c) => /hooks[\\/]check-edited-file\.js/.test(c)).length, 1);
  assert.equal(allPostEditCommands.filter((c) => /hooks[\\/]check-console-log\.js/.test(c)).length, 0);
  assert.equal(allPostEditCommands.filter((c) => /hooks[\\/]check-code-size\.js/.test(c)).length, 0);
  const codexRule = path.join(profile, ".codex/rules/02-implementation.md");
  const customizedRule = read(codexRule) + "\nKeep unrelated work separate.\n";
  fs.writeFileSync(codexRule, customizedRule);
  assert.equal(fs.existsSync(path.join(profile, ".gemini")), false,
    "default install must not create ~/.gemini when it does not already exist");

  // Default install must skip symlinked ~/.gemini without failing Claude/Codex updates.
  const linkedGeminiOutside = path.join(tempRoot, "installer-linked-gemini");
  fs.mkdirSync(linkedGeminiOutside);
  fs.writeFileSync(path.join(linkedGeminiOutside, "sentinel.txt"), "keep\n");
  fs.symlinkSync(
    linkedGeminiOutside,
    path.join(profile, ".gemini"),
    windows ? "junction" : "dir",
  );
  const skippedLinked = run();
  assert.match(skippedLinked.stdout, /Skipping Antigravity plugin sync/);
  assert.deepEqual(fs.readdirSync(linkedGeminiOutside), ["sentinel.txt"]);
  assert.equal(read(codexRule), customizedRule, "the host installer must preserve the active Codex rule");

  // Once a regular ~/.gemini directory exists, default install syncs Antigravity automatically.
  if (windows) {
    fs.rmdirSync(path.join(profile, ".gemini"));
  } else {
    fs.unlinkSync(path.join(profile, ".gemini"));
  }
  fs.mkdirSync(path.join(profile, ".gemini"));
  run();
  assert.equal(read(codexRule), customizedRule, "the host installer must preserve the active Codex rule");
  assert.equal(read(path.join(backups, earlier, "AGENTS.md")), "My original instructions\n");
  assert.deepEqual(JSON.parse(read(settingsPath).replace(/^\uFEFF/, "")), installedSettings,
    "reinstallation must preserve user hooks and add each managed hook only once");
  const codexConfig = JSON.parse(read(codexPath));
  assert.equal(codexConfig.description, "Personal");
  assert.equal(codexConfig.hooks.PostToolUse.length, 2);
  assert.deepEqual(codexConfig.hooks.PostToolUse[0], personal);
  const [codexHook] = codexConfig.hooks.PostToolUse[1].hooks;
  assert.equal(codexConfig.hooks.PostToolUse[1].matcher, "^apply_patch$");
  const codexRun = spawnSync(windows ? codexHook.commandWindows : codexHook.command, {
    shell: true, cwd: profile, env: { ...env, ECC_DISABLED_HOOKS: "", ECC_HOOK_PROFILE: "standard" },
    encoding: "utf8", timeout: 5000, input: JSON.stringify({
      tool_name: "apply_patch", tool_input: {
        command: "*** Begin Patch\n*** Add File: x.ts\n+try { save() } catch {}\n*** End Patch",
      },
    }),
  });
  assert.equal(codexRun.status, 0, codexRun.stderr);
  assert.match(JSON.parse(codexRun.stdout).hookSpecificOutput.additionalContext, /疑似吞错/);
  assert.equal(read(path.join(profile, ".claude/references/rules/common/testing.md")),
    read(path.join(sourceRoot, "rules/common/testing.md")));
  assert.equal(fs.existsSync(path.join(profile, ".claude/rules/common/testing.md")), false);
  assert.equal(read(path.join(profile, ".codex/rules/common/testing.md")),
    read(path.join(sourceRoot, "rules/common/testing.md")));
  const claudeBootstrap = read(path.join(profile, ".claude/CLAUDE.md"));
  assert.match(claudeBootstrap, /^@AGENTS\.md$/m);
  assert.ok(claudeBootstrap.includes("~/.claude/references/rules/"),
    "Claude's installed entry must locate on-demand rules outside the startup directory");
  for (const host of [".claude", ".codex"]) {
    assert.equal(read(path.join(profile, host, "references/git-worktrees.md")),
      read(path.join(sourceRoot, "references/git-worktrees.md")));
    for (const retired of ["research", "wayfinder", "find-skills", "project-context", "iterative-retrieval", "using-git-worktrees", "verification-before-completion"]) {
      assert.equal(fs.existsSync(path.join(profile, host, "skills", retired, "SKILL.md")), false);
      const remaining = fs.readdirSync(path.join(profile, host, "skills", retired));
      assert.deepEqual(remaining, ["personal-notes.md"]);
      assert.equal(read(path.join(profile, host, "skills", retired, "personal-notes.md")), "Keep my notes\n");
    }
    assert.equal(fs.existsSync(path.join(profile, host, "skills/wayfinder/agents")), false);
    assert.equal(fs.existsSync(path.join(profile, host, "scripts/install-rules.js")), false);
    assert.equal(fs.existsSync(path.join(profile, host, "scripts/install-antigravity.js")), false);
    assert.equal(fs.existsSync(path.join(profile, host, "scripts/retired-commands.json")), false);
    assert.equal(fs.existsSync(path.join(profile, host, "scripts/eval-scenarios.js")), false,
      "安装不应保留仅供包内评测的场景脚本");
    for (const file of fs.readdirSync(path.join(sourceRoot, "scripts/verify"))) {
      if (!file.endsWith(".test.js")) continue;
      assert.equal(fs.existsSync(path.join(profile, host, "scripts/verify", file)), false,
        `${host} install must omit package-only scripts/verify/${file}`);
    }
    assert.match(read(path.join(profile, host, "skills/handoff/agents/openai.yaml")),
      /allow_implicit_invocation: true/);
    for (const cmd of retiredCommands) {
      assert.equal(fs.existsSync(path.join(profile, host, "commands", cmd)), false,
        `${host}/commands/${cmd} must be removed on upgrade`);
    }
    assert.equal(read(path.join(profile, host, "skills/pr/SKILL.md")),
      read(path.join(sourceRoot, "skills/pr/SKILL.md")));
  }
  assert.equal(read(path.join(profile, ".claude/commands/custom-team.md")), "Keep my custom command\n");
  assert.equal(fs.existsSync(path.join(profile, ".codex/commands")), false,
    "empty .codex/commands must be removed after retiring commands");

  const agRoot = path.join(profile, ".gemini/config/plugins/claude-everything-workflow");
  const pkg = JSON.parse(read(path.join(sourceRoot, "package.json")));
  const manifest = JSON.parse(read(path.join(agRoot, "plugin.json")));
  assert.equal(manifest.name, pkg.name);
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.logo, "assets/logo.png");
  assert.equal(
    fs.readFileSync(path.join(agRoot, "assets/logo.png")).equals(
      fs.readFileSync(path.join(sourceRoot, ".codex-plugin/icon.png")),
    ),
    true,
    "Antigravity logo must match .codex-plugin/icon.png byte-for-byte",
  );
  assert.deepEqual(fs.readdirSync(path.join(agRoot, "rules")), ["AGENTS.md"]);
  const agAgents = read(path.join(agRoot, "rules/AGENTS.md"));
  assert.match(agAgents, /plugins\/claude-everything-workflow\/references\/rules\//);
  assert.doesNotMatch(agAgents, /~\/\.codex\/rules\//);
  assert.doesNotMatch(agAgents, /~\/\.claude\/rules\//);
  const agTesting = read(path.join(agRoot, "references/rules/common/testing.md"));
  assert.match(agTesting, /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/skills\/test-driven-development\/SKILL\.md/);
  assert.doesNotMatch(agTesting, /(?<![A-Za-z0-9_./-])skills\/test-driven-development\/SKILL\.md/);
  assert.equal(fs.existsSync(path.join(agRoot, "skills/README.md")), false);
  const agSkills = fs.readdirSync(path.join(agRoot, "skills"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory());
  assert.equal(agSkills.length, 14);
  for (const relocated of ["implement", "to-spec", "learn", "verify"]) {
    assert.equal(
      fs.existsSync(path.join(agRoot, "skills", relocated)),
      false,
      `Antigravity must not expose redundant top-level skills/${relocated}`,
    );
  }
  for (const relRef of [
    "references/skills/implement/SKILL.md",
    "references/skills/implement/references/ticket-delivery.md",
    "references/skills/implement/references/parallel-delivery.md",
    "skills/codebase-design/SKILL.md",
    "skills/continuous-learning-v2/SKILL.md",
    "skills/continuous-learning-v2/references/learn-operations.md",
    "skills/continuous-learning-v2/hooks/observe-v2.js",
  ]) {
    assert.equal(fs.existsSync(path.join(agRoot, relRef)), true, `missing expected file: ${relRef}`);
  }
  assert.equal(fs.existsSync(path.join(agRoot, "references/skills/continuous-learning-v2")), false);
  // Antigravity relocates implement and rewrites active CEW skill paths to the plugin root.
  const agImplement = read(path.join(agRoot, "references/skills/implement/SKILL.md"));
  assert.match(
    agImplement,
    /`~\/\.gemini\/config\/plugins\/claude-everything-workflow\/skills\/codebase-design\/SKILL\.md`/,
  );
  assert.match(
    agImplement,
    /`~\/\.gemini\/config\/plugins\/claude-everything-workflow\/references\/rules\/common\/testing\.md`/,
  );
  assert.doesNotMatch(agImplement, /(?<![A-Za-z0-9_./-])skills\/codebase-design\/SKILL\.md/);
  // Exposed continuous-learning-v2 observe-v2.js resolves scripts/learning/project-utils cleanly in default and enabled modes.
  {
    const relocatedObserve = path.join(agRoot, "skills/continuous-learning-v2/hooks/observe-v2.js");
    const disabledHome = path.join(tempRoot, "ag-observe-disabled");
    fs.mkdirSync(disabledHome, { recursive: true });
    const disabledRes = spawnSync(process.execPath, [relocatedObserve, "post"], {
      cwd: agRoot,
      env: { ...process.env, HOME: disabledHome, USERPROFILE: disabledHome },
      input: "{}",
      encoding: "utf8",
      timeout: 10000,
    });
    assert.ifError(disabledRes.error);
    assert.equal(disabledRes.status, 0, disabledRes.stderr);
    assert.equal(disabledRes.stderr, "");

    const enabledHome = path.join(tempRoot, "ag-observe-enabled");
    const cfgDir = path.join(enabledHome, ".claude/skills/continuous-learning-v2");
    const obsPath = path.join(enabledHome, ".claude/homunculus/observations.jsonl");
    fs.mkdirSync(cfgDir, { recursive: true });
    const baseCfg = JSON.parse(read(path.join(sourceRoot, "skills/continuous-learning-v2/config.json")));
    baseCfg.observation = {
      ...baseCfg.observation,
      enabled: true,
      store_path: "~/.claude/homunculus/observations.jsonl",
    };
    fs.writeFileSync(path.join(cfgDir, "config.json"), JSON.stringify(baseCfg, null, 2));

    const enabledRes = spawnSync(process.execPath, [relocatedObserve, "post"], {
      cwd: agRoot,
      env: { ...process.env, HOME: enabledHome, USERPROFILE: enabledHome },
      input: JSON.stringify({ tool: "Edit", cwd: sourceRoot, tool_input: { file_path: "README.md" } }),
      encoding: "utf8",
      timeout: 10000,
    });
    assert.ifError(enabledRes.error);
    assert.equal(enabledRes.status, 0, enabledRes.stderr);
    assert.equal(enabledRes.stderr, "");
    const firstRecord = JSON.parse(read(obsPath).trim().split(/\r?\n/)[0]);
    assert.equal(firstRecord.tool, "Edit");
    assert.equal(firstRecord.event, "tool_complete");
  }
  for (const dir of agSkills) {
    const skillMd = read(path.join(agRoot, "skills", dir.name, "SKILL.md"));
    assert.match(skillMd, new RegExp(`^---\\nname: ${dir.name}\\ndescription: .+`, "m"));
  }
  assert.doesNotMatch(read(path.join(agRoot, "skills/pr/SKILL.md")), /\$ARGUMENTS/);
  const agUsingSuperpowers = read(path.join(agRoot, "skills/using-superpowers/SKILL.md"));
  assert.match(
    agUsingSuperpowers,
    /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/skills\/systematic-debugging\/SKILL\.md/,
  );
  assert.doesNotMatch(agUsingSuperpowers, /(?<![A-Za-z0-9_./-])skills\/(?:systematic-debugging|spec-gate|grilling|to-tickets)\/SKILL\.md/);
  assert.doesNotMatch(agUsingSuperpowers, /(?<![A-Za-z0-9_./-])rules\/common\/testing\.md/);
  const agPr = read(path.join(agRoot, "skills/pr/SKILL.md"));
  assert.match(
    agPr,
    /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/skills\/code-review\/SKILL\.md/,
  );
  assert.match(
    agPr,
    /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/references\/rules\/common\/testing\.md/,
  );
  assert.doesNotMatch(agPr, /(?<![A-Za-z0-9_./-])skills\/code-review\/SKILL\.md/);
  const agCodeReview = read(path.join(agRoot, "skills/code-review/SKILL.md"));
  assert.match(
    agCodeReview,
    /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/skills\/systematic-debugging\/SKILL\.md/,
  );
  assert.doesNotMatch(agCodeReview, /(?<![A-Za-z0-9_./-])skills\/systematic-debugging\/SKILL\.md/);
  assert.equal(read(path.join(agRoot, "skills/continuous-learning-v2/SKILL.md")).includes("references/learn-operations.md"), true);
  assert.equal(fs.existsSync(path.join(agRoot, "skills/verify")), false);
  assert.match(
    read(path.join(agRoot, "skills/using-superpowers/SKILL.md")),
    /read-reference ~\/\.gemini\/config\/plugins\/claude-everything-workflow\/references\/skills\/implement\/SKILL\.md/,
  );
  assert.match(
    read(path.join(agRoot, "skills/using-superpowers/SKILL.md")),
    /plugins\/claude-everything-workflow\/references\/skills\/implement\/references\/parallel-delivery\.md/,
  );
  assert.equal(fs.existsSync(path.join(agRoot, "agents")), false,
    "Antigravity plugin must not install retired agents directory");
  assert.equal(fs.existsSync(path.join(agRoot, "references/agents")), false,
    "Antigravity plugin must not install retired references/agents directory");
  for (const host of [".claude", ".codex"]) {
    assert.equal(fs.existsSync(path.join(profile, host, "agents")), false,
      `${host} installer must not install retired agents directory`);
    assert.equal(fs.existsSync(path.join(profile, host, "references/agents")), false,
      `${host} installer must not install retired references/agents directory`);
  }
  assert.equal(fs.existsSync(path.join(agRoot, "scripts/learning/projects.js")), true);
  assert.equal(fs.existsSync(path.join(agRoot, "harness/manifest.json")), true);
  assert.equal(fs.existsSync(path.join(agRoot, "scripts/install-antigravity.js")), false);

  // Antigravity hooks.json and rewritten plugin references.
  const agHooks = JSON.parse(read(path.join(agRoot, "hooks.json")));
  const [edit] = agHooks["cew-exception-handling"].PostToolUse;
  for (const name of ["write_file", "edit_file", "write_to_file", "replace_file_content", "multi_replace_file_content"]) {
    assert.match(name, new RegExp(edit.matcher));
  }
  const agRun = spawnSync(edit.hooks[0].command, {
    shell: true, cwd: agRoot, encoding: "utf8", timeout: 5000,
    env: { ...env, ECC_DISABLED_HOOKS: "", ECC_HOOK_PROFILE: "standard" },
    input: JSON.stringify({ result: "Saved", toolCall: {
      name: "write_file", args: { Path: "test.mjs", Content: "save().catch(() => {});" },
    } }),
  });
  assert.equal(agRun.status, 0, agRun.stderr);
  assert.match(JSON.parse(agRun.stdout).overwriteResult, /^Saved\n.*疑似吞错/);
  assert.equal(
    agHooks["cew-commit-quality"]?.PreToolUse?.[0]?.matcher,
    "run_command",
  );
  assert.equal(
    agHooks["cew-commit-quality"]?.PreToolUse?.[0]?.hooks?.[0]?.command,
    "node ./hooks/runtime/antigravity-pre-tool.js",
  );
  assert.equal(fs.existsSync(path.join(agRoot, "hooks/commit-quality.js")), true);
  assert.equal(fs.existsSync(path.join(agRoot, "hooks/runtime/hook-flags.js")), true);
  assert.equal(fs.existsSync(path.join(agRoot, "hooks/runtime/antigravity-pre-tool.js")), true);
  const agGitRule = read(path.join(agRoot, "references/rules/05-git-workflow.md"));
  assert.doesNotMatch(agGitRule, /commands\//);
  assert.match(
    agGitRule,
    /`~\/\.gemini\/config\/plugins\/claude-everything-workflow\/skills\/pr\/SKILL\.md`/,
  );
  assert.match(
    agGitRule,
    /`~\/\.gemini\/config\/plugins\/claude-everything-workflow\/references\/git-worktrees\.md`/,
  );
  assert.doesNotMatch(agGitRule, /(?<![A-Za-z0-9_./-])skills\/pr\/SKILL\.md/);
  const agLearnOps = read(
    path.join(agRoot, "skills/continuous-learning-v2/references/learn-operations.md"),
  );
  assert.doesNotMatch(agLearnOps, /`skills\/learn\//);
  assert.match(
    agLearnOps,
    /`~\/\.gemini\/config\/plugins\/claude-everything-workflow\/references\/skills\/learn\/`/,
  );
  assert.match(
    agLearnOps,
    /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/references\/skills\/learn\/<category>\//,
  );
  assert.match(
    agLearnOps,
    /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/references\/skills\/learn\/<category>\/<pattern-name>\.md/,
  );
  assert.doesNotMatch(read(path.join(agRoot, "skills/continuous-learning-v2/SKILL.md")), /commands\//);

  // Re-running Antigravity install with unchanged files must not create a spurious backup.
  const agBackups = path.join(agRoot, BACKUP_ROOT_NAME);
  const beforeSnapshots = fs.existsSync(agBackups) ? fs.readdirSync(agBackups) : [];
  installAntigravity({ sourceRoot, homeDir: profile, backupId: "noop-reinstall", log: () => {} });
  assert.equal(fs.existsSync(path.join(agBackups, "noop-reinstall")), false);
  assert.deepEqual(fs.existsSync(agBackups) ? fs.readdirSync(agBackups) : [], beforeSnapshots);

  // Exercise bundled Antigravity PreToolUse adapter against a disposable git repo.
  const hookRepo = path.join(tempRoot, "ag-hook-repo");
  fs.mkdirSync(hookRepo, { recursive: true });
  const runGit = (...gitArgs) => {
    const res = spawnSync("git", gitArgs, { cwd: hookRepo, encoding: "utf8" });
    assert.equal(res.status, 0, res.stderr);
  };
  runGit("init", "-q");
  runGit("config", "user.name", "Test");
  runGit("config", "user.email", "test@example.com");
  const invokeHook = (commandLine, extraEnv = {}, opts = {}) => {
    const toolCwd = "toolCwd" in opts ? opts.toolCwd : hookRepo;
    const legacyCwd = "legacyCwd" in opts ? opts.legacyCwd : agRoot;
    const args = { CommandLine: commandLine };
    if (toolCwd !== undefined) args.Cwd = toolCwd;
    const payload = { toolCall: { name: "run_command", args } };
    if (legacyCwd !== undefined) payload.cwd = legacyCwd;
    if (opts.workspacePaths !== undefined) payload.workspacePaths = opts.workspacePaths;
    const res = spawnSync(process.execPath, ["./hooks/runtime/antigravity-pre-tool.js"], {
      cwd: agRoot,
      env: { ...process.env, ...extraEnv },
      input: JSON.stringify(payload),
      encoding: "utf8",
      timeout: 10000,
    });
    assert.ifError(res.error);
    assert.equal(res.status, 0, res.stderr);
    return JSON.parse(res.stdout);
  };

  fs.writeFileSync(path.join(hookRepo, "clean.js"), "export const ok = true;\n");
  runGit("add", "clean.js");
  assert.deepEqual(invokeHook('git commit -m "feat: clean"'), { decision: "allow" });
  assert.deepEqual(invokeHook("git status"), { decision: "allow" });
  assert.deepEqual(
    invokeHook("git status", {}, { toolCwd: path.join(tempRoot, "missing-cwd") }),
    { decision: "allow" },
  );

  const secretVal = "skTest0123456789abcdef012345";
  fs.writeFileSync(path.join(hookRepo, "secret.js"), `const apiKey = "${secretVal}";\n`);
  runGit("add", "secret.js");
  const denied = invokeHook('git commit -m "feat: secret"');
  assert.equal(denied.decision, "deny");
  assert.match(denied.reason, /检测到疑似密钥/);
  assert.equal(denied.reason.includes(secretVal), false);
  assert.equal(
    invokeHook('git commit -m "feat: legacy"', {}, { toolCwd: null, legacyCwd: hookRepo }).decision,
    "deny",
  );
  assert.equal(
    invokeHook('git commit -m "feat: workspace"', {}, {
      toolCwd: undefined,
      legacyCwd: undefined,
      workspacePaths: [hookRepo],
    }).decision,
    "deny",
  );
  assert.equal(
    invokeHook('git commit -m "feat: empty-cwd"', {}, {
      toolCwd: "",
      legacyCwd: undefined,
      workspacePaths: [hookRepo],
    }).decision,
    "deny",
  );
  assert.equal(
    invokeHook('git commit -m "feat: rel-cwd"', {}, {
      toolCwd: path.basename(hookRepo),
      legacyCwd: undefined,
      workspacePaths: [tempRoot],
    }).decision,
    "deny",
  );
  assert.equal(
    invokeHook('git commit -m "feat: invalid"', {}, { toolCwd: path.join(tempRoot, "missing-cwd") }).decision,
    "deny",
  );
  assert.deepEqual(invokeHook('git commit -m "feat: secret"', { ECC_HOOK_PROFILE: "minimal" }), {
    decision: "allow",
  });
  assert.deepEqual(
    invokeHook('git commit -m "feat: secret"', { ECC_DISABLED_HOOKS: "pre:bash:commit-quality" }),
    { decision: "allow" },
  );

  // Clean install must not create commands/ and must install skills/pr/SKILL.md.
  {
    const cleanProfile = path.join(tempRoot, "installer-clean-commands-profile");
    const cleanEnv = { ...process.env, USERPROFILE: cleanProfile, HOME: cleanProfile };
    const cleanRes = spawnSync(executable, args, {
      cwd: sourceRoot, env: cleanEnv, encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024,
    });
    assert.ifError(cleanRes.error);
    assert.equal(cleanRes.status, 0, cleanRes.stdout + cleanRes.stderr);
    for (const host of [".claude", ".codex"]) {
      assert.equal(fs.existsSync(path.join(cleanProfile, host, "commands")), false);
      assert.equal(fs.existsSync(path.join(cleanProfile, host, "skills/pr/SKILL.md")), true);
    }
  }

  // Symlinked/junctioned commands directories and file symlinks must never be traversed or deleted.
  {
    const symProfile = path.join(tempRoot, "installer-symlink-commands-profile");
    const outsideNonEmpty = path.join(tempRoot, "outside-nonempty-commands");
    const outsideEmpty = path.join(tempRoot, "outside-empty-commands");
    fs.mkdirSync(outsideNonEmpty, { recursive: true });
    fs.mkdirSync(outsideEmpty, { recursive: true });
    fs.writeFileSync(path.join(outsideNonEmpty, "pr.md"), "External pr\n");
    fs.writeFileSync(path.join(outsideNonEmpty, "keep.md"), "External keep\n");
    fs.mkdirSync(path.join(symProfile, ".claude"), { recursive: true });
    fs.mkdirSync(path.join(symProfile, ".codex"), { recursive: true });
    fs.symlinkSync(
      outsideNonEmpty,
      path.join(symProfile, ".claude/commands"),
      windows ? "junction" : "dir",
    );
    fs.symlinkSync(
      outsideEmpty,
      path.join(symProfile, ".codex/commands"),
      windows ? "junction" : "dir",
    );

    const symEnv = { ...process.env, USERPROFILE: symProfile, HOME: symProfile };
    const runSym = (extra = []) => {
      const res = spawnSync(executable, [...args, ...extra], {
        cwd: sourceRoot, env: symEnv, encoding: "utf8", timeout: 60000, maxBuffer: 8 * 1024 * 1024,
      });
      assert.ifError(res.error);
      assert.equal(res.status, 0, res.stdout + res.stderr);
      return res;
    };

    runSym([windows ? "-DryRun" : "--dry-run"]);
    runSym();
    assert.equal(read(path.join(outsideNonEmpty, "pr.md")), "External pr\n");
    assert.equal(read(path.join(outsideNonEmpty, "keep.md")), "External keep\n");
    assert.equal(fs.lstatSync(path.join(symProfile, ".claude/commands")).isSymbolicLink(), true);
    assert.equal(fs.lstatSync(path.join(symProfile, ".codex/commands")).isSymbolicLink(), true);
    assert.equal(fs.existsSync(outsideEmpty), true);

    if (!windows) {
      fs.unlinkSync(path.join(symProfile, ".codex/commands"));
      fs.mkdirSync(path.join(symProfile, ".codex/commands"), { recursive: true });
      const outsideVerifyFile = path.join(tempRoot, "outside-verify-file.md");
      fs.writeFileSync(outsideVerifyFile, "External verify\n");
      fs.symlinkSync(outsideVerifyFile, path.join(symProfile, ".codex/commands/verify.md"));
      fs.writeFileSync(path.join(symProfile, ".codex/commands/pr.md"), "Old regular pr\n");
      runSym();
      assert.equal(fs.existsSync(path.join(symProfile, ".codex/commands/pr.md")), false);
      assert.equal(fs.lstatSync(path.join(symProfile, ".codex/commands/verify.md")).isSymbolicLink(), true);
      assert.equal(read(outsideVerifyFile), "External verify\n");
    }
  }
}

function checkAntigravityOnlyInstaller() {
  const profile = path.join(tempRoot, "antigravity-only-profile");
  const agRoot = path.join(profile, ".gemini/config/plugins/claude-everything-workflow");
  const legacyAgents = path.join(profile, ".gemini/AGENTS.md");
  fs.mkdirSync(path.join(agRoot, "skills/research"), { recursive: true });
  fs.writeFileSync(path.join(agRoot, "skills/research/SKILL.md"), "Old distributed content\n");
  fs.writeFileSync(path.join(agRoot, "skills/research/personal-notes.md"), "Keep my notes\n");
  for (const retired of ["visual-companion", "prototype", "domain-modeling", "improve-codebase-architecture"]) {
    fs.mkdirSync(path.join(agRoot, "skills", retired), { recursive: true });
    fs.writeFileSync(path.join(agRoot, "skills", retired, "SKILL.md"), `Old ${retired}\n`);
  }
  fs.writeFileSync(path.join(agRoot, "skills/prototype/user-note.md"), "Keep prototype note\n");
  fs.writeFileSync(legacyAgents, "Keep legacy user file\n");

  const runCli = (extra = []) => {
    const result = spawnSync(process.execPath, [
      path.join(sourceRoot, "bin/claude-everything-workflow.js"), "install", "--antigravity-only", ...extra,
    ], {
      cwd: sourceRoot,
      env: { ...process.env, USERPROFILE: profile, HOME: profile },
      encoding: "utf8",
      timeout: 60000,
      maxBuffer: 8 * 1024 * 1024,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    return result;
  };

  runCli(["--dry-run"]);
  assert.equal(fs.existsSync(path.join(agRoot, "plugin.json")), false);

  const first = runCli();
  assert.equal(fs.existsSync(path.join(profile, ".claude")), false);
  assert.equal(fs.existsSync(path.join(profile, ".codex")), false);
  assert.equal(read(legacyAgents), "Keep legacy user file\n", "legacy ~/.gemini/AGENTS.md must not be removed");
  assert.match(first.stdout, /\.gemini[\\/]AGENTS\.md/);
  assert.equal(fs.existsSync(path.join(agRoot, "skills/research/SKILL.md")), false);
  assert.equal(read(path.join(agRoot, "skills/research/personal-notes.md")), "Keep my notes\n");
  for (const retired of ["visual-companion", "domain-modeling", "improve-codebase-architecture"]) {
    assert.equal(fs.existsSync(path.join(agRoot, "skills", retired)), false, `retired ${retired} must be cleaned`);
  }
  assert.equal(fs.existsSync(path.join(agRoot, "skills/prototype/SKILL.md")), false);
  assert.equal(read(path.join(agRoot, "skills/prototype/user-note.md")), "Keep prototype note\n");

  const agImpl = path.join(agRoot, "references/rules/02-implementation.md");
  const customized = read(agImpl) + "\nKeep Antigravity personal rule.\n";
  fs.writeFileSync(agImpl, customized);
  fs.writeFileSync(path.join(agRoot, "plugin.json"), '{"name":"old"}\n');
  runCli();
  assert.equal(read(agImpl), customized, "reinstall must preserve Antigravity personal 02-implementation.md");
  const backupsDir = path.join(agRoot, BACKUP_ROOT_NAME);
  const snapshots = fs.readdirSync(backupsDir);
  assert.equal(snapshots.length, 1);
  assert.equal(read(path.join(backupsDir, snapshots[0], "plugin.json")), '{"name":"old"}\n');
}

function checkAntigravityEdgeCases() {
  // 1. Pre-write rule target validation must refuse symlinked references/rules before writing any file.
  const precheckHome = path.join(tempRoot, "ag-precheck-home");
  const outsideRules = path.join(tempRoot, "ag-outside-rules");
  const precheckPlugin = path.join(precheckHome, ".gemini/config/plugins/claude-everything-workflow");
  fs.mkdirSync(outsideRules, { recursive: true });
  fs.mkdirSync(path.join(precheckPlugin, "references"), { recursive: true });
  fs.symlinkSync(
    outsideRules,
    path.join(precheckPlugin, "references/rules"),
    process.platform === "win32" ? "junction" : "dir",
  );
  assert.throws(
    () => installAntigravity({ sourceRoot, homeDir: precheckHome, log: () => {} }),
    /symlink/i,
  );
  assert.equal(fs.existsSync(path.join(precheckPlugin, "plugin.json")), false,
    "symlinked references/rules must fail before any partial plugin write");
  assert.deepEqual(fs.readdirSync(outsideRules), []);

  // 2. Read-only source files (0o444) install with owner-writable permissions so upgrades succeed.
  {
    const roHome = path.join(tempRoot, "ag-ro-home");
    const roSource = path.join(tempRoot, "ag-ro-source");
    fs.cpSync(sourceRoot, roSource, {
      recursive: true,
      filter: (src) => !src.includes(`${path.sep}node_modules`) && !src.includes(`${path.sep}.git`),
    });
    const roRef = path.join(roSource, "references/git-worktrees.md");
    const roRule = path.join(roSource, "rules/01-base.md");
    fs.chmodSync(roRef, 0o444);
    fs.chmodSync(roRule, 0o444);
    try {
      const installedRoot = installAntigravity({ sourceRoot: roSource, homeDir: roHome, log: () => {} });
      const installedRef = path.join(installedRoot, "references/git-worktrees.md");
      const installedRule = path.join(installedRoot, "references/rules/01-base.md");
      assert.ok((fs.statSync(installedRef).mode & 0o200) !== 0, "installed file must keep owner write bit");
      assert.ok(fs.statSync(installedRule).mode & 0o200, "installed rule must be owner-writable");
      // Older installers could leave this target read-only.
      fs.chmodSync(installedRule, 0o400);
      fs.chmodSync(roRef, 0o644);
      fs.writeFileSync(roRef, "# Updated worktrees\n");
      const originalRule = read(installedRule);
      assert.match(originalRule, /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/skills\/using-superpowers\/SKILL\.md/);
      assert.match(originalRule, /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/references\/rules\/common\/testing\.md/);
      fs.chmodSync(roRule, 0o644);
      fs.writeFileSync(roRule, "# Updated rule\n");
      fs.chmodSync(roRule, 0o444);
      installAntigravity({ sourceRoot: roSource, homeDir: roHome, backupId: "upgrade", log: () => {} });
      assert.equal(read(installedRef), "# Updated worktrees\n");
      assert.equal(read(installedRule), "# Updated rule\n");
      assert.ok(fs.statSync(installedRule).mode & 0o200, "upgraded rule must be owner-writable");
      const backup = path.join(installedRoot, BACKUP_ROOT_NAME, "upgrade", "references/rules/01-base.md");
      assert.equal(read(backup), originalRule);
      // Reuse the same snapshot ID, as happens for two updates within the same second.
      fs.writeFileSync(installedRule, "Previous local rule\n");
      installAntigravity({ sourceRoot: roSource, homeDir: roHome, backupId: "upgrade", log: () => {} });
      assert.equal(read(backup), "Previous local rule\n");
      assert.equal(read(installedRule), "# Updated rule\n");
    } finally {
      fs.chmodSync(roRef, 0o644);
      fs.chmodSync(roRule, 0o644);
    }
  }

  // 3. Symlinked $HOME is allowed when .gemini chain itself is clean.
  const realHome = path.join(tempRoot, "ag-real-home");
  const linkedHome = path.join(tempRoot, "ag-linked-home");
  fs.mkdirSync(realHome);
  fs.symlinkSync(realHome, linkedHome, process.platform === "win32" ? "junction" : "dir");
  const linkedPlugin = installAntigravity({ sourceRoot, homeDir: linkedHome, log: () => {} });
  assert.equal(fs.existsSync(path.join(linkedPlugin, "plugin.json")), true);

  // 4. Zero-indent YAML lists parse cleanly.
  const parsedList = parseFrontmatter("---\nname: demo\ntools:\n- Read\n- Grep\n---\n\nBody\n");
  assert.deepEqual(parsedList.data.tools, ["Read", "Grep"]);

  // 5. Reject "." as --backup-id in both CLI entrypoints.
  for (const script of ["scripts/install-rules.js", "scripts/install-antigravity.js"]) {
    const args = script.endsWith("install-rules.js")
      ? [path.join(sourceRoot, script), "codex", path.join(tempRoot, "unused"), "--backup-id", "."]
      : [path.join(sourceRoot, script), path.join(tempRoot, "unused"), "--backup-id", "."];
    const res = spawnSync(process.execPath, args, { cwd: sourceRoot, encoding: "utf8" });
    assert.notEqual(res.status, 0);
    assert.match(res.stderr, /Invalid --backup-id/);
  }

  // 6. Bash --antigravity-only works without rsync on PATH.
  if (process.platform !== "win32") {
    const noRsyncProfile = path.join(tempRoot, "ag-no-rsync-profile");
    const noRsyncBin = path.join(tempRoot, "ag-no-rsync-bin");
    fs.mkdirSync(noRsyncBin, { recursive: true });
    fs.symlinkSync(process.execPath, path.join(noRsyncBin, "node"));
    for (const tool of ["dirname", "date"]) {
      const located = spawnSync("which", [tool], { encoding: "utf8" }).stdout.trim();
      if (located) fs.symlinkSync(located, path.join(noRsyncBin, tool));
    }
    const executable = process.env.CEW_TEST_BASH || "bash";
    const res = spawnSync(executable, ["scripts/install.sh", "--antigravity-only"], {
      cwd: sourceRoot,
      env: { ...process.env, HOME: noRsyncProfile, PATH: `${noRsyncBin}:/bin` },
      encoding: "utf8",
      timeout: 60000,
    });
    assert.ifError(res.error);
    assert.equal(res.status, 0, res.stdout + res.stderr);
    assert.equal(
      fs.existsSync(path.join(noRsyncProfile, ".gemini/config/plugins/claude-everything-workflow/plugin.json")),
      true,
    );
  }

  // 7. Upgrade cleanup removes legacy top-level relocated/skipped skills safely.
  {
    const upgradeHome = path.join(tempRoot, "ag-relocate-upgrade-home");
    const upgradePlugin = path.join(upgradeHome, ".gemini/config/plugins/claude-everything-workflow");
    const outsideTarget = path.join(tempRoot, "ag-outside-tospec");
    fs.mkdirSync(outsideTarget, { recursive: true });
    fs.writeFileSync(path.join(outsideTarget, "SKILL.md"), "Outside content must stay\n");

    const legacyImplement = path.join(upgradePlugin, "skills/implement");
    const legacyRefClv2 = path.join(upgradePlugin, "references/skills/continuous-learning-v2");
    const legacyPr = path.join(upgradePlugin, "skills/pr");
    const legacyVerify = path.join(upgradePlugin, "skills/verify");
    const legacyLearn = path.join(upgradePlugin, "skills/learn");
    fs.mkdirSync(path.join(legacyImplement, "references"), { recursive: true });
    fs.mkdirSync(path.join(legacyRefClv2, "hooks"), { recursive: true });
    fs.mkdirSync(legacyPr, { recursive: true });
    fs.mkdirSync(legacyVerify, { recursive: true });
    fs.mkdirSync(path.join(legacyLearn, "debugging"), { recursive: true });
    fs.writeFileSync(path.join(legacyImplement, "SKILL.md"), "Old implement\n");
    fs.writeFileSync(path.join(legacyImplement, "references/ticket-delivery.md"), "Old ref\n");
    fs.writeFileSync(path.join(legacyImplement, "personal-notes.md"), "Keep personal notes\n");
    fs.writeFileSync(path.join(legacyRefClv2, "SKILL.md"), "Old relocated clv2\n");
    fs.writeFileSync(path.join(legacyRefClv2, "hooks/observe-v2.js"), "Old relocated hook\n");
    fs.writeFileSync(path.join(legacyRefClv2, "personal-clv2.md"), "Keep personal clv2\n");
    fs.writeFileSync(path.join(legacyPr, "SKILL.md"), "Old pr command skill\n");
    fs.writeFileSync(path.join(legacyVerify, "SKILL.md"), "Old verify\n");
    fs.writeFileSync(path.join(legacyVerify, "my-note.md"), "Keep verify note\n");
    fs.writeFileSync(path.join(legacyLearn, "SKILL.md"), "Old learn\n");
    fs.writeFileSync(path.join(legacyLearn, "README.md"), "Old learn readme\n");
    fs.writeFileSync(path.join(legacyLearn, "debugging/custom-pattern.md"), "Keep custom pattern\n");
    fs.symlinkSync(
      outsideTarget,
      path.join(upgradePlugin, "skills/to-spec"),
      process.platform === "win32" ? "junction" : "dir",
    );

    installAntigravity({ sourceRoot, homeDir: upgradeHome, dryRun: true, log: () => {} });
    assert.equal(fs.existsSync(path.join(legacyImplement, "SKILL.md")), true, "dry-run must not delete legacy files");
    assert.equal(fs.existsSync(path.join(legacyRefClv2, "SKILL.md")), true, "dry-run must not delete relocated clv2");

    installAntigravity({ sourceRoot, homeDir: upgradeHome, log: () => {} });
    assert.equal(fs.existsSync(path.join(legacyImplement, "SKILL.md")), false);
    assert.equal(fs.existsSync(path.join(legacyImplement, "references/ticket-delivery.md")), false);
    assert.equal(read(path.join(legacyImplement, "personal-notes.md")), "Keep personal notes\n");
    assert.equal(fs.existsSync(path.join(legacyRefClv2, "SKILL.md")), false);
    assert.equal(fs.existsSync(path.join(legacyRefClv2, "hooks/observe-v2.js")), false);
    assert.equal(read(path.join(legacyRefClv2, "personal-clv2.md")), "Keep personal clv2\n");
    assert.equal(fs.existsSync(path.join(upgradePlugin, "skills/continuous-learning-v2/SKILL.md")), true);
    assert.match(
      read(path.join(legacyPr, "SKILL.md")),
      /~\/\.gemini\/config\/plugins\/claude-everything-workflow\/skills\/code-review\/SKILL\.md/,
    );
    assert.equal(fs.existsSync(path.join(legacyVerify, "SKILL.md")), false);
    assert.equal(read(path.join(legacyVerify, "my-note.md")), "Keep verify note\n");
    assert.equal(fs.existsSync(path.join(legacyLearn, "SKILL.md")), false);
    assert.equal(fs.existsSync(path.join(legacyLearn, "README.md")), false);
    assert.equal(read(path.join(legacyLearn, "debugging/custom-pattern.md")), "Keep custom pattern\n");
    assert.equal(fs.existsSync(path.join(upgradePlugin, "references/skills/learn/README.md")), true);
    assert.equal(read(path.join(outsideTarget, "SKILL.md")), "Outside content must stay\n");
    assert.equal(fs.lstatSync(path.join(upgradePlugin, "skills/to-spec")).isSymbolicLink(), true);

    // Non-symlink legacy skills/to-spec, verify, learn, and references/skills/continuous-learning-v2 remove empty dirs on upgrade.
    const toSpecHome = path.join(tempRoot, "ag-tospec-upgrade-home");
    const toSpecPlugin = path.join(toSpecHome, ".gemini/config/plugins/claude-everything-workflow");
    const legacyToSpec = path.join(toSpecPlugin, "skills/to-spec");
    const cleanVerify = path.join(toSpecPlugin, "skills/verify");
    const cleanLearn = path.join(toSpecPlugin, "skills/learn");
    const cleanRefClv2 = path.join(toSpecPlugin, "references/skills/continuous-learning-v2");
    fs.mkdirSync(legacyToSpec, { recursive: true });
    fs.mkdirSync(cleanVerify, { recursive: true });
    fs.mkdirSync(cleanLearn, { recursive: true });
    fs.mkdirSync(cleanRefClv2, { recursive: true });
    fs.writeFileSync(path.join(legacyToSpec, "SKILL.md"), "Old to-spec\n");
    fs.writeFileSync(path.join(cleanVerify, "SKILL.md"), "Old verify\n");
    fs.writeFileSync(path.join(cleanLearn, "SKILL.md"), "Old learn\n");
    fs.writeFileSync(path.join(cleanLearn, "README.md"), "Old learn readme\n");
    fs.writeFileSync(path.join(cleanRefClv2, "SKILL.md"), "Old relocated clv2\n");
    installAntigravity({ sourceRoot, homeDir: toSpecHome, log: () => {} });
    assert.equal(fs.existsSync(legacyToSpec), false);
    assert.equal(fs.existsSync(cleanVerify), false);
    assert.equal(fs.existsSync(cleanLearn), false);
    assert.equal(fs.existsSync(cleanRefClv2), false);
  }
}

try {
  install("fresh");
  const fresh = path.join(tempRoot, "fresh");
  const common = fs.readdirSync(path.join(sourceRoot, "rules/common"));
  assert.equal(common.length, 1);
  const resident = ["01-base.md", "02-implementation.md", "05-git-workflow.md"];
  assert.deepEqual(fs.readdirSync(path.join(fresh, "rules")).sort(), resident);
  install("codex", "codex");
  for (const file of [...resident, ...common.map((name) => `common/${name}`)]) {
    const source = read(path.join(sourceRoot, "rules", file));
    const claudeDir = resident.includes(file) ? "rules" : "references/rules";
    assert.equal(read(path.join(fresh, claudeDir, file)), source);
    assert.equal(read(path.join(tempRoot, "codex/rules", file)), source);
  }
  install("preview", "claude-code", true);
  assert.equal(fs.existsSync(path.join(tempRoot, "preview")), false);

  const upgrade = path.join(tempRoot, "upgrade");
  fs.mkdirSync(path.join(upgrade, "rules/common"), { recursive: true });
  fs.copyFileSync(path.join(sourceRoot, "rules/common/testing.md"),
    path.join(upgrade, "rules/common/testing.md"));
  fs.writeFileSync(path.join(upgrade, "rules/common/hooks.md"), "Personal hook policy\n");
  fs.writeFileSync(path.join(upgrade, "rules/common/personal.md"), "Keep my rules\n");
  fs.writeFileSync(path.join(upgrade, "rules/08-specialty-rules-index.md"), "Personal index\n");
  install("upgrade", "claude-code", true);
  assert.equal(fs.existsSync(path.join(upgrade, "references")), false);
  install("upgrade");
  assert.equal(fs.existsSync(path.join(upgrade, "rules/common/testing.md")), false);
  assert.equal(read(path.join(upgrade, "rules/common/hooks.md")), "Personal hook policy\n");
  assert.equal(read(path.join(upgrade, "rules/common/personal.md")), "Keep my rules\n");
  assert.equal(read(path.join(upgrade, "rules/08-specialty-rules-index.md")), "Personal index\n");
  assert.ok(messages.some((message) => /保留.*hooks\.md/.test(message)));
  install("upgrade");
  assert.equal(read(path.join(upgrade, "rules/common/hooks.md")), "Personal hook policy\n");

  const outside = path.join(tempRoot, "outside");
  fs.mkdirSync(outside);
  const linked = path.join(tempRoot, "linked");
  fs.mkdirSync(linked);
  fs.symlinkSync(outside, path.join(linked, "references"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => install("linked"), /symlink/i);
  assert.deepEqual(fs.readdirSync(outside), []);
  assert.throws(() => install("invalid", "unknown"), /host/i);
  checkLegacyMigration();
  checkRetiredAgentCleanup();
  checkPromotedImplementationRule();
  checkCodexImplementationRuleUpgrades();
  checkAntigravityImplementationRuleUpgrades();
  checkInstallerCliOptions();
  checkBashHelpOptions();
  checkInstallerLinkedRoots();
  checkInstallerMergeFailure();
  checkInstallerEntrypoint();
  checkAntigravityOnlyInstaller();
  checkAntigravityEdgeCases();
  console.log("Rule installation tests passed (migration, backups, custom rules, symlink safety, both hosts, installer dry-run and execution).");
} finally {
  // Only remove the exact private directory returned by mkdtemp; never a caller-supplied path.
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
