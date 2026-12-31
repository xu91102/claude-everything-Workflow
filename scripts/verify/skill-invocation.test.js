"use strict";

const assert = require("node:assert/strict");
const { validateManifest, validateNativeRoutes } = require("./skill-manifest-checks");
const { runRepositoryChecks } = require("./repository-checks");

function checkSkillText(file, body) {
  const errors = [];
  runRepositoryChecks({
    managedFiles: () => [file],
    isVerifierImplementation: () => false,
    read: () => body,
    exists: () => true,
    requireTokens() {},
    fail: (message) => errors.push(message),
  });
  return errors.join("\n");
}

for (const [file, body] of [
  ["skills/demo/SKILL.md", "来源：`example/skills@abc1234`"],
  ["skills/demo/SKILL.md", "Origin: `example/team-skills`"],
  ["skills/demo/SKILL.md", "Origin:sample-org/skills@abc123"],
  ["skills/demo/SKILL.md", "sample-org/skills/diagnosing-bugs"],
  ["skills/demo/SKILL.md", "git clone git@github.com:sample-org/skills.git"],
  ["skills/demo/SKILL.md", "git clone git@github.com:docs/skills.git"],
  ["skills/demo/SKILL.md", "git clone git@gitlab.com:group/sample-org/skills.git"],
  ["skills/demo/SKILL.md", "github.com/sample-org/skills/blob/main/skills/demo/SKILL.md"],
  ["skills/demo/SKILL.md", "skills.sh/sample-org/workflows/diagnose"],
  ["skills/demo/SKILL.md", 'cd "C:/My Team/skills" && git clone git@github.com:docs/skills.git'],
  ["skills/demo/SKILL.md", "git clone ssh://git@github.com/sample-org/skills.git"],
  ["skills/demo/SKILL.md", "[guide](//github.com/sample-org/skills/blob/main/skills/demo/SKILL.md)"],
  ["skills/demo/SKILL.md", 'npx skills add "./My Team/skills" && npx skills add sample-org/toolkit'],
  ["skills/demo/SKILL.md", 'npx skills add "./My Team/skills"; Origin:sample-org/skills@abc123'],
  ["skills/demo/SKILL.md", "Read this (example/skills@abc1234)"],
  ["skills/demo/references/steps.md", "See https://example.org/team/skills."],
  ["skills/demo/references/setup.md", "Visit https://skills.sh/team/workflow/task"],
  ["skills/demo/references/use.md", "[guide](https://example.org/team/repo/tree/main/skills/build)"],
  ["skills/demo/agents/openai.yaml", "default_prompt: Read https://example.org/other/SKILL.md"],
  ["skills/demo/config.json", '{"instructions":"https://example.org/other/SKILL.md"}'],
  ["skills/demo/scripts/setup.sh", "npx skills add team/toolkit"],
  ["skills/demo/SKILL.md", "npx skills add ./skills/code-review && npx skills add team/toolkit"],
  ["skills/demo/SKILL.md", "npx skills add .; npx skills add team/toolkit"],
  ["skills/demo/SKILL.md", "npx skills add //example.org/team/toolkit"],
  ["skills/demo/references/steps.md", "npx -y skills@latest add team/toolkit"],
  ["skills/demo/references/steps.md", "pnpx skills add team/toolkit"],
  ["skills/demo/references/steps.md", "pnpm dlx skills add team/toolkit"],
  ["skills/demo/references/steps.md", "yarn dlx skills@latest add team/toolkit"],
  ["skills/demo/scripts/setup.sh", "bunx --yes skills@latest add team/toolkit"],
  ["skills/demo/SKILL.md", "https://skills.sh/api/demo"],
  ["skills/demo/SKILL.md", "https://github.com/api/skills"],
  ["skills/demo/SKILL.md", "https://example.org/api/demo/SKILL.md"],
  ["skills/demo/SKILL.md", "https://example.org/api/skills/another-skill.git"],
  ["skills/demo/SKILL.md", "安装参考（https://github.com/team/skills）"],
  ["skills/demo/SKILL.md", "[https://example.org/team/skills]"],
  ["skills/demo/SKILL.md", "docs/skills@abc1234"],
]) {
  const error = checkSkillText(file, body);
  assert.ok(error.includes(file) && error.includes("external skill"), body);
}
assert.equal(checkSkillText("skills/demo/SKILL.md",
  "`skills/build/SKILL.md` [guide](references/use.md) http://localhost:3000 https://example.org/api/skills-guide"), "");
