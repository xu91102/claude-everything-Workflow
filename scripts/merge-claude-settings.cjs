"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");

const { bunCommand } = require("../hooks/runtime/bun");
const RUNNER = "hooks/runtime/run-with-flags.js";
const LEGACY_RUNNER = "scripts/hooks/run-with-flags.js";
const HOME_PREFIX = "$HOME/.claude";

const LEGACY_HOOK_PATTERNS = [
  LEGACY_RUNNER,
  "scripts/hooks/commit-quality.js",
  "scripts/hooks/session-start.js",
  "scripts/hooks/session-end.js",
  "scripts/lib/hook-flags.js",
  "scripts/lib/utils.js",
  "hooks/observe.js",
  "hooks/review-confidence.js",
  "hooks/session-start.js",
  "hooks/session-end.js",
  "hooks/evaluate-session.js",
  "hooks/pre-compact.js",
  "hooks/runtime/session-utils.js",
];
const LEGACY_WRAPPED_TARGETS = new Map([
  ["session:start", ["scripts/hooks/session-start.js", "hooks/session-start.js"]],
  ["session:end", ["scripts/hooks/session-end.js", "hooks/session-end.js"]],
  ["stop:evaluate-session", ["hooks/evaluate-session.js"]],
  ["precompact:save-context", ["hooks/pre-compact.js"]],
  ["post:observe", ["hooks/observe.js"]],
  ["post:write:console-log", ["hooks/check-console-log.js"]],
  ["post:multiedit:console-log", ["hooks/check-console-log.js"]],
]);

function installedPath(script, installRoot) {
  if (!script) return undefined;
  const prefix = [HOME_PREFIX, installRoot.replace(/\\/g, "/")].find((prefix) =>
    process.platform === "win32"
      ? script.toLowerCase().startsWith(`${prefix.toLowerCase()}/`)
      : script.startsWith(`${prefix}/`));
  return prefix ? script.slice(prefix.length + 1) : undefined;
}

function hookCommand(hook, installRoot) {
  if (hook?.type !== "command" || typeof hook.command !== "string") return {};
  const bun = [HOME_PREFIX, installRoot].map(bunCommand)
    .find(prefix => hook.command.startsWith(prefix + " "));
  const command = bun ? "node" + hook.command.slice(bun.length) : hook.command;
  const match =
    /^\s*node\s+(?:"([^"]+)"|'([^']+)'|(\S+))(?:\s+(\S+)\s+(?:"([^"]+)"|'([^']+)'|(\S+)))?/i.exec(command);
  if (!match) return {};
  const executable = (match[1] ?? match[2] ?? match[3]).replace(/\\/g, "/");
  const target = (match[5] ?? match[6] ?? match[7])?.replace(/\\/g, "/");
  const relativeLegacyRunner = executable === LEGACY_RUNNER;
  return {
    script: installedPath(executable, installRoot),
    id: match[4],
    target: relativeLegacyRunner ? target : installedPath(target, installRoot),
    arguments: command.slice(match[0].length).trim(),
    relativeLegacyRunner,
  };
}

function validateHookGroups(events) {
  for (const [event, groups] of Object.entries(events)) {
    if (!Array.isArray(groups) || groups.some((group) => !Array.isArray(group?.hooks))) {
      throw new Error(`Invalid Claude settings hook groups for ${event}`);
    }
  }
}

function mergeHookGroups(current, incoming, installRoot, windowsPaths, event) {
  const managedTargets = new Map();
  const managedGroups = incoming.map((group) => {
    const hooks = group.hooks.filter((hook) => {
      const command = hookCommand(hook, installRoot);
      if (command.script !== RUNNER || !command.id) return true;
      if (managedTargets.has(command.id)) return false;
      managedTargets.set(command.id, command.target);
      return true;
    }).map((hook) => {
      if (hook.type !== "command") return hook;
      const { id } = hookCommand(hook, installRoot);
      let command = hook.command;
      if (process.env.CEW_INSTALL_HOOK_RUNTIME === "bun" &&
          (id === "post:edit:quality" || id === "pre:bash:commit-quality")) {
        command = command.replace(/^node /, () => bunCommand(HOME_PREFIX) + " ");
      }
      if (windowsPaths) command = command.replaceAll(HOME_PREFIX, () => installRoot);
      return { ...hook, command };
    });
    return { ...group, hooks };
  });
  const userGroups = current.map((group) => ({
    ...group,
    hooks: group.hooks.filter((hook) => {
      const { script, id, target, relativeLegacyRunner, arguments: args } = hookCommand(hook, installRoot);
      if (event === "PostToolUse" &&
          (group.matcher === "Edit|Write|MultiEdit" || group.matcher === "Edit") &&
          script === RUNNER &&
          ((id === "post:edit:console-log" && target === "hooks/check-console-log.js") ||
           (id === "post:edit:code-size" && target === "hooks/check-code-size.js")) &&
          args === "standard,strict" && hook.timeout === 5 &&
          Object.keys(hook).every((key) => ["type", "command", "timeout"].includes(key)) &&
          Object.keys(group).every((key) => ["matcher", "hooks"].includes(key))) {
        return false;
      }
      if (LEGACY_HOOK_PATTERNS.includes(script)) return false;
      if (!relativeLegacyRunner && script !== RUNNER) return true;
      if (LEGACY_WRAPPED_TARGETS.get(id)?.includes(target)) return false;
      return !target || managedTargets.get(id) !== target;
    }),
  }));
  return [...userGroups, ...managedGroups].filter((group) => group.hooks.length > 0);
}

function mergeSettings(source, existing, { installRoot = path.join(os.homedir(), ".claude"), windowsPaths = false } = {}) {
  const current = existing.hooks || {};
  const incoming = source.hooks || {};
  validateHookGroups(current);
  validateHookGroups(incoming);
  const hooks = Object.fromEntries([...new Set([...Object.keys(current), ...Object.keys(incoming)])]
    .map((event) => [event, mergeHookGroups(
      Object.hasOwn(current, event) ? current[event] : [],
      Object.hasOwn(incoming, event) ? incoming[event] : [],
      installRoot,
      windowsPaths,
      event,
    )])
    .filter(([, groups]) => groups.length > 0));
  return {
    ...existing,
    ...source,
    env: { ...(source.env || {}), ...(existing.env || {}) },
    mcpServers: { ...(source.mcpServers || {}), ...(existing.mcpServers || {}) },
    hooks,
  };
}

function readJson(path) {
  const raw = fs.readFileSync(path, "utf8");
  // strip BOM (﻿) if present
  return JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
}

function main() {
  const [, , sourcePath, destinationPath, mode] = process.argv;
  const source = readJson(sourcePath);
  const existing = fs.existsSync(destinationPath)
    ? readJson(destinationPath)
    : {};
  const merged = mergeSettings(source, existing, {
    installRoot: path.dirname(path.resolve(destinationPath)),
    windowsPaths: mode === "--windows-paths",
  });
  fs.writeFileSync(destinationPath, JSON.stringify(merged, null, 2) + "\n");
}

if (require.main === module) main();

module.exports = { mergeSettings };
