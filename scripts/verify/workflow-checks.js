"use strict";

const fs = require("fs");
const path = require("path");
const { parseFrontmatter } = require("./skill-manifest-checks");
const { resolveAntigravitySkillPlan } = require("../install-antigravity");

const ROUTER_PATH = "skills/using-superpowers/SKILL.md";
const MAX_ROUTER_LINES = 50;
const RESIDENT_CONTEXT_BUDGETS = {
  maxAgentsChars: 1500,
  maxClaudeResidentRulesChars: 5000,
  maxImplicitSkillMetadataChars: 1150,
  maxAntigravitySkills: 15,
  maxAntigravitySkillMetadataChars: 1150,
};
const EXPECTED_TOP_LEVEL_RULES = [
  "01-base.md",
  "02-implementation.md",
  "05-git-workflow.md",
];
const RETIRED_SKILL_PATHS = [
  ...Object.keys(require("../retired-skill-files.json").retired_skill_file_hashes)
    .map((file) => `skills/${file}`),
  "skills/brainstorming/SKILL.md",
  "skills/writing-plans/SKILL.md",
  "skills/executing-plans/SKILL.md",
  "skills/research/SKILL.md",
  "skills/wayfinder/SKILL.md",
  "skills/find-skills/SKILL.md",
  "skills/project-context/SKILL.md",
  "skills/iterative-retrieval/SKILL.md",
  "skills/using-git-worktrees/SKILL.md",
  "skills/verification-before-completion/SKILL.md",
  "skills/subagent-driven-development/SKILL.md",
  "skills/e2e-testing/SKILL.md",
  "skills/visual-companion/SKILL.md",
  "skills/prototype/SKILL.md",
  "skills/domain-modeling/SKILL.md",
  "skills/improve-codebase-architecture/SKILL.md",
];
const RETIRED_RULE_PATHS = [
  "rules/07-forbidden.md",
  "rules/08-specialty-rules-index.md",
  "rules/09-first-principles-adversarial-testing.md",
  "rules/common/agent-orchestration.md",
  "rules/common/context-hygiene.md",
  "rules/common/harness-engineering.md",
  "rules/common/hooks.md",
  "rules/common/performance.md",
  "rules/common/pr-automation.md",
  "rules/common/skills-learning.md",
];
const RETIRED_AGENT_PATHS = [
  "agents/harness-optimizer.md",
  "agents/database-reviewer.md",
  "agents/e2e-runner.md",
  "agents/refactor-cleaner.md",
  "agents/security-reviewer.md",
  "references/agents/refactor-cleaner.md",
  "references/agents/security-reviewer.md",
];
const RETIRED_COMMAND_PATHS = JSON.parse(
  fs.readFileSync(path.join(__dirname, "../retired-commands.json"), "utf8"),
).retired_commands.map((name) => `commands/${name}`);

function checkRouterBudget({ exists, read, fail }) {
  if (!exists(ROUTER_PATH)) {
    fail(`${ROUTER_PATH} is missing`);
    return;
  }
  const body = read(ROUTER_PATH);
  const lineCount = body.split(/\r?\n/).length - (body.endsWith("\n") ? 1 : 0);
  if (lineCount > MAX_ROUTER_LINES) {
    fail(`${ROUTER_PATH} exceeds ${MAX_ROUTER_LINES} lines (${lineCount})`);
  }
}

