#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  BACKUP_ROOT_NAME,
  checkedPath,
  defaultBackupId,
  finalizeBackups,
  installRules,
  replaceFile,
  validateBackupId,
  validateRuleTargets,
} = require("./install-rules");

const PLUGIN_NAME = "claude-everything-workflow";
const PLUGIN_SUBPATH = path.posix.join(".gemini/config/plugins", PLUGIN_NAME);
const PLUGIN_HOME_REF = `~/.gemini/config/plugins/${PLUGIN_NAME}`;
const ANTIGRAVITY_RELOCATED_SKILL_OVERRIDES = new Set(["learn"]);
const ANTIGRAVITY_RESTORED_FROM_REFERENCES_SKILLS = new Set(["continuous-learning-v2"]);
const PLUGIN_ICON_SOURCE = ".codex-plugin/icon.png";
const PLUGIN_LOGO_REL = "assets/logo.png";

function loadRetiredCommandSkills(sourceRoot) {
  const manifestPath = path.join(sourceRoot, "scripts/retired-commands.json");
  const data = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (
    !data ||
    data.version !== 1 ||
    !Array.isArray(data.antigravity_retired_command_skills)
  ) {
    throw new Error(`Invalid retired-commands.json: ${manifestPath}`);
  }
  const names = new Set();
  for (const name of data.antigravity_retired_command_skills) {
    if (typeof name !== "string" || !/^[a-z0-9-]+$/.test(name)) {
      throw new Error(`Invalid Antigravity retired command skill entry: ${name}`);
    }
    names.add(name);
  }
  return names;
}

function lstatIfExists(target) {
  try {
    return fs.lstatSync(target);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}

function assertNoSymlinkAncestors(homeDir) {
  const resolvedHome = path.resolve(homeDir);
  const chain = [
    ".gemini",
    ".gemini/config",
    ".gemini/config/plugins",
    PLUGIN_SUBPATH,
  ];
  for (const relative of chain) {
    const candidate = path.join(resolvedHome, relative);
    if (lstatIfExists(candidate)?.isSymbolicLink()) {
      throw new Error(`Refusing symlinked install path: ${candidate}`);
    }
  }
  return path.join(resolvedHome, PLUGIN_SUBPATH);
}

function unquoteScalar(raw) {
  const trimmed = raw.trim();
  if (trimmed.length < 2) return trimmed;
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed;
}

function parseInlineArray(raw) {
  const inner = raw.trim().slice(1, -1).trim();
  if (!inner) return [];
  try {
    const parsed = JSON.parse(raw.trim());
    if (Array.isArray(parsed)) return parsed.map(String);
  } catch {
    // Fallback for unquoted YAML flow sequences such as [Read, Edit].
  }
  return inner.split(",").map((item) => unquoteScalar(item)).filter(Boolean);
}

function parseBlockScalar(lines, startIndex, style) {
  const collected = [];
  let indent = null;
  let index = startIndex;
  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === "") {
      collected.push("");
      index += 1;
      continue;
    }
    const match = line.match(/^(\s+)/);
    if (!match) break;
    if (indent === null) indent = match[1].length;
    if (match[1].length < indent) break;
    collected.push(line.slice(indent));
    index += 1;
  }
  const joined = style.startsWith(">")
    ? collected.map((part) => part || "\n").join(" ").replace(/ \n /g, "\n")
    : collected.join("\n");
  return { value: joined.trim(), nextIndex: index };
}

function parseFrontmatter(text) {
  const normalized = text.replace(/\r\n/g, "\n");
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) return { data: null, body: normalized };

  const data = {};
  const lines = match[1].split("\n");
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    if (!line.trim() || line.trimStart().startsWith("#")) {
      i += 1;
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) {
      i += 1;
      continue;
    }
    const key = kv[1];
    const rest = kv[2].trim();
    if (rest === "|" || rest === "|-" || rest === ">" || rest === ">-") {
      const block = parseBlockScalar(lines, i + 1, rest);
      data[key] = block.value;
      i = block.nextIndex;
      continue;
    }
    if (rest.startsWith("[") && rest.endsWith("]")) {
      data[key] = parseInlineArray(rest);
      i += 1;
      continue;
    }
    if (rest === "") {
      const items = [];
      let j = i + 1;
      while (j < lines.length) {
        const itemMatch = lines[j].match(/^\s*-\s+(.*)$/);
        if (!itemMatch) break;
        items.push(unquoteScalar(itemMatch[1]));
        j += 1;
      }
      data[key] = items.length > 0 ? items : "";
      i = j;
      continue;
    }
    data[key] = unquoteScalar(rest);
    i += 1;
  }
  return { data, body: match[2] };
}

