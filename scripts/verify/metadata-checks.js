"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const YAML = require("yaml");

let root;
let rel;
let exists;
let read;
let fail;
let requireTokens;

const PACKAGE_ONLY_PATHS = [
  "scripts/install.sh",
  "scripts/install.ps1",
  "scripts/install-rules.js",
  "scripts/install-antigravity.js",
  "scripts/legacy-common-rule-hashes.json",
  "scripts/retired-commands.json",
  "scripts/eval-scenarios.js",
  "scripts/verify-harness.js",
  "scripts/verify/core.js",
  "scripts/verify/metadata-checks.js",
  "scripts/verify/repository-checks.js",
  "scripts/verify/runtime-checks.js",
  "scripts/verify/workflow-checks.js",
  "scripts/verify/scenario-checks.js",
  "scripts/verify/scenario-checks.test.js",
  "scripts/verify/engineering-checks.test.js",
  "scripts/verify/skill-manifest-checks.js",
  "scripts/verify/skill-manifest-checks.test.js",
  "scripts/verify/skill-invocation.test.js",
  "scripts/verify/install-rules.test.js",
  "scripts/verify/learning.test.js",
  "scripts/verify/plugin-distribution.test.js",
  "scripts/verify/commit-quality.test.js",
  "scripts/verify/check-edited-file.test.js",
];

function bindContext(context) {
  ({ root, rel, exists, read, fail, requireTokens } = context);
}

function checkRetiredCommands() {
  if (exists("commands")) {
    fail("retired commands/ directory should be removed");
  }

  if (!exists("scripts/retired-commands.json")) {
    fail("scripts/retired-commands.json is missing");
  } else {
    let manifest;
    try {
      manifest = JSON.parse(read("scripts/retired-commands.json"));
    } catch (error) {
      fail(`scripts/retired-commands.json is invalid JSON: ${error.message}`);
      manifest = null;
    }
    if (
      manifest &&
      (manifest.version !== 1 ||
        !Array.isArray(manifest.retired_commands) ||
        !Array.isArray(manifest.antigravity_retired_command_skills))
    ) {
      fail("scripts/retired-commands.json has invalid schema");
    } else if (manifest) {
      for (const cmd of manifest.retired_commands) {
        if (typeof cmd !== "string" || !/^[a-z0-9-]+\.md$/.test(cmd)) {
          fail(`invalid retired_commands entry in scripts/retired-commands.json: ${cmd}`);
        }
      }
      for (const expected of ["code-review.md", "learn.md", "pr.md", "to-spec.md", "verify.md"]) {
        if (!manifest.retired_commands.includes(expected)) {
          fail(`scripts/retired-commands.json missing retired command: ${expected}`);
        }
      }
      for (const name of manifest.antigravity_retired_command_skills) {
        if (typeof name !== "string" || !/^[a-z0-9-]+$/.test(name)) {
          fail(`invalid antigravity_retired_command_skills entry: ${name}`);
          continue;
        }
        if (name === "pr") {
          fail("scripts/retired-commands.json must not retire active Antigravity skill pr");
        }
        if (!manifest.retired_commands.includes(`${name}.md`)) {
          fail(`antigravity_retired_command_skills entry ${name} is missing ${name}.md in retired_commands`);
        }
      }
    }
  }

  requireTokens("skills/continuous-learning-v2/references/learn-operations.md", [
    "## `eval`",
    "## `status`",
    "## `projects`",
    "## `promote`",
    "## `prune`",
    "## `evolve`",
    "scripts/learning/review-confidence.js",
    "scripts/learning/projects.js",
    "scripts/learning/promote.js",
  ]);

  requireTokens("skills/continuous-learning-v2/SKILL.md", [
    "references/learn-operations.md",
  ]);

  requireTokens("skills/pr/SKILL.md", [
    "rules/05-git-workflow.md",
    "rules/common/testing.md",
    "skills/code-review/SKILL.md",
  ]);
}