function checkTopLevelRules({ rel, exists, fail }) {
  if (!exists("rules")) {
    fail("rules directory is missing");
    return;
  }
  const actual = fs
    .readdirSync(rel("rules"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => entry.name)
    .sort();
  if (JSON.stringify(actual) !== JSON.stringify(EXPECTED_TOP_LEVEL_RULES)) {
    fail(
      `rules/ top-level files must be exactly ${EXPECTED_TOP_LEVEL_RULES.join(", ")}; found: ${actual.join(", ")}`,
    );
  }
  if (!exists("rules/common")) {
    fail("rules/common directory is missing");
  }
}

function checkMergedSkillReferences({ exists, fail }) {
  const required = [
    "skills/implement/SKILL.md",
    "skills/implement/references/ticket-delivery.md",
    "skills/implement/references/parallel-delivery.md",
    "skills/feature-acceptance/SKILL.md",
    "skills/feature-acceptance/references/project-verification.md",
    "skills/feature-acceptance/references/e2e-testing.md",
    "skills/feature-acceptance/references/playwright-patterns.md",
    "skills/using-superpowers/references/process-outcomes.md",
  ];
  for (const file of required) {
    if (!exists(file)) fail(`required workflow file is missing: ${file}`);
  }
}

function checkRetiredReferences({ managedFiles, isVerifierImplementation, read, fail }) {
  const skipFiles = new Set([
    "scripts/install.sh",
    "scripts/install.ps1",
    "scripts/install-rules.js",
    "scripts/retired-skill-files.json",
    "scripts/retired-commands.json",
    "scripts/cleanup-retired-skills.js",
    "scripts/legacy-common-rule-hashes.json",
    "scripts/upstream-capability-map.json",
  ]);
  for (const file of managedFiles()) {
    if (isVerifierImplementation(file) || skipFiles.has(file)) continue;
    if (!/\.(md|json|js|sh|ps1)$/.test(file)) continue;
    if (RETIRED_SKILL_PATHS.includes(file)) fail(`Retired skill file is still distributed: ${file}`);
    const body = read(file);
    for (const retired of [
      ...RETIRED_SKILL_PATHS,
      ...RETIRED_RULE_PATHS,
      ...RETIRED_AGENT_PATHS,
      ...RETIRED_COMMAND_PATHS,
    ]) {
      if (body.includes(retired)) {
        fail(`${file} references retired path: ${retired}`);
      }
    }
  }
}

function checkResidentContextBudget(
  { root, exists, read, fail },
  budgets = RESIDENT_CONTEXT_BUDGETS,
  planResolver = resolveAntigravitySkillPlan,
) {
  if (exists("AGENTS.md")) {
    const agentsChars = read("AGENTS.md").length;
    if (agentsChars > budgets.maxAgentsChars) {
      fail(`AGENTS.md exceeds resident budget (${agentsChars} > ${budgets.maxAgentsChars} chars)`);
    }
  }

  const claudeResidentFiles = [
    "AGENTS.md",
    "CLAUDE.md",
    "rules/01-base.md",
    "rules/02-implementation.md",
    "rules/05-git-workflow.md",
  ];
  const claudeResidentChars = claudeResidentFiles
    .filter((file) => exists(file))
    .reduce((sum, file) => sum + read(file).length, 0);
  if (claudeResidentChars > budgets.maxClaudeResidentRulesChars) {
    fail(
      `Claude resident rules exceed budget (${claudeResidentChars} > ${budgets.maxClaudeResidentRulesChars} chars)`,
    );
  }

  if (exists("harness/manifest.json")) {
    let manifest;
    try {
      manifest = JSON.parse(read("harness/manifest.json"));
    } catch {
      manifest = null;
    }
    if (Array.isArray(manifest?.skills)) {
      let implicitChars = 0;
      for (const skill of manifest.skills) {
        if (skill?.invocation !== "implicit" || !skill?.path || !exists(skill.path)) continue;
        try {
          const fm = parseFrontmatter(read(skill.path));
          implicitChars += String(skill.name || "").length + String(fm?.description || "").trim().length;
        } catch {
          // Invalid YAML is reported by skill-manifest-checks.
        }
      }
      if (implicitChars > budgets.maxImplicitSkillMetadataChars) {
        fail(
          `Implicit skill metadata exceeds budget (${implicitChars} > ${budgets.maxImplicitSkillMetadataChars} chars)`,
        );
      }
    }
  }

  if (root) {
    const plan = planResolver(root);
    if (plan.exposedSkills.length > budgets.maxAntigravitySkills) {
      fail(
        `Antigravity exposed skills exceed budget (${plan.exposedSkills.length} > ${budgets.maxAntigravitySkills})`,
      );
    }
    const agMetadataChars = plan.exposedSkills.reduce(
      (sum, skill) => sum + skill.name.length + skill.description.length,
      0,
    );
    if (agMetadataChars > budgets.maxAntigravitySkillMetadataChars) {
      fail(
        `Antigravity skill metadata exceeds budget (` +
          `${agMetadataChars} > ${budgets.maxAntigravitySkillMetadataChars} chars)`,
      );
    }
  }
}

function runWorkflowChecks(context) {
  checkRouterBudget(context);
  checkTopLevelRules(context);
  checkMergedSkillReferences(context);
  checkRetiredReferences(context);
  checkResidentContextBudget(context);
}

module.exports = { runWorkflowChecks, checkResidentContextBudget, RESIDENT_CONTEXT_BUDGETS };