for (const benign of [
  "区分 rule/skill 的加载优先级",
  "在 agent/skill 协作中保持最小改动",
  "先查本地 rules/skills 再回退",
  "查看 references/skills 下的本地说明",
  "见 references/skills/demo.md 和 ./sample-org/skills/demo",
  'CONFIG_FILE="$CLAUDE_HOME/skills/continuous-learning-v2/config.json"',
  "git clone git@github.com:sample-org/application.git",
  "参考 //example.org/api/skills/123",
  "参考 //localhost:3000/org/skills",
  "npx skills add ./skills/code-review",
  "npx skills add .; echo ok",
  "pnpm dlx skills add ..&& echo ok",
  "pnpm dlx skills@latest add '../local skills/code-review'",
  'npx skills add "./My Team/skills"',
  'npx skills add "C:/My Team/skills"',
  'cd "C:/My Team/skills"',
  "npx skills add ./My\\ Team/skills",
  'npx skills add "/opt//sample-org/skills"',
  'git clone git@github.com:docs/application.git',
  "https://example.org/guide/github.com/sample-org/readme",
  "pnpm dlx skills add '../My Team/skills/code-review'",
  'npx skills add "/opt/My Team/skills" && npx skills add "./Other Team/skills"',
  "bunx skills add /opt/project/skills/code-review",
  'npx skills add "C:\\My Project\\skills\\code-review"',
  "pnpx skills add .\\skills\\code-review",
  "foo/skill.json 配置",
  "hooks/skills.js 和 docs/skills",
  "https://example.com/api/skills",
  "参考 https://example.com/api/v1/skills/123",
]) {
  assert.equal(checkSkillText("skills/demo/SKILL.md", benign), "", benign);
}
assert.equal(checkSkillText("README.md", "Acknowledgments: example/skills@abc1234"), "");
assert.equal(checkSkillText("skills/README.md", "[build](build/SKILL.md)"), "");
for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
  assert.equal(checkSkillText("skills/demo/SKILL.md", `http://${host}:3000/api/skills`), "");
}

function validate(compatibility, invocation, claudeFlag, policy) {
  const skillPath = "skills/demo/SKILL.md";
  const policyPath = "skills/demo/agents/openai.yaml";
  const body = "---\nname: demo\ndescription: Invocation fixture\n" +
    (typeof claudeFlag === "string" ? claudeFlag : claudeFlag ? "disable-model-invocation: true\n" : "") + "---\n";
  return validateManifest({
    schemaVersion: 1,
    skills: [{ name: "demo", path: skillPath, owner: skillPath, version: "0.1.0",
      compatibility, allowedTools: null, invocation }],
    ownership: [],
  }, {
    exists: (file) => file === skillPath || (file === policyPath && policy !== undefined),
    read: (file) => file === skillPath ? body : policy,
    skillPaths: [skillPath],
  }).join("\n");
}

const both = ["claude-code", "codex"];
const allHosts = ["claude-code", "codex", "antigravity"];
const disabledPolicy = "policy:\n  allow_implicit_invocation: false\n";
assert.match(validate(both, "explicit-only", true), /codex.*disable implicit invocation/i);
assert.match(validate(both, "explicit-only", false, disabledPolicy), /claude-code.*disable implicit invocation/i);
assert.equal(validate(both, "explicit-only", true, disabledPolicy), "");
assert.equal(validate(allHosts, "explicit-only", true, disabledPolicy), "");
assert.equal(validate(allHosts, "implicit", false), "");
assert.equal(validate(["antigravity"], "explicit-only", false), "");
assert.equal(validate(["claude-code"], "explicit-only", true), "");
assert.equal(validate(["codex"], "explicit-only", false, disabledPolicy), "");
assert.match(validate(["codex"], "explicit-only", false,
  "interface:\n  allow_implicit_invocation: false\n"), /codex.*disable implicit invocation/i);
