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
    "--hook-runtime=node",
    "--hook-runtime=bun",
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

  const runtimes = args.filter(arg => arg.startsWith("--hook-runtime="));
  if (runtimes.length > 1) {
    process.stderr.write("Specify --hook-runtime only once.\n");
    process.exit(1);
  }
  const requested = runtimes[0];
  const bun = requested === "--hook-runtime=node" ? null : compatibleBunVersion();
  if (!bun && requested === "--hook-runtime=bun") {
    process.stderr.write("Install Bun 1.4.2 or newer on PATH or use --hook-runtime=node.\n");
    process.exit(1);
  }
  process.stdout.write(`Hook runtime: ${bun ? `Bun (${bun})` : "Node.js"}\n`);
  process.env.CEW_INSTALL_HOOK_RUNTIME = bun ? "bun" : "node";
  args = args.filter(arg => !arg.startsWith("--hook-runtime="));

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

function compatibleBunVersion() {
  const { bunArgs } = require("../hooks/runtime/bun");
  // npx prepends project and temporary binaries that the installed hosts won't inherit.
  const searchPath = (process.env.PATH || "").split(path.delimiter)
    .filter(dir => path.isAbsolute(dir) && !/[\\/]node_modules[\\/]\.bin[\\/]*$/i.test(dir))
    .join(path.delimiter);
  if (!searchPath) return null;
  const probe = spawnSync("bun", [
    ...bunArgs(path.join(root, "hooks/runtime")), "-p", "process.versions.bun",
  ], { cwd: root, env: { ...process.env, PATH: searchPath }, encoding: "utf8", timeout: 5000 });
  const version = probe.stdout?.trim();
  if (probe.status !== 0 || !/^\d+\.\d+\.\d+$/.test(version)) return null;
  // Older Bun versions can accept --no-env-file and still import project Git settings.
  const [major, minor, patch] = version.split(".").map(Number);
  const supported = major > 1 || (major === 1 && (minor > 4 || (minor === 4 && patch >= 2)));
  return supported ? version : null;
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
  cew install [--claude-only|--codex-only|--antigravity-only] [--hook-runtime=node|bun] [--dry-run]
  cew verify
  cew accept [--run] [--base ref] [--high-risk]

Quality hooks prefer stable Bun 1.4.2+ on PATH and fall back to Node.js at install time.
Use --hook-runtime=bun to require Bun or --hook-runtime=node to skip the probe.

Examples:
  npx claude-everything-workflow install
  npx claude-everything-workflow install --codex-only
  npx claude-everything-workflow install --antigravity-only
  npx claude-everything-workflow verify
`);
}

main();
