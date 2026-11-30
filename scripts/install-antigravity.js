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
const ANTIGRAVITY_SKIP_COMMAND_SKILLS = new Set(["to-spec"]);
const ANTIGRAVITY_RELOCATED_SKILL_OVERRIDES = new Set(["continuous-learning-v2"]);
const PLUGIN_ICON_SOURCE = ".codex-plugin/icon.png";
const PLUGIN_LOGO_REL = "assets/logo.png";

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
  return (
    JSON.stringify(
      {
        "cew-commit-quality": {
          PreToolUse: [
            {
              matcher: "run_command",
              hooks: [
                {
                  type: "command",
                  command: "node ./hooks/runtime/antigravity-pre-tool.js",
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

function rewriteAntigravityReferences(
  relative,
  text,
  relocatedSkillNames = [...ANTIGRAVITY_RELOCATED_SKILL_OVERRIDES, "implement"],
) {
  let updated = text
    .replace(
      /`commands\/(pr|verify|learn)\.md`/g,
      (_, cmd) => `\`${PLUGIN_HOME_REF}/skills/${cmd}/SKILL.md\``,
    )
    .replace(
      /`commands\/to-spec\.md`/g,
      `\`${PLUGIN_HOME_REF}/skills/spec-gate/SKILL.md\``,
    )
    .replace(
      /`commands\/code-review\.md`/g,
      `\`${PLUGIN_HOME_REF}/skills/code-review/SKILL.md\``,
    );
  const relocatedAlternation = [...new Set(relocatedSkillNames)].map(escapeRegExp).join("|");
  if (relocatedAlternation) {
    const relocatedPattern = new RegExp(
      `(?<![A-Za-z0-9_./-])skills\\/(${relocatedAlternation})\\/([A-Za-z0-9_/-]+(?:\\.[A-Za-z0-9_-]+)*)`,
      "g",
    );
    updated = updated.replace(
      relocatedPattern,
      (_, skill, rest) => `${PLUGIN_HOME_REF}/references/skills/${skill}/${rest}`,
    );
  }
  if (relative === "references/skills/continuous-learning-v2/SKILL.md") {
    updated = updated.replace(/`commands\/`/g, `\`${PLUGIN_HOME_REF}/skills/learn/SKILL.md\``);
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

function buildCommandSkills(
  sourceRoot,
  skippedCommandSkills = ANTIGRAVITY_SKIP_COMMAND_SKILLS,
  relocatedSkillNames = [...ANTIGRAVITY_RELOCATED_SKILL_OVERRIDES, "implement"],
) {
  const commandsDir = path.join(sourceRoot, "commands");
  if (!fs.existsSync(commandsDir)) return [];
  const generated = [];
  const entries = fs
    .readdirSync(commandsDir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue;
    const cmdName = entry.name.slice(0, -3);
    if (skippedCommandSkills.has(cmdName)) continue;
    if (fs.existsSync(path.join(sourceRoot, "skills", cmdName, "SKILL.md"))) {
      continue;
    }
    const raw = fs.readFileSync(path.join(commandsDir, entry.name), "utf8");
    const { data, body } = parseFrontmatter(raw);
    if (!data || typeof data.description !== "string" || !data.description.trim()) {
      throw new Error(`commands/${entry.name} missing frontmatter description`);
    }
    const relative = path.posix.join("skills", cmdName, "SKILL.md");
    const updatedBody = rewriteAntigravityReferences(
      relative,
      body.replace(/\$ARGUMENTS/g, "用户本次请求的内容和参数").replace(/^\n+/, ""),
      relocatedSkillNames,
    );
    const description = data.description.trim();
    const content = `---\nname: ${cmdName}\ndescription: ${JSON.stringify(description)}\n---\n\n${updatedBody}`;
    generated.push({ name: cmdName, description, relative, content });
  }
  return generated;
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
  const skippedCommandSkills = new Set(ANTIGRAVITY_SKIP_COMMAND_SKILLS);
  const exposedSkills = [];
  const skillsDir = path.join(sourceRoot, "skills");
  if (fs.existsSync(skillsDir)) {
    const entries = fs
      .readdirSync(skillsDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === "learn" || relocatedSkillNames.has(entry.name)) {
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
  for (const cmdSkill of buildCommandSkills(sourceRoot, skippedCommandSkills, relocatedSkillNames)) {
    exposedSkills.push({
      name: cmdSkill.name,
      description: cmdSkill.description,
      source: "command",
    });
  }
  return { relocatedSkillNames, skippedCommandSkills, exposedSkills };
}

function hasSymlinkParent(root, target) {
  let cursor = path.dirname(target);
  while (cursor.startsWith(`${root}${path.sep}`)) {
    if (lstatIfExists(cursor)?.isSymbolicLink()) return true;
    cursor = path.dirname(cursor);
  }
  return false;
}

function cleanupRelocatedAntigravitySkills({
  pluginRoot,
  sourceRoot,
  relocatedSkillNames,
  skippedCommandSkills,
  dryRun,
  log,
}) {
  const skillsRoot = path.join(pluginRoot, "skills");
  const skillsRootStat = lstatIfExists(skillsRoot);
  if (!skillsRootStat) return;
  if (skillsRootStat.isSymbolicLink() || !skillsRootStat.isDirectory()) {
    log(`保留异常或符号链接 skills 目录: ${skillsRoot}`);
    return;
  }

  const cleanupTargets = [];
  for (const name of relocatedSkillNames) {
    const known = collectDirectoryFiles(path.join(sourceRoot, "skills", name)).map((item) => item.relPath);
    cleanupTargets.push([name, known.length > 0 ? known : ["SKILL.md"]]);
  }
  for (const name of skippedCommandSkills) {
    cleanupTargets.push([name, ["SKILL.md"]]);
  }

  for (const [skillName, knownFiles] of cleanupTargets) {
    const skillRoot = path.join(skillsRoot, skillName);
    const rootStat = lstatIfExists(skillRoot);
    if (!rootStat) continue;
    if (rootStat.isSymbolicLink()) {
      log(`保留符号链接旧技能目录: ${skillRoot}`);
      continue;
    }
    if (!rootStat.isDirectory()) continue;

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

  const { relocatedSkillNames, skippedCommandSkills } = resolveAntigravitySkillPlan(sourceRoot);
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
    "hooks/commit-quality.js",
    "hooks/runtime/hook-flags.js",
    "hooks/runtime/antigravity-pre-tool.js",
  ].map((relPath) => {
    const srcPath = path.join(sourceRoot, relPath);
    return { srcPath, relPath, mode: fs.statSync(srcPath).mode & 0o777 };
  });
  const commandSkills = buildCommandSkills(
    sourceRoot,
    skippedCommandSkills,
    relocatedSkillNames,
  );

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
    ...commandSkills.map((item) => item.relative),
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
    rewriteAntigravityReferences(relative, text, relocatedSkillNames);

  for (const item of [...refFiles, ...skillFiles, ...learningFiles, ...hookFiles]) {
    let content = fs.readFileSync(item.srcPath);
    if (
      (item.relPath.startsWith("skills/") || item.relPath.startsWith("references/skills/")) &&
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
  for (const item of commandSkills) {
    writeManagedFile({
      pluginRoot,
      relative: item.relative,
      content: item.content,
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
    skippedCommandSkills,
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
