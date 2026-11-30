"use strict";

const assert = require("assert");
const path = require("path");
const { createHarnessContext } = require("./core");
const { validateManifest } = require("./skill-manifest-checks");
const { checkResidentContextBudget } = require("./workflow-checks");

function run() {
  const valid = {
    schemaVersion: 1,
    skills: [
      {
        name: "demo-skill",
        path: "skills/demo-skill/SKILL.md",
        owner: "skills/demo-skill/SKILL.md",
        version: "0.1.0",
        compatibility: ["claude-code", "codex"],
        allowedTools: null,
        invocation: "implicit",
      },
    ],
    ownership: [
      {
        id: "routing",
        owner: "skills/demo-skill/SKILL.md",
        surfaces: ["AGENTS.md"],
        enforcement: "advisory",
      },
    ],
  };

  assert.deepStrictEqual(validateManifest(valid, {
    exists: (file) => file === "skills/demo-skill/SKILL.md" || file === "AGENTS.md",
    skillPaths: ["skills/demo-skill/SKILL.md"],
    // 元数据验证不应要求固定的流程正文；正文可以按需移到 references/。
    read: () => "---\nname: demo-skill\ndescription: demo\n---\n",
  }), []);

  for (const owner of ["rules/05-git-workflow.md", "rules/common/testing.md", "README.md", "skills/unregistered/SKILL.md", "rules/../README.md"]) {
    const ruleOwned = structuredClone(valid);
    ruleOwned.ownership[0].owner = owner;
    const errors = validateManifest(ruleOwned, {
      exists: (file) => [owner, "AGENTS.md", "skills/demo-skill/SKILL.md"].includes(file),
      skillPaths: ["skills/demo-skill/SKILL.md"],
      read: () => "---\nname: demo-skill\ndescription: demo\n---\n",
    });
    if (owner === "rules/05-git-workflow.md" || owner === "rules/common/testing.md") assert.deepStrictEqual(errors, []);
    else assert(errors.length > 0, `must reject non-rule owner: ${owner}`);
  }

  const longDescription = structuredClone(valid);
  assert.match(validateManifest(longDescription, {
    exists: (file) => file === "skills/demo-skill/SKILL.md" || file === "AGENTS.md",
    skillPaths: ["skills/demo-skill/SKILL.md"],
    read: () => `---\nname: demo-skill\ndescription: ${"x".repeat(129)}\n---\n`,
  }).join("\n"), /description exceeds/);

  const duplicate = structuredClone(valid);
  duplicate.skills.push({ ...duplicate.skills[0], name: "other", path: "skills/demo-skill/SKILL.md" });
  assert.match(validateManifest(duplicate, {
    exists: () => true,
    skillPaths: ["skills/demo-skill/SKILL.md"],
  }).join("\n"), /duplicate skill path/);

  const missingOwner = structuredClone(valid);
  missingOwner.ownership[0].owner = "rules/missing.md";
  assert.match(validateManifest(missingOwner, {
    exists: (file) => file === "skills/demo-skill/SKILL.md" || file === "AGENTS.md",
    skillPaths: ["skills/demo-skill/SKILL.md"],
  }).join("\n"), /owner path does not exist/);

  const unsafePath = structuredClone(valid);
  unsafePath.skills[0].path = "../outside/SKILL.md";
  assert.match(validateManifest(unsafePath, {
    exists: () => true,
    skillPaths: ["skills/demo-skill/SKILL.md"],
    read: () => "---\nname: demo-skill\ndescription: demo\n---\n",
  }).join("\n"), /unsafe skill path/);

  const missingSkill = structuredClone(valid);
  assert.match(validateManifest(missingSkill, {
    exists: (file) => file === "skills/demo-skill/SKILL.md" || file === "AGENTS.md",
    skillPaths: ["skills/demo-skill/SKILL.md", "skills/other/SKILL.md"],
    read: () => "---\nname: demo-skill\ndescription: demo\n---\n",
  }).join("\n"), /missing from manifest/);

  const duplicateOwner = structuredClone(valid);
  duplicateOwner.skills.push({ ...duplicateOwner.skills[0], name: "other", path: "skills/other/SKILL.md", owner: "skills/demo-skill/SKILL.md" });
  assert.match(validateManifest(duplicateOwner, {
    exists: () => true,
    skillPaths: ["skills/demo-skill/SKILL.md", "skills/other/SKILL.md"],
    read: (file) => `---\nname: ${file.includes("other") ? "other" : "demo-skill"}\ndescription: demo\n---\n`,
  }).join("\n"), /duplicate skill owner/);

  const policyConflict = structuredClone(valid);
  policyConflict.skills[0].invocation = "implicit";
  assert.match(validateManifest(policyConflict, {
    exists: (file) => file === "skills/demo-skill/SKILL.md" || file === "AGENTS.md" || file === "skills/demo-skill/agents/openai.yaml",
    skillPaths: ["skills/demo-skill/SKILL.md"],
    read: (file) => file.endsWith("openai.yaml")
      ? "policy:\n  allow_implicit_invocation: false\n"
      : "---\nname: demo-skill\ndescription: demo\n---\n",
  }).join("\n"), /conflicts with policy/);

  const explicitInvocationConflict = structuredClone(valid);
  explicitInvocationConflict.skills[0].invocation = "explicit-only";
  assert.match(validateManifest(explicitInvocationConflict, {
    exists: (file) => file === "skills/demo-skill/SKILL.md" || file === "AGENTS.md",
    skillPaths: ["skills/demo-skill/SKILL.md"],
    read: () => "---\nname: demo-skill\ndescription: demo\n---\n",
  }).join("\n"), /must disable implicit invocation/);

  const frontmatterPolicyConflict = structuredClone(valid);
  assert.match(validateManifest(frontmatterPolicyConflict, {
    exists: (file) => file === "skills/demo-skill/SKILL.md" || file === "AGENTS.md",
    skillPaths: ["skills/demo-skill/SKILL.md"],
    read: () => "---\nname: demo-skill\ndescription: demo\ndisable-model-invocation: true\n---\n",
  }).join("\n"), /conflicts with frontmatter/);

  const missingPath = structuredClone(valid);
  delete missingPath.skills[0].path;
  assert.doesNotThrow(() => validateManifest(missingPath, {
    exists: () => false,
    skillPaths: [],
  }));

  const versionConflict = structuredClone(valid);
  assert.match(validateManifest(versionConflict, {
    exists: (file) => file === "skills/demo-skill/SKILL.md" || file === "AGENTS.md",
    skillPaths: ["skills/demo-skill/SKILL.md"],
    read: () => "---\nname: demo-skill\ndescription: demo\nversion: 2.0.0\n---\n",
  }).join("\n"), /version does not match frontmatter/);

  const antigravityValid = structuredClone(valid);
  antigravityValid.skills[0].compatibility = ["claude-code", "codex", "antigravity"];
  assert.deepStrictEqual(validateManifest(antigravityValid, {
    exists: (file) => file === "skills/demo-skill/SKILL.md" || file === "AGENTS.md",
    skillPaths: ["skills/demo-skill/SKILL.md"],
    read: () => "---\nname: demo-skill\ndescription: demo\n---\n",
  }), []);

  // Resident context budget check passes on repository and rejects over-budget fixtures.
  const repoRoot = path.resolve(__dirname, "../..");
  const repoCtx = createHarnessContext(repoRoot);
  checkResidentContextBudget(repoCtx);
  assert.deepStrictEqual(repoCtx.errors, []);

  const overBudgetErrors = [];
  checkResidentContextBudget(
    {
      root: repoRoot,
      exists: (file) => file === "AGENTS.md" || file === "harness/manifest.json" || file === "skills/a/SKILL.md",
      read: (file) => {
        if (file === "AGENTS.md") return "x".repeat(200);
        if (file === "harness/manifest.json") {
          return JSON.stringify({
            skills: [{ name: "a", path: "skills/a/SKILL.md", invocation: "implicit" }],
          });
        }
        return `---\nname: a\ndescription: ${"y".repeat(60)}\n---\n`;
      },
      fail: (msg) => overBudgetErrors.push(msg),
    },
    {
      maxAgentsChars: 100,
      maxClaudeResidentRulesChars: 150,
      maxImplicitSkillMetadataChars: 50,
      maxAntigravitySkills: 5,
      maxAntigravitySkillMetadataChars: 50,
    },
    () => ({
      exposedSkills: Array.from({ length: 6 }, (_, i) => ({
        name: `skill-${i}`,
        description: "desc".repeat(10),
      })),
    }),
  );
  assert.match(overBudgetErrors.join("\n"), /AGENTS\.md exceeds resident budget/);
  assert.match(overBudgetErrors.join("\n"), /Claude resident rules exceed budget/);
  assert.match(overBudgetErrors.join("\n"), /Implicit skill metadata exceeds budget/);
  assert.match(overBudgetErrors.join("\n"), /Antigravity exposed skills exceed budget/);
  assert.match(overBudgetErrors.join("\n"), /Antigravity skill metadata exceeds budget/);

  console.log("skill manifest checks tests passed");
}

run();
