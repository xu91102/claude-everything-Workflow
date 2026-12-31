# Context & Rules Audit

Use when project instructions, rules, skills or architecture docs overlap or conflict.

## 1. Inventory

Record paths, line counts and bytes. For each claim identify its owner and classify it.

- Discoverable in code or types — remove redundant descriptions.
- Mechanically enforceable — prefer compiler, lint, test or CI checks.
- Requires judgment — keep the shortest clear rule for domains, architecture, trade-offs,
  authorization or releases.

## 2. Shift-Left

List proposed removals and consolidations by file, matching automated checks and retained
decisions. Present the scope and obtain explicit user approval before deleting or overwriting
documentation. Reuse approval already covering the changes.

## 3. Blinded Ablation

Use fresh sessions, identical representative tasks and protected checks. Compare original,
pruned and minimal instructions when appropriate. Measure first-pass correctness, independent
acceptance, rework, unnecessary pauses or tests and token use. Cover reproducible regressions
with deterministic checks. Restore guidance where checks cannot express the decision.

## 4. Global configuration

Remind the maintainer to check user-level rules, skills and MCP instructions for stale copies.