function checkReadmeTreePaths() {
  if (!exists("README.md")) return;

  const body = read("README.md");
  const treeMatch = body.match(/## Repository structure[\s\S]*?```([\s\S]*?)```/);
  if (!treeMatch) {
    fail("README.md should include a directory tree under ## Repository structure");
    return;
  }

  const ignored = new Set([
    "claude-everything-Workflow",
  ]);
  const stack = [];

  for (const rawLine of treeMatch[1].split(/\r?\n/)) {
    const markerIndex = rawLine.search(/[├└]──/);
    if (markerIndex < 0) continue;

    const match = rawLine.match(/[├└]──\s+([^#\s]+)/);
    if (!match) continue;

    const normalized = match[1].replace(/\/$/, "");
    if (!normalized || ignored.has(normalized)) continue;

    const depth = Math.floor(markerIndex / 4);
    stack[depth] = normalized;
    stack.length = depth + 1;

    const pathInTree = stack.join("/").replace(/\\/g, "/");
    if (ignored.has(pathInTree)) continue;
    if (!exists(".git") && !exists(".github") &&
      (pathInTree === ".github" || pathInTree.startsWith(".github/"))) continue;

    if (!exists(pathInTree)) {
      fail(`README directory tree lists missing path: ${pathInTree}`);
    }
  }
}

function quotedPackageOnlyPaths(source, bodyPattern) {
  const body = source.match(bodyPattern)?.[1] ?? "";
  return [...body.matchAll(/"([^"]+)"/g)].map((match) =>
    match[1].replaceAll("\\", "/"),
  );
}

function checkPackageOnlyLists(ps, sh) {
  const psPaths = quotedPackageOnlyPaths(
    ps,
    /\$packageOnlyFiles = @\(([\s\S]*?)\r?\n\s*\)/,
  );
  const shPaths = quotedPackageOnlyPaths(
    sh,
    /remove_package_only_paths\(\) \{[\s\S]*?for file in \\\r?\n([\s\S]*?)\r?\n\s*do/,
  );
  const expected = JSON.stringify(PACKAGE_ONLY_PATHS);
  if (JSON.stringify(psPaths) !== expected) {
    fail(`scripts/install.ps1 package-only list mismatch: ${psPaths.join(", ")}`);
  }
  if (JSON.stringify(shPaths) !== expected) {
    fail(`scripts/install.sh package-only list mismatch: ${shPaths.join(", ")}`);
  }
}

function checkInstallerSurface(ps, sh) {
  const sharedDirs = [
    "scripts",
    "hooks",
    "skills",
    "references",
    "harness",
  ];
  for (const dir of sharedDirs) {
    if (!ps.includes(`"${dir}"`)) {
      fail(`scripts/install.ps1 shared dirs should include ${dir}`);
    }
    if (!sh.includes(`copy_dir ${dir} "$dest"`)) {
      fail(`scripts/install.sh shared dirs should include ${dir}`);
    }
  }
  if (sh.includes('copy_dir commands "$dest"') || /\$dirs\s*=\s*@\([^)]*"commands"/s.test(ps)) {
    fail("installers must not copy retired commands directory");
  }
  for (const host of ["claude-code", "codex"]) {
    if (!ps.includes(`Install-WorkflowRules -Destination $dest -HostName "${host}"`) ||
        !sh.includes(`install_workflow_rules ${host} "$dest"`)) {
      fail(`installers must route ${host} rules through the host adapter`);
    }
  }
  const antigravityInstaller = exists("scripts/install-antigravity.js")
    ? read("scripts/install-antigravity.js")
    : "";
  if (!antigravityInstaller.includes('host: "antigravity"')) {
    fail('scripts/install-antigravity.js must route rules through host: "antigravity"');
  }
  if (antigravityInstaller.includes("settings.json")) {
    fail("scripts/install-antigravity.js should not install Claude Code settings.json");
  }
  if (sh.includes('copy_dir rules "$dest"') || /\$dirs\s*=\s*@\([^)]*"rules"/s.test(ps)) {
    fail("installers must not copy cold common rules into the shared automatic rules directory");
  }
  if (ps.includes('"homunculus"')) {
    fail("scripts/install.ps1 should not install removed homunculus directory");
  }
  if (sh.includes('copy_dir homunculus "$dest"')) {
    fail("scripts/install.sh should not install removed homunculus directory");
  }
  if (/^\s*"agents",?$/m.test(ps)) {
    fail("scripts/install.ps1 should not install retired agents directory");
  }
  if (sh.includes('copy_dir agents "$dest"')) {
    fail("scripts/install.sh should not install retired agents directory");
  }
  if (!sh.includes("retired-commands.json") || !sh.includes("load_retired_commands")) {
    fail("scripts/install.sh should load retired commands from scripts/retired-commands.json");
  }
  if (!ps.includes("retired-commands.json") || !ps.includes("ConvertFrom-Json")) {
    fail("scripts/install.ps1 should load retired commands from scripts/retired-commands.json");
  }
  if (!antigravityInstaller.includes("retired-commands.json")) {
    fail("scripts/install-antigravity.js should load retired command skills from scripts/retired-commands.json");
  }
  const psCodexBody = ps.match(/function Install-CodexWorkflow \{[\s\S]*?\n\}/);
  if (psCodexBody && psCodexBody[0].includes("settings.json")) {
    fail("Install-CodexWorkflow should not install Claude Code settings.json");
  }
  const shCodexBody = sh.match(/install_codex\(\) \{[\s\S]*?\n\}/);
  if (shCodexBody && shCodexBody[0].includes("settings.json")) {
    fail("install_codex should not install Claude Code settings.json");
  }
}

function checkInstallRuntimePolicy() {

  requireTokens("scripts/install.ps1", [
    "Copy-ClaudeSettings",
    "Install-CodexWorkflow",
    "Install-AntigravityWorkflow",
    "Install-WorkflowRules",
    "Remove-PackageOnlyPaths",
    "scripts\\install.ps1",
    "scripts\\install-antigravity.js",
    "scripts\\verify-harness.js",
    "scripts\\verify",
    "scripts\\verify\\scenario-checks.js",
    "scripts\\verify\\scenario-checks.test.js",
  ]);
  requireTokens("scripts/install.sh", [
    "copy_claude_settings",
    "install_codex()",
    "install_antigravity()",
    "install_workflow_rules",
    "remove_package_only_paths",
    "scripts/install.sh",
    "scripts/install-antigravity.js",
    "scripts/verify-harness.js",
    "scripts/verify",
    "scripts/verify/scenario-checks.js",
    "scripts/verify/scenario-checks.test.js",
  ]);
  requireTokens("scripts/install-rules.js", [
    "renderHostAgents",
  ]);
  requireTokens("scripts/install-antigravity.js", [
    "installRules",
    "renderHostAgents",
    "finalizeBackups",
    "cleanup-retired-skills.js",
  ]);
  requireTokens("bin/claude-everything-workflow.js", [
    "--antigravity-only",
    "-AntigravityOnly",
  ]);

  const ps = read("scripts/install.ps1");
  const sh = read("scripts/install.sh");
  checkPackageOnlyLists(ps, sh);
  checkInstallerSurface(ps, sh);
}

function checkHookConfigReferences() {
  if (!exists("settings.json")) {
    fail("settings.json is missing");
    return;
  }

  const settings = JSON.parse(read("settings.json"));
  const commands = [];

  function collect(value) {
    if (!value) return;
    if (Array.isArray(value)) {
      value.forEach(collect);
      return;
    }
    if (typeof value !== "object") return;
    if (typeof value.command === "string") {
      commands.push(value.command);
    }
    Object.values(value).forEach(collect);
  }

  collect(settings.hooks);

  const LEGACY_HOOK_PATTERNS = [
    "scripts/hooks/run-with-flags.js",
    "scripts/hooks/commit-quality.js",
    "scripts/hooks/session-start.js",
    "scripts/hooks/session-end.js",
    "scripts/lib/hook-flags.js",
    "hooks/observe.js",
    "hooks/review-confidence.js",
    "hooks/session-start.js",
    "hooks/session-end.js",
    "hooks/evaluate-session.js",
    "hooks/pre-compact.js",
    "hooks/runtime/session-utils.js",
  ];

  for (const command of commands) {
    if (command.includes("$HOME/.codex")) {
      fail("settings.json should not point hooks at ~/.codex");
    }
    for (const legacy of LEGACY_HOOK_PATTERNS) {
      if (command.includes(legacy)) {
        fail(`settings.json contains legacy hook path: ${legacy}`);
      }
    }
    const matches = [...command.matchAll(/\$HOME\/\.claude\/([^" ]+)/g)];
    for (const match of matches) {
      const referenced = match[1];
      if (!exists(referenced)) {
        fail(`settings.json references missing hook path: ${referenced}`);
      }
    }
  }

  requireTokens("scripts/merge-claude-settings.cjs", [
    "LEGACY_HOOK_PATTERNS",
    "mergeSettings",
  ]);

  for (const installer of ["scripts/install.sh", "scripts/install.ps1"]) {
    if (!exists(installer)) continue;
    const body = read(installer);
    if (!body.includes("merge-claude-settings.cjs")) {
      fail(`${installer} should invoke the shared Claude settings merger`);
    }
  }
}

function runCommand(command, args, { allowFailure = false, ...options } = {}) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    timeout: 30000,
    ...options,
  });
  if (result.error) throw result.error;
  if (!allowFailure && result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed:\n${result.stdout}${result.stderr}`,
    );
  }
  return result;
}

function releaseScenario({ exactPublished = false, publishFails = false, lookupFails = false, tagAt }) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cew-release-"));
  const repository = path.join(tempRoot, "repository");
  const remote = path.join(tempRoot, "remote.git");
  const npmLog = path.join(tempRoot, "npm-calls.jsonl");
  const isolatedGitEnvironment = {
    ...process.env,
    GIT_CONFIG_GLOBAL: os.devNull,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
    XDG_CONFIG_HOME: path.join(tempRoot, "xdg-config"),
  };
  const git = (args, options = {}) => runCommand("git", args, {
    env: isolatedGitEnvironment,
    ...options,
  });

  try {
    fs.mkdirSync(repository);
    git(["init", "--bare", remote]);
    git(["init", repository]);
    git(["-C", repository, "config", "user.name", "Release Test"]);
    git(["-C", repository, "config", "user.email", "release@example.com"]);
    fs.writeFileSync(
      path.join(repository, "package.json"),
      JSON.stringify({ name: "claude-everything-workflow", version: "0.2.2" }),
    );
    git(["-C", repository, "add", "package.json"]);
    git(["-C", repository, "commit", "-m", "initial"]);
    const firstCommit = git(["-C", repository, "rev-parse", "HEAD"]).stdout.trim();
    fs.writeFileSync(path.join(repository, "release.txt"), "current\n");
    git(["-C", repository, "add", "release.txt"]);
    git(["-C", repository, "commit", "-m", "current"]);
    const currentCommit = git(["-C", repository, "rev-parse", "HEAD"]).stdout.trim();
    git(["-C", repository, "remote", "add", "origin", remote]);

    let taggedCommit = "";
    if (tagAt) {
      taggedCommit = tagAt === "current" ? currentCommit : firstCommit;
      if (tagAt === "unrelated") {
        taggedCommit = git([
          "-C", repository, "commit-tree", `${currentCommit}^{tree}`, "-m", "unrelated release",
        ]).stdout.trim();
      }
      git(["-C", repository, "tag", "-a", "v0.2.2", taggedCommit, "-m", "test tag"]);
      git(["-C", repository, "push", "origin", "v0.2.2"]);
    }

    const npmStub = path.join(tempRoot, "npm-stub.js");
    fs.writeFileSync(
      npmStub,
      `const fs = require("fs");
const args = process.argv.slice(2);
fs.appendFileSync(process.env.NPM_CALL_LOG, JSON.stringify(args) + "\\n");
if (args[0] === "view" && args[1].includes("@0.2.2")) {
  if (process.env.LOOKUP_FAILS === "true") {
    process.stderr.write("npm error code E503\\n");
    process.exit(1);
  }
  if (process.env.EXACT_PUBLISHED === "true") {
    process.stdout.write("0.2.2\\n");
    process.exit(0);
  }
  process.stderr.write("npm error code E404\\n");
  process.exit(1);
}
if (args[0] === "view") {
  process.stdout.write("0.1.9\\n");
  process.exit(0);
}
if (args[0] === "publish") {
  if (process.env.PUBLISH_FAILS === "true") {
    process.stderr.write("publish failed\\n");
    process.exit(1);
  }
  process.exit(0);
}
process.stderr.write("unexpected npm invocation: " + args.join(" ") + "\\n");
process.exit(2);
`,
    );

    const result = runCommand(
      process.execPath,
      [path.join(root, ".github/scripts/publish-release.js")],
      {
        allowFailure: true,
        cwd: repository,
        env: {
          ...isolatedGitEnvironment,
          CEW_NPM_CLI: npmStub,
          EXACT_PUBLISHED: String(exactPublished),
          GITHUB_SHA: currentCommit,
          NPM_CALL_LOG: npmLog,
          PUBLISH_FAILS: String(publishFails),
          LOOKUP_FAILS: String(lookupFails),
        },
      },
    );
    const calls = fs.existsSync(npmLog)
      ? fs.readFileSync(npmLog, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
      : [];
    const localTag = git(
      ["-C", repository, "rev-list", "-n", "1", "v0.2.2"],
      { allowFailure: true },
    );
    const remoteTag = git(
      ["--git-dir", remote, "rev-list", "-n", "1", "v0.2.2"],
      { allowFailure: true },
    );

    return {
      calls,
      currentCommit,
      firstCommit,
      taggedCommit,
      localTag: localTag.status === 0 ? localTag.stdout.trim() : "",
      remoteTag: remoteTag.status === 0 ? remoteTag.stdout.trim() : "",
      result,
    };
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function checkReleaseRecoveryBehavior() {
  if (!exists(".github/scripts/publish-release.js")) {
    fail("release workflow must use an executable publish-release script");
    return;
  }

  const firstPublish = releaseScenario({});
  if (
    firstPublish.result.status !== 0 ||
    !firstPublish.calls.some(([command]) => command === "publish") ||
    firstPublish.remoteTag !== firstPublish.currentCommit
  ) {
    fail("release script must publish an absent version before creating its tag");
  }

  const failedPublish = releaseScenario({ publishFails: true });
  if (
    failedPublish.result.status === 0 ||
    failedPublish.localTag ||
    failedPublish.remoteTag
  ) {
    fail("release script must not create a tag when npm publish fails");
  }

  const publishedWithoutTag = releaseScenario({ exactPublished: true });
  if (
    publishedWithoutTag.result.status !== 0 ||
    publishedWithoutTag.calls.some(([command]) => command === "publish") ||
    publishedWithoutTag.remoteTag !== publishedWithoutTag.currentCommit
  ) {
    fail("release script must recreate a missing tag for an already published version");
  }

  const taggedWithoutPublish = releaseScenario({ tagAt: "current" });
  if (
    taggedWithoutPublish.result.status !== 0 ||
    !taggedWithoutPublish.calls.some(([command]) => command === "publish") ||
    taggedWithoutPublish.remoteTag !== taggedWithoutPublish.currentCommit
  ) {
    fail("release script must publish when the correct tag already exists");
  }

  const publishedBeforeCurrent = releaseScenario({ exactPublished: true, tagAt: "previous" });
  if (
    publishedBeforeCurrent.result.status !== 0 ||
    publishedBeforeCurrent.calls.some(([command]) => command === "publish") ||
    publishedBeforeCurrent.localTag !== publishedBeforeCurrent.firstCommit ||
    publishedBeforeCurrent.remoteTag !== publishedBeforeCurrent.firstCommit
  ) {
    fail("release script must skip a published version tagged at an ancestor without moving its tag");
  }

  const mismatchedTag = releaseScenario({ tagAt: "previous" });
  if (
    mismatchedTag.result.status === 0 ||
    mismatchedTag.calls.some(([command]) => command === "publish") ||
    mismatchedTag.remoteTag !== mismatchedTag.firstCommit
  ) {
    fail("release script must reject a tag that points to another commit");
  }

  const alreadyReleased = releaseScenario({ exactPublished: true, tagAt: "current" });
  if (
    alreadyReleased.result.status !== 0 ||
    alreadyReleased.calls.some(([command]) => command === "publish") ||
    alreadyReleased.localTag !== alreadyReleased.currentCommit ||
    alreadyReleased.remoteTag !== alreadyReleased.currentCommit
  ) {
    fail("release script must keep a completed release unchanged on retry");
  }

  const unrelatedTag = releaseScenario({ exactPublished: true, tagAt: "unrelated" });
  if (
    unrelatedTag.result.status === 0 ||
    unrelatedTag.calls.some(([command]) => command === "publish") ||
    unrelatedTag.localTag !== unrelatedTag.taggedCommit ||
    unrelatedTag.remoteTag !== unrelatedTag.taggedCommit
  ) {
    fail("release script must reject a published version tagged outside the current history");
  }

  const failedLookup = releaseScenario({ exactPublished: true, lookupFails: true, tagAt: "previous" });
  if (
    failedLookup.result.status === 0 ||
    !failedLookup.result.stderr.includes("E503") ||
    failedLookup.calls.some(([command]) => command === "publish") ||
    failedLookup.localTag !== failedLookup.firstCommit ||
    failedLookup.remoteTag !== failedLookup.firstCommit
  ) {
    fail("release script must fail a registry lookup error without publishing or moving its tag");
  }
}

function checkOfflineReplay(ci) {
  const workflow = YAML.parse(ci);
  const job = workflow?.jobs?.verify;
  const required = (entry) => entry && !Object.hasOwn(entry, "if") && !entry["continue-on-error"];
  const step = job?.steps?.find((item) => item.run === "npm run test:behavior");
  if (!Object.hasOwn(workflow?.on ?? {}, "pull_request") || !required(job) || !required(step) ||
      step.env?.npm_config_offline !== "true") {
    fail("PR verification must run npm run test:behavior offline as a required step");
  }
}

function checkGitHubWorkflows() {
  // npm packages omit repository-only CI files; a checkout must still retain them.
  if (!exists(".github/workflows/ci.yml")) {
    if (exists(".git") || exists(".github")) {
      fail("repository CI is missing: .github/workflows/ci.yml");
    }
    return;
  }
  const ci = read(".github/workflows/ci.yml");
  checkOfflineReplay(ci);

  requireTokens(".github/workflows/ci.yml", [
    "pull_request",
    "workflow_dispatch:",
    "npm run verify",
    "npm run pack:dry-run",
    "test-windows-installer:",
    "windows-latest",
    "publish:",
    "needs: [verify, test-macos-installer, test-windows-installer]",
    "id-token: write",
    "node-version: 22.14.0",
    "package-manager-cache: false",
    "npm install -g npm@11.5.1",
    "git config user.name \"github-actions[bot]\"",
    "node .github/scripts/publish-release.js",
  ]);

  requireTokens(".github/scripts/publish-release.js", [
    '["publish"]',
    '["push", "origin", tag]',
    "exactVersionIsPublished",
    "existingTagCommit",
    "CEW_NPM_CLI",
  ]);

  if (ci.includes("npm version \"$VERSION\"") || ci.includes("HEAD:main")) {
    fail("ci.yml must not rewrite or push main during publish");
  }
  if (ci.includes("npm publish") || ci.includes("git push origin")) {
    fail("ci.yml must delegate the release transaction to publish-release.js");
  }
  if (exists(".github/workflows/npm-publish.yml")) {
    fail("legacy npm-publish workflow must be removed");
  }
  checkReleaseRecoveryBehavior();

}

function checkLearningPathPolicy() {
  if (exists("homunculus")) {
    fail("repository should not contain removed homunculus directory");
  }

  const reviewScript = read("scripts/learning/review-confidence.js");
  const repositoryInstinctsLookup =
    /process\.cwd\(\)[\s\S]{0,120}["']homunculus["'][\s\S]{0,80}["']instincts["']/;
  if (repositoryInstinctsLookup.test(reviewScript)) {
    fail("review-confidence should not scan repository homunculus/instincts");
  }

  for (const dir of [
    "skills/learn",
    "skills/learn/pr",
    "skills/learn/testing",
    "skills/learn/debugging",
  ]) {
    if (!exists(dir)) {
      fail(`${dir} is missing`);
    }
  }

  if (exists("skills/learn")) {
    const rootEntries = fs.readdirSync(rel("skills/learn"), {
      withFileTypes: true,
    });
    for (const entry of rootEntries) {
      if (entry.isFile() && ![".gitkeep", "README.md"].includes(entry.name)) {
        fail(
          `skills/learn root should not contain ${entry.name}; use a category directory`,
        );
      }
    }
  }

  requireTokens("skills/continuous-learning-v2/references/learn-operations.md", [
    "## `eval`",
    "## `evolve`",
    "skills/learn/<category>/",
    "候选证据来源",
    "权威学习产物",
  ]);
  requireTokens("docs/skills-learning.md", [
    "skills/learn/<category>/",
    "最终可复用学习产物",
  ]);
}

function checkSkillCategoryIndex() {
  requireTokens("skills/README.md", [
    "正式 skill 保持 `skills/<skill-name>/SKILL.md` 平铺结构",
    "Process / 门禁",
    "Engineering / 开发实践",
    "Harness / 上下文与编排",
    "Learn / 学习沉淀",
  ]);

  const indexed = new Set(
    [...read("skills/README.md").matchAll(/^- `([^`]+)`：/gm)].map(
      (match) => match[1],
    ),
  );
  const skillsDir = rel("skills");
  const actual = fs
    .readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => name !== "learn")
    .filter((name) => exists(path.join("skills", name, "SKILL.md")))
    .sort();

  for (const name of actual) {
    if (!indexed.has(name)) {
      fail(`skills/README.md should categorize skill ${name}`);
    }
  }

  for (const name of indexed) {
    if (name === "learn") continue;
    if (!exists(path.join("skills", name, "SKILL.md"))) {
      fail(`skills/README.md lists missing skill ${name}`);
    }
  }

  requireTokens("docs/skills-learning.md", [
    "正式 skill 目录保持 `skills/<skill-name>/SKILL.md` 平铺结构",
    "分类维护在 `skills/README.md`",
  ]);
}

function checkNpmPackageSurface() {
  requireTokens("package.json", [
    '"name": "claude-everything-workflow"',
    '"bin"',
    '"claude-everything-workflow": "bin/claude-everything-workflow.js"',
    '"cew": "bin/claude-everything-workflow.js"',
    '"scripts/"',
  ]);

  requireTokens("bin/claude-everything-workflow.js", [
    "cew install",
    "cew verify",
  ]);

  const packageFiles = JSON.parse(read("package.json")).files ?? [];
  if (!packageFiles.includes("README.zh-CN.md")) {
    fail("package.json should publish README.zh-CN.md so the language link works in the package");
  }
  for (const retiredDir of ["homunculus", "agents", "commands"]) {
    const publishesRetired = packageFiles.some((file) => {
      const normalized = file.replace(/\\/g, "/").replace(/^\.\//, "");
      return normalized === retiredDir || normalized.startsWith(`${retiredDir}/`);
    });
    if (publishesRetired) {
      fail(`package.json should not publish retired ${retiredDir} directory`);
    }
  }

  const cliHelp = spawnSync(
    process.execPath,
    ["bin/claude-everything-workflow.js", "--help"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 10000,
    },
  );
  if (cliHelp.status !== 0 || !cliHelp.stdout.includes("cew install")) {
    fail(
      `npm CLI help failed:\n${cliHelp.stdout}${cliHelp.stderr}`,
    );
  }
}

function runMetadataChecks(context) {
  bindContext(context);
  requireTokens("README.md", ["[简体中文](README.zh-CN.md)", "(LICENSE)"]);
  requireTokens("README.zh-CN.md", ["[English](README.md)", "(LICENSE)"]);
  checkRetiredCommands();
  checkReadmeTreePaths();
  checkInstallRuntimePolicy();
  checkHookConfigReferences();
  checkGitHubWorkflows();
  checkLearningPathPolicy();
  checkSkillCategoryIndex();
  checkNpmPackageSurface();
}

module.exports = { runMetadataChecks };