assert.match(validate(both, "implicit", true), /conflicts with frontmatter/);
assert.match(validate(both, "implicit", false, disabledPolicy), /conflicts with policy/);
assert.equal(validate(both, "implicit", false), "");
assert.equal(validate(both, "explicit-only", true, disabledPolicy.replace(/\n/g, "\r\n")), "");
for (const policy of [
  "policy: # native invocation policy\n  allow_implicit_invocation: false\n",
  "policy:\n    allow_implicit_invocation: false\n",
  "policy:\n\n  # invocation gate\n  allow_implicit_invocation: false\n",
  "policy: { allow_implicit_invocation: false }\n",
  "'policy':\n  'allow_implicit_invocation': false\n",
]) {
  assert.match(validate(both, "implicit", false, policy), /conflicts with policy/);
  assert.equal(validate(both, "explicit-only", true, policy), "");
}
for (const policy of [
  "policy:\n  allow_implicit_invocation: 'false'\n",
  "policy:\n  allow_implicit_invocation: false\n  allow_implicit_invocation: true\n",
  "policy: [\n",
]) {
  assert.match(validate(both, "implicit", false, policy), /invalid.*yaml|must be.*boolean/i);
}
assert.equal(validate(both, "implicit", false,
  "policy:\n  nested:\n    allow_implicit_invocation: false\n"), "");
for (const flag of [
  "disable-model-invocation: true # user-only\n",
  "'disable-model-invocation': true\n",
]) {
  assert.match(validate(both, "implicit", flag), /conflicts with frontmatter/);
  assert.equal(validate(both, "explicit-only", flag, disabledPolicy), "");
}
assert.match(validate(both, "implicit", "disable-model-invocation: 'true'\n"), /must be.*boolean/);
const routes = { skills: [{ name: "handoff", path: "skills/handoff/SKILL.md", invocation: "explicit-only" }] };
assert.match(validateNativeRoutes(routes, "  -> fresh session? -> skills/handoff/SKILL.md\n").join("\n"), /native-entry/);
assert.match(validateNativeRoutes(routes, "  -> fresh session? -> handoff\n").join("\n"), /native-entry/);
assert.deepEqual(validateNativeRoutes(routes, "  -> fresh session? -> native-entry skills/handoff/SKILL.md\n"), []);
assert.deepEqual(validateNativeRoutes(routes, "  -> delivery -> skills/implement/SKILL.md\n"), []);
// Natural-language requests must remain selectable on both hosts after an upgrade.
const fs = require("node:fs");
const path = require("node:path");
const YAML = require("yaml");
const root = path.resolve(__dirname, "../..");
const manifest = require("../../harness/manifest.json");
const implement = manifest.skills.find((skill) => skill.name === "implement");
assert.equal(implement?.invocation, "explicit-only");
const routerBody = fs.readFileSync(path.join(root, "skills/using-superpowers/SKILL.md"), "utf8");
assert.match(routerBody, /-> read-reference skills\/implement\/SKILL\.md/);
assert.deepEqual(validateNativeRoutes(manifest, routerBody), []);
for (const name of ["handoff", "triage", "sharpen"]) {
  const entry = manifest.skills.find((skill) => skill.name === name);
  assert.equal(entry?.invocation, "implicit", name);
  const body = fs.readFileSync(path.join(root, entry.path), "utf8");
  const frontmatter = YAML.parse(body.match(/^---\r?\n([\s\S]*?)\r?\n---/)[1]);
  assert.notEqual(frontmatter["disable-model-invocation"], true, name);
  const policy = YAML.parse(fs.readFileSync(path.join(root, "skills", name, "agents/openai.yaml"), "utf8"));
  assert.equal(policy.policy.allow_implicit_invocation, true, name);
}
for (const name of [
  "research",
  "wayfinder",
  "find-skills",
  "project-context",
  "iterative-retrieval",
  "using-git-worktrees",
  "verification-before-completion",
  "visual-companion",
  "prototype",
  "domain-modeling",
  "improve-codebase-architecture",
]) {
  assert.equal(manifest.skills.some((skill) => skill.name === name), false);
  assert.equal(fs.existsSync(path.join(root, "skills", name, "SKILL.md")), false, name);
}
console.log("Skill invocation tests passed (host gates, router references, natural-language entries and retired skills).");
