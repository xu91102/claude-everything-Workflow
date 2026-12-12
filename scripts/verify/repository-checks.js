"use strict";

const path = require("path");

const PATH_REF_PATTERN = /`((?:skills|rules|agents|commands)\/[A-Za-z0-9_./-]+\.(?:md|json|yaml|yml|js|cjs|sh|ps1))`/g;
const LOCAL_REF_PATTERN = /`(references\/[A-Za-z0-9_./-]+\.(?:md|json|yaml|yml|js|cjs|sh|ps1))`/g;
const MD_LINK_PATTERN = /\]\(([^)#\s]+\.(?:md|json|yaml|yml|js|cjs|sh|ps1))\)/g;

const SKILL_COORDINATE =
  /(?:^|[^\w.$/\\-])([\w-]+)\/((?:[\w.-]+[-_])?skills?)(@[\w.-]+)?(?![\w-]|\.(?:md|json|ya?ml|[cm]?js|ts|sh|ps1)\b)/gi;
const LOCAL_NAMESPACE = /^(?:rules?|agents?|commands?|hooks?|docs?|references?|local|project|repo|src|plugins?)$/i;
const SKILL_INSTALL = /\b(?:npx|pnpx|bunx|(?:pnpm|yarn)\s+dlx)\s+(?:(?:-y|--yes)\s+)?skills(?:@[\w.-]+)?\s+add\b/gi;
const LOCAL_INSTALL_SOURCE = /^[ \t]+["']?(?:\.{1,2}(?=[\\/\s"'`;&|<>()]|$)|~[\\/]|[a-z]:[\\/]|\/(?!\/))/i;
const QUOTED_LOCAL_PATH = /(["'])(?:\.{1,2}[\\/]|~[\\/]|[a-z]:[\\/]|\/(?!\/))(?:(?!\1)[^\r\n])*\1/gi;
const REMOTE_LINK =
  /(?<![\w./\\-])(?:(?:https?|ssh|git):\/\/|\/\/|git@[\w.-]+:|(?:github\.com|gitlab\.com|skills\.sh)\/)[^\s<>()"'`，。；！？、（）【】“”]+/gi;
const SKILL_PATH = /\/(?:[\w.-]+[-_])?skills?(?:\.md|\.git)?(?:\/|$)/i;

function referencesExternalSkill(body) {
  for (const command of body.matchAll(SKILL_INSTALL)) {
    if (!LOCAL_INSTALL_SOURCE.test(body.slice(command.index + command[0].length))) return true;
  }
  // Keep path arguments intact: the tail of "./My Team/skills" is not a repository.
  // Leave subsequent references and commands on the same line visible.
  const remaining = body.replace(QUOTED_LOCAL_PATH, " ").replace(/\\[ \t]/g, "_");
  for (const [, owner, name, version] of remaining.matchAll(SKILL_COORDINATE)) {
    // Local pairs such as rule/skill are not repository names. A version pin is explicit.
    if (version || !LOCAL_NAMESPACE.test(owner) || !/^skills?$/i.test(name)) return true;
  }
  for (const [link] of remaining.matchAll(REMOTE_LINK)) {
    let url;
    try {
      // Normalize scp-style Git remotes, protocol-relative links and bare hostnames.
      const address = link.replace(/^git@([\w.-]+):/i, "ssh://git@$1/");
      url = new URL(address.includes("://") ? address : "https://" + address.replace(/^\/\//, ""));
    } catch {
      continue; // Example snippets can include incomplete URL placeholders.
    }
    if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) continue;
    if (url.hostname === "skills.sh") return true;
    const cleanedPath = url.pathname.replace(/[\].,;:!]+$/, "");
    if (!SKILL_PATH.test(cleanedPath)) continue;
    // A skills API can describe application data. Keep repository and file links in scope.
    const api = /^\/api\/(?:v\d+\/)?skills?(?:\/|$)/i.test(cleanedPath);
    if (!api || url.hostname === "github.com" || /(?:\/skill\.md|\.git)(?:\/|$)/i.test(cleanedPath)) return true;
  }
  return false;
}

function checkPathReferences({ managedFiles, isVerifierImplementation, exists, read, fail }) {
  const rootsToCheck = ["AGENTS.md", "CLAUDE.md"];
  for (const file of managedFiles()) {
    if (isVerifierImplementation(file)) continue;
    if (
      !rootsToCheck.includes(file) &&
      !/^(?:rules|skills|agents)\//.test(file)
    ) {
      continue;
    }
    const skillText = file.startsWith("skills/") && /\.(?:md|ya?ml|json|[cm]?js|sh|ps1)$/.test(file);
    if (!skillText && !file.endsWith(".md")) continue;

    const body = read(file);
    if (skillText && referencesExternalSkill(body)) {
      fail(`${file} references an external skill. Write the steps here or use a local CEW reference.`);
    }
    if (!file.endsWith(".md")) continue;
    const dir = path.posix.dirname(file);

    for (const [, target] of body.matchAll(PATH_REF_PATTERN)) {
      if (target.includes("<") || target.includes("*")) continue;
      if (!exists(target)) {
        fail(`${file} references missing path: ${target}`);
      }
    }

    if (/^skills\/[^/]+\/SKILL\.md$/.test(file)) {
      for (const [, target] of body.matchAll(LOCAL_REF_PATTERN)) {
        if (target.includes("<") || target.includes("*")) continue;
        const skillLocal = path.posix.join(dir, target);
        if (!exists(skillLocal) && !exists(target)) {
          fail(`${file} references missing path: ${target}`);
        }
      }
    }

    for (const [, link] of body.matchAll(MD_LINK_PATTERN)) {
      if (/^(?:https?:|mailto:|\/)/.test(link) || link.includes("<") || link.includes("*")) continue;
      const resolved = path.posix.normalize(dir === "." ? link : path.posix.join(dir, link));
      if (!exists(resolved)) {
        fail(`${file} links to missing path: ${link} (resolved: ${resolved})`);
      }
    }
  }
}

function checkRuleLoadingPolicy({ requireTokens }) {
  requireTokens("AGENTS.md", [
    "rules/common/",
    "01-base.md",
    "02-implementation.md",
    "05-git-workflow.md",
    "using-superpowers",
  ]);
  requireTokens("CLAUDE.md", [
    "@AGENTS.md",
    "~/.claude/references/rules/",
  ]);
}

function runRepositoryChecks(context) {
  checkPathReferences(context);
  checkRuleLoadingPolicy(context);
}

module.exports = { runRepositoryChecks };