function normalizeRepoUrl(repo) {
  const raw = typeof repo === "string" ? repo : repo?.url;
  if (typeof raw !== "string" || !raw.trim()) {
    return "https://github.com/xu91102/claude-everything-Workflow";
  }
  return raw.replace(/^git\+/, "").replace(/\.git$/, "");
}

function resolvePluginIcon(sourceRoot) {
  const iconSrcPath = path.join(sourceRoot, PLUGIN_ICON_SOURCE);
  const stat = lstatIfExists(iconSrcPath);
  if (!stat) return null;
  if (stat.isSymbolicLink()) {
    throw new Error(`Refusing symlink in source icon: ${iconSrcPath}`);
  }
  return stat.isFile() ? { srcPath: iconSrcPath, mode: stat.mode & 0o777 } : null;
}

function buildPluginManifest(sourceRoot) {
  const pkg = JSON.parse(fs.readFileSync(path.join(sourceRoot, "package.json"), "utf8"));
  const repository = normalizeRepoUrl(pkg.repository);
  const hasLogo = Boolean(resolvePluginIcon(sourceRoot));
  const manifest = {
    name: pkg.name || PLUGIN_NAME,
    displayName: "Claude Everything Workflow",
    version: pkg.version,
    description:
      "Evidence-based engineering workflows for Antigravity: implement, debug, review, verify, and PR gates.",
    ...(hasLogo ? { logo: PLUGIN_LOGO_REL } : {}),
    author: { name: "xu91102" },
    homepage: pkg.homepage || repository,
    repository,
    suggestedPrompts: [
      "按 CEW 流程排查并修复这个 bug，输出验证证据",
      "对当前分支改动做代码审查并给出分级问题清单",
      "为这个需求起草正式工程 Spec 并等我审批",
    ],
  };
  return JSON.stringify(manifest, null, 2) + "\n";
}

