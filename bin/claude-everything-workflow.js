#!/usr/bin/env node
"use strict";

const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");

function main() {
  const [command, ...args] = process.argv.slice(2);

  if (!command || command === "help" || command === "--help" || command === "-h") {
    printHelp();
    process.exit(0);
  }

  if (command === "install") {
    runInstall(args);
    return;
  }

  if (command === "accept") {
    require("../skills/feature-acceptance/scripts/accept.cjs").main(args);
    return;
  }

  if (command === "verify") {
    runNodeScript("scripts/verify-harness.js", args);
    return;
  }

  process.stderr.write(`Unknown command: ${command}\n\n`);
  printHelp();
  process.exit(1);
}

function runInstall(args) {
  const supported = new Set([
    "--claude-only",
    "--codex-only",
    "--antigravity-only",
    "--dry-run",
    "--help",
    "-h",
  ]);
  const unknown = args.find((arg) => !supported.has(arg));
  if (unknown) {
    process.stderr.write(`Unknown option: ${unknown}\n`);
    process.exit(1);
  }
  const onlyFlags = ["--claude-only", "--codex-only", "--antigravity-only"].filter(
    (flag) => args.includes(flag),
  );
  if (onlyFlags.length > 1) {
    process.stderr.write(`${onlyFlags.join(" and ")} cannot be used together\n`);
    process.exit(1);
  }
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    process.exit(0);
  }

  if (process.platform === "win32") {
    const script = path.join(root, "scripts", "install.ps1");
    const psArgs = [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      script,
      ...toPowerShellArgs(args),
    ];
    run("powershell", psArgs);
    return;
  }

  run("bash", [path.join(root, "scripts", "install.sh"), ...args]);
}

function runNodeScript(relativeScript, args) {
  run(process.execPath, [path.join(root, relativeScript), ...args]);
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
  });

  if (result.error) {
    process.stderr.write(`${command} failed: ${result.error.message}\n`);
    process.exit(1);
  }

  process.exit(typeof result.status === "number" ? result.status : 1);
}

function toPowerShellArgs(args) {
  return args.map((arg) => {
    if (arg === "--claude-only") return "-ClaudeOnly";
    if (arg === "--codex-only") return "-CodexOnly";
    if (arg === "--antigravity-only") return "-AntigravityOnly";
    if (arg === "--dry-run") return "-DryRun";
    return arg;
  });
}

function printHelp() {
  process.stdout.write(`claude-everything-workflow

Usage:
  cew install [--claude-only|--codex-only|--antigravity-only] [--dry-run]
  cew verify
  cew accept [--run] [--base ref] [--high-risk]

Examples:
  npx claude-everything-workflow install
  npx claude-everything-workflow install --codex-only
  npx claude-everything-workflow install --antigravity-only
  npx claude-everything-workflow verify
`);
}

main();
