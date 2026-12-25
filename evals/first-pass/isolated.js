"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { checkConcurrency } = require("../pool-check");

let denoExe;
function binary() {
  return denoExe || (denoExe = require("deno/install_api.cjs").runInstall());
}

// A separate event loop lets a late, unhandled rejection fail an otherwise successful check.
// No permissions, inherited credentials, module downloads or repository working directory.
function isolated(code) {
  const exe = binary();
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "cew-recovery-"));
  const tag = randomUUID();
  const input = [
    "const send = console.log.bind(console);",
    "const turn = () => new Promise(resolve => setTimeout(resolve, 0));",
    "const defer = () => Promise.withResolvers();",
    String(checkConcurrency),
    "const result = await " + code + ";",
    "send(" + JSON.stringify(tag) + " + result);",
  ].join("\n");
  try {
    const child = spawnSync(exe, ["run", "--no-prompt", "--no-config", "--no-lock", "--no-npm", "--no-remote",
      "--cached-only", "--v8-flags=--max-old-space-size=64", "-"], {
      cwd, input, encoding: "utf8", windowsHide: true, timeout: 3000, killSignal: "SIGKILL", maxBuffer: 65536,
      env: { DENO_DIR: cwd, DENO_NO_UPDATE_CHECK: "1", SystemRoot: process.env.SystemRoot },
    });
    if (child.error?.code === "ETIMEDOUT") return "timeout";
    if (child.error && child.error.code !== "ENOBUFS") throw child.error;
    if (child.status !== 0) return "error";
    const receipt = child.stdout.split(/\r?\n/).find(line => line.startsWith(tag));
    return receipt?.slice(tag.length) || "error";
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

module.exports = { isolated };