function buildHooksConfig() {
  const runtime = process.env.CEW_INSTALL_HOOK_RUNTIME === "bun"
    ? require("../hooks/runtime/bun").bunCommand(".") : "node";
  return (
    JSON.stringify(
      {
        "cew-exception-handling": {
          PostToolUse: [{
            matcher: "^(write_file|edit_file|write_to_file|replace_file_content|multi_replace_file_content)$",
            hooks: [{ type: "command", command: `${runtime} ./hooks/runtime/post-edit.js antigravity`, timeout: 5 }],
          }],
        },
        "cew-commit-quality": {
          PreToolUse: [
            {
              matcher: "run_command",
              hooks: [
                {
                  type: "command",
                  command: `${runtime} ./hooks/runtime/antigravity-pre-tool.js`,
                  timeout: 15,
                },
              ],
            },
          ],
        },
      },
      null,
      2,
    ) + "\n"
  );
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const ANTIGRAVITY_MANAGED_RULES = [
  "01-base.md",
  "02-implementation.md",
  "05-git-workflow.md",
  "common/testing.md",
];
const ANTIGRAVITY_MANAGED_REFERENCES = [
  "git-worktrees.md",
  "external-actions.md",
];

function alternationOf(items) {
  return [...new Set(items)].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
}

function rewriteAntigravityReferences(
  text,
  { relocatedSkillNames, activeSkillNames, managedRules, managedReferences, rewriteTopRefs = false },
) {
  let updated = text;
  const relocatedAlternation = alternationOf(relocatedSkillNames);
  if (relocatedAlternation) {
    const relocatedPattern = new RegExp(
      `(?<![A-Za-z0-9_./-])skills\\/(${relocatedAlternation})\\/((?:[A-Za-z0-9_<>/-]+(?:\\.[A-Za-z0-9_<>-]+)*\\/?)?)`,
      "g",
    );
    updated = updated.replace(
      relocatedPattern,
      (_, skill, rest) => `${PLUGIN_HOME_REF}/references/skills/${skill}/${rest}`,
    );
  }
  const activeAlternation = alternationOf(activeSkillNames);
  if (activeAlternation) {
    const activePattern = new RegExp(
      `(?<![A-Za-z0-9_./-])skills\\/(${activeAlternation})\\/((?:[A-Za-z0-9_<>/-]+(?:\\.[A-Za-z0-9_<>-]+)*\\/?)?)`,
      "g",
    );
    updated = updated.replace(
      activePattern,
      (_, skill, rest) => `${PLUGIN_HOME_REF}/skills/${skill}/${rest}`,
    );
  }
  const ruleAlternation = alternationOf(managedRules);
  if (ruleAlternation) {
    const rulePattern = new RegExp(`(?<![A-Za-z0-9_./-])rules\\/(${ruleAlternation})(?![A-Za-z0-9_./-])`, "g");
    updated = updated.replace(rulePattern, (_, rule) => `${PLUGIN_HOME_REF}/references/rules/${rule}`);
  }
  if (rewriteTopRefs) {
    const refAlternation = alternationOf(managedReferences);
    if (refAlternation) {
      const refPattern = new RegExp(`(?<![A-Za-z0-9_./-])references\\/(${refAlternation})(?![A-Za-z0-9_./-])`, "g");
      updated = updated.replace(refPattern, (_, ref) => `${PLUGIN_HOME_REF}/references/${ref}`);
    }
  }
  return updated;
}

function rewriteRelocatedSkillScript(text) {
  return text.replace(
    /require\(\s*(['"])(\.\.\/(?:(?:\.\.\/)+)scripts\/[^'"]+)\1\s*\)/g,
    (_, quote, target) => `require(${quote}../${target}${quote})`,
  );
}

function tailorAntigravityAgents(text) {
  return text.replace(
    /（Antigravity `~\/\.gemini\/config\/plugins\/claude-everything-workflow\/references\/rules\/`[^）]*）/,
    `（\`${PLUGIN_HOME_REF}/references/rules/\`）`,
  );
}

function writeManagedFile({ pluginRoot, relative, content, mode, backupId, dryRun, log }) {
  const target = checkedPath(pluginRoot, relative);
  const next = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
  const existingStat = lstatIfExists(target);
  if (existingStat) {
    if (existingStat.isSymbolicLink()) throw new Error(`Refusing symlink: ${target}`);
    const previous = fs.readFileSync(target);
    if (next.equals(previous)) return;
    if (backupId) {
      const backup = checkedPath(pluginRoot, path.posix.join(BACKUP_ROOT_NAME, backupId, relative));
      log(`${dryRun ? "[dry-run] " : ""}备份文件: ${backup}`);
      if (!dryRun) {
        replaceFile(backup, previous, existingStat.mode);
      }
    }
  }
  if (!dryRun) {
    const writableMode = mode !== undefined ? (mode & 0o777) | 0o200 : undefined;
    replaceFile(target, next, writableMode ?? existingStat?.mode ?? 0o644);
  } else {
    log(`[dry-run] 写入文件: ${target}`);
  }
}

function collectDirectoryFiles(sourceDir, relativePrefix = "") {
  const entries = [];
  if (!fs.existsSync(sourceDir)) return entries;
  for (const entry of fs.readdirSync(sourceDir, { withFileTypes: true })) {
    const srcPath = path.join(sourceDir, entry.name);
    const relPath = relativePrefix ? path.posix.join(relativePrefix, entry.name) : entry.name;
    if (entry.isSymbolicLink()) {
      throw new Error(`Refusing symlink in source directory: ${srcPath}`);
    }
    if (entry.isDirectory()) {
      entries.push(...collectDirectoryFiles(srcPath, relPath));
    } else if (entry.isFile()) {
      entries.push({ srcPath, relPath, mode: fs.statSync(srcPath).mode & 0o777 });
    }
  }
  return entries;
}

function resolveAntigravitySkillPlan(sourceRoot) {
  const relocatedSkillNames = new Set(ANTIGRAVITY_RELOCATED_SKILL_OVERRIDES);
  const manifestPath = path.join(sourceRoot, "harness/manifest.json");
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    for (const skill of manifest.skills || []) {
      if (skill?.invocation === "explicit-only" && skill?.name) {
        relocatedSkillNames.add(skill.name);
      }
    }
  }
  const retiredCommandSkills = loadRetiredCommandSkills(sourceRoot);
  const exposedSkills = [];
  const skillsDir = path.join(sourceRoot, "skills");
  if (fs.existsSync(skillsDir)) {
    const entries = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory() || relocatedSkillNames.has(entry.name)) {
        continue;
      }
      const skillFile = path.join(skillsDir, entry.name, "SKILL.md");
      if (!fs.existsSync(skillFile)) continue;
      const { data } = parseFrontmatter(fs.readFileSync(skillFile, "utf8"));
      exposedSkills.push({
        name: String(data?.name || entry.name).trim(),
        description: String(data?.description || "").trim(),
        source: "skill",
      });
    }
  }
  return { relocatedSkillNames, retiredCommandSkills, exposedSkills };
}

function hasSymlinkParent(root, target) {
  let cursor = path.dirname(target);
  while (cursor.startsWith(`${root}${path.sep}`)) {
    if (lstatIfExists(cursor)?.isSymbolicLink()) return true;
    cursor = path.dirname(cursor);
  }
  return false;
}

function cleanupKnownSkillDir({ containerRoot, skillName, knownFiles, dryRun, log }) {
  const skillRoot = path.join(containerRoot, skillName);
  const rootStat = lstatIfExists(skillRoot);
  if (!rootStat) return;
  if (rootStat.isSymbolicLink()) {
    log(`保留符号链接旧技能目录: ${skillRoot}`);
    return;
  }
  if (!rootStat.isDirectory()) return;

  const directories = new Set([skillRoot]);
  for (const rel of knownFiles) {
    const target = path.join(skillRoot, rel);
    if (hasSymlinkParent(skillRoot, target)) {
      log(`保留经过符号链接的旧技能文件: ${target}`);
      continue;
    }
    let cursor = path.dirname(target);
    while (cursor.startsWith(`${skillRoot}${path.sep}`)) {
      directories.add(cursor);
      cursor = path.dirname(cursor);
    }
    const stat = lstatIfExists(target);
    if (!stat) continue;
    if (stat.isSymbolicLink() || !stat.isFile()) {
      log(`保留符号链接或非文件旧技能路径: ${target}`);
      continue;
    }
    log(`${dryRun ? "[dry-run] " : ""}清理已迁移技能文件: ${target}`);
    if (!dryRun) {
      if (process.platform === "win32" && !(stat.mode & 0o200)) {
        fs.chmodSync(target, stat.mode | 0o200);
      }
      fs.unlinkSync(target);
    }
  }

  if (!dryRun) {
    for (const dir of [...directories].sort((a, b) => b.length - a.length)) {
      if (dir !== skillRoot && hasSymlinkParent(skillRoot, dir)) continue;
      const dirStat = lstatIfExists(dir);
      if (
        dirStat &&
        !dirStat.isSymbolicLink() &&
        dirStat.isDirectory() &&
        fs.readdirSync(dir).length === 0
      ) {
        fs.rmdirSync(dir);
      }
    }
    if (lstatIfExists(skillRoot)) {
      log(`保留已迁移技能目录中的个人文件: ${skillRoot}`);
    }
  }
}

function cleanupRelocatedAntigravitySkills({
  pluginRoot,
  sourceRoot,
  relocatedSkillNames,
  retiredCommandSkills,
  dryRun,
  log,
}) {
  const skillsRoot = path.join(pluginRoot, "skills");
  const skillsRootStat = lstatIfExists(skillsRoot);
  if (skillsRootStat) {
    if (skillsRootStat.isSymbolicLink() || !skillsRootStat.isDirectory()) {
      log(`保留异常或符号链接 skills 目录: ${skillsRoot}`);
    } else {
      const cleanupMap = new Map();
      const addTargets = (name, files) => {
        if (!cleanupMap.has(name)) cleanupMap.set(name, new Set());
        const bucket = cleanupMap.get(name);
        for (const file of files) bucket.add(file);
      };
      for (const name of relocatedSkillNames) {
        const known = collectDirectoryFiles(path.join(sourceRoot, "skills", name)).map((item) => item.relPath);
        addTargets(name, known.length > 0 ? known : ["SKILL.md"]);
      }
      for (const name of retiredCommandSkills) {
        addTargets(name, ["SKILL.md"]);
      }

      for (const [skillName, knownFiles] of cleanupMap) {
        cleanupKnownSkillDir({ containerRoot: skillsRoot, skillName, knownFiles, dryRun, log });
      }
    }
  }

  const refsDir = path.join(pluginRoot, "references");
  const refsStat = lstatIfExists(refsDir);
  if (!refsStat || refsStat.isSymbolicLink() || !refsStat.isDirectory()) return;
  const relocatedSkillsRoot = path.join(refsDir, "skills");
  const relocatedRootStat = lstatIfExists(relocatedSkillsRoot);
  if (!relocatedRootStat || relocatedRootStat.isSymbolicLink() || !relocatedRootStat.isDirectory()) {
    return;
  }
  for (const name of ANTIGRAVITY_RESTORED_FROM_REFERENCES_SKILLS) {
    if (relocatedSkillNames.has(name)) continue;
    const known = collectDirectoryFiles(path.join(sourceRoot, "skills", name)).map((item) => item.relPath);
    cleanupKnownSkillDir({
      containerRoot: relocatedSkillsRoot,
      skillName: name,
      knownFiles: known.length > 0 ? known : ["SKILL.md"],
      dryRun,
      log,
    });
  }
}

function runRetiredSkillCleanup(sourceRoot, pluginRoot, dryRun, log) {
  const script = path.join(sourceRoot, "scripts/cleanup-retired-skills.js");
  const args = [script, pluginRoot];
  if (dryRun) args.push("--dry-run");
  const result = spawnSync(process.execPath, args, { encoding: "utf8" });
  if (result.error) throw result.error;
  if (result.stdout) {
    for (const line of result.stdout.trimEnd().split(/\r?\n/)) {
      if (line) log(line);
    }
  }
  if (result.status !== 0) {
    throw new Error(result.stderr?.trim() || `Retired skill cleanup exited ${result.status}`);
  }
}

function installAntigravity({
  sourceRoot,
  homeDir,
  backupId = defaultBackupId(),
  dryRun = false,
  log = console.log,
}) {
  const pluginRoot = assertNoSymlinkAncestors(homeDir);
  log(`${dryRun ? "[dry-run] " : ""}Installing Antigravity plugin to ${pluginRoot}`);

  const { relocatedSkillNames, retiredCommandSkills, exposedSkills } = resolveAntigravitySkillPlan(sourceRoot);
  const activeSkillNames = exposedSkills.map((skill) => skill.name);
  const managedRules = [
    ...new Set([
      ...ANTIGRAVITY_MANAGED_RULES,
      ...collectDirectoryFiles(path.join(sourceRoot, "rules"))
        .map((item) => item.relPath)
        .filter((relPath) => relPath.endsWith(".md")),
    ]),
  ];
  const managedReferences = [
    ...new Set([
      ...ANTIGRAVITY_MANAGED_REFERENCES,
      ...collectDirectoryFiles(path.join(sourceRoot, "references"))
        .map((item) => item.relPath)
        .filter((relPath) => relPath.endsWith(".md")),
    ]),
  ];
  const refFiles = collectDirectoryFiles(path.join(sourceRoot, "references"), "references");
  const skillFiles = collectDirectoryFiles(path.join(sourceRoot, "skills"), "skills")
    .filter((item) => item.relPath !== "skills/README.md")
    .map((item) => {
      const skillName = item.relPath.split("/")[1];
      if (!relocatedSkillNames.has(skillName)) return item;
      return { ...item, relPath: path.posix.join("references", item.relPath) };
    });
  const learningFiles = collectDirectoryFiles(
    path.join(sourceRoot, "scripts/learning"),
    "scripts/learning",
  );
  const hookFiles = [
    "hooks/check-edited-file.js",
    "hooks/runtime/post-edit.js",
    "hooks/commit-quality.js",
    "hooks/runtime/hook-flags.js",
    "hooks/runtime/bun.js",
    "hooks/runtime/bunfig.toml",
    "hooks/runtime/antigravity-pre-tool.js",
  ].map((relPath) => {
    const srcPath = path.join(sourceRoot, relPath);
    return { srcPath, relPath, mode: fs.statSync(srcPath).mode & 0o777 };
  });

  const pluginIcon = resolvePluginIcon(sourceRoot);

  const managedPaths = [
    BACKUP_ROOT_NAME,
    "plugin.json",
    ...(pluginIcon ? [PLUGIN_LOGO_REL] : []),
    "hooks.json",
    "rules/AGENTS.md",
    "harness/manifest.json",
    ...refFiles.map((item) => item.relPath),
    ...skillFiles.map((item) => item.relPath),
    ...learningFiles.map((item) => item.relPath),
    ...hookFiles.map((item) => item.relPath),
  ];

  // Validate every target before the first write; checkedPath refuses symlinks.
  for (const relative of managedPaths) {
    checkedPath(pluginRoot, relative);
  }
  validateRuleTargets({ sourceRoot, installRoot: pluginRoot, host: "antigravity" });

  validateBackupId(backupId);
  if (!dryRun) {
    fs.mkdirSync(pluginRoot, { recursive: true });
  }

  writeManagedFile({
    pluginRoot,
    relative: "plugin.json",
    content: buildPluginManifest(sourceRoot),
    backupId,
    dryRun,
    log,
  });
  if (pluginIcon) {
    writeManagedFile({
      pluginRoot,
      relative: PLUGIN_LOGO_REL,
      content: fs.readFileSync(pluginIcon.srcPath),
      mode: pluginIcon.mode,
      backupId,
      dryRun,
      log,
    });
  }
  writeManagedFile({
    pluginRoot,
    relative: "hooks.json",
    content: buildHooksConfig(),
    backupId,
    dryRun,
    log,
  });
  writeManagedFile({
    pluginRoot,
    relative: "rules/AGENTS.md",
    content: tailorAntigravityAgents(fs.readFileSync(path.join(sourceRoot, "AGENTS.md"), "utf8")),
    backupId,
    dryRun,
    log,
  });
  writeManagedFile({
    pluginRoot,
    relative: "harness/manifest.json",
    content: fs.readFileSync(path.join(sourceRoot, "harness/manifest.json")),
    dryRun,
    log,
  });

  const transformForHost = (relative, text) =>
    rewriteAntigravityReferences(text, {
      relocatedSkillNames,
      activeSkillNames,
      managedRules,
      managedReferences,
      rewriteTopRefs:
        !relative.startsWith("skills/") && !relative.startsWith("references/skills/"),
    });

  for (const item of [...refFiles, ...skillFiles, ...learningFiles, ...hookFiles]) {
    let content = fs.readFileSync(item.srcPath);
    if (
      (item.relPath.startsWith("skills/") || item.relPath.startsWith("references/")) &&
      item.relPath.endsWith(".md")
    ) {
      content = transformForHost(item.relPath, content.toString("utf8"));
    } else if (
      item.relPath.startsWith("references/skills/") &&
      /\.(?:c|m)?js$/.test(item.relPath)
    ) {
      content = rewriteRelocatedSkillScript(content.toString("utf8"));
    }
    writeManagedFile({
      pluginRoot,
      relative: item.relPath,
      content,
      mode: item.mode,
      dryRun,
      log,
    });
  }

  installRules({
    sourceRoot,
    installRoot: pluginRoot,
    host: "antigravity",
    backupId,
    dryRun,
    log,
    transformContent: transformForHost,
  });

  cleanupRelocatedAntigravitySkills({
    pluginRoot,
    sourceRoot,
    relocatedSkillNames,
    retiredCommandSkills,
    dryRun,
    log,
  });
  runRetiredSkillCleanup(sourceRoot, pluginRoot, dryRun, log);
  finalizeBackups({ installRoot: pluginRoot, dryRun, log });

  const legacyAgents = path.join(path.resolve(homeDir), ".gemini/AGENTS.md");
  if (lstatIfExists(legacyAgents)) {
    log(`提示: 检测到 ${legacyAgents}，若为旧版配置可能与插件 rules/AGENTS.md 冲突；请按需手动备份后移除。`);
  }

  return pluginRoot;
}

module.exports = {
  PLUGIN_SUBPATH,
  installAntigravity,
  parseFrontmatter,
  resolveAntigravitySkillPlan,
};

function parseCli(argv) {
  let dryRun = false;
  let backupId;
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--backup-id") {
      backupId = validateBackupId(argv[++i]);
    } else if (arg.startsWith("-")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      positional.push(arg);
    }
  }
  return { dryRun, backupId, positional };
}

if (require.main === module) {
  try {
    const { dryRun, backupId, positional } = parseCli(process.argv.slice(2));
    if (positional.length !== 1 || !positional[0]) {
      throw new Error("Usage: install-antigravity.js <home-dir> [--backup-id <id>] [--dry-run]");
    }
    installAntigravity({
      sourceRoot: path.resolve(__dirname, ".."),
      homeDir: positional[0],
      backupId: backupId || defaultBackupId(),
      dryRun,
    });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
