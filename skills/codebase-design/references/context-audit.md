# Context & Rules Audit

Use this 4-step workflow when a target repository's `AGENTS.md`, `CLAUDE.md`, rule files, project skills, or architecture docs have grown bloated or contradictory. Do not delete or overwrite files without explicit user confirmation.

## 1. Inventory & Three-Bucket Classification

List every instruction, rule, project skill, and architecture doc in the target repository along with its line count and byte size. Break down every distinct claim or rule into one of three buckets:

- **Bucket A — Restates Code or Types (Delete)**: rules that merely repeat directory layout, function signatures, type definitions, or framework defaults already discoverable from the repository.
- **Bucket B — Mechanically Enforceable (Shift-Left & Delete Prose)**: formatting, forbidden APIs/imports, naming, debug leftovers, schema/migration invariants, or test gates that can be enforced by compilers, types, custom linters, tests, or CI checks.
- **Bucket C — Irreducible Judgment Call (Keep Lean)**: non-obvious architectural boundaries, product trade-offs, authorization/release gates, or domain invariants that tooling cannot infer. Keep only the shortest unambiguous phrasing.

## 2. Prune & Shift-Left

- For each B rule, show the replacement check rejects a real violation and accepts a valid case in the relevant workflow. Keep the rule until verified. An audit alone authorizes no edits.
- Draft an explicit deletion/consolidation manifest showing each removed/trimmed file, the corresponding Bucket B code guardrail (if any), and the retained Bucket C rules.
- **Confirmation gate**: Present the manifest and wait for explicit user approval before deleting or overwriting repository documentation.

## 3. Blinded Ablation

- Before testing, fix acceptance and rollback criteria. Compare full, pruned and minimal instructions. To isolate a claim, vary only that rule. Include a relevant task and an unrelated negative control for excess work.
- Repeat with the same model and inputs in fresh sessions. Alternate order, hide labels and check which instructions actually reached each run. Report contamination or missing evidence.
- Compare first-pass results, independent acceptance, rework, unnecessary checks and tokens. Guard against reproducible regressions with tests or restore the rule. Never infer permission to drop safety or approval gates from a small sample.

## 4. Global Configuration Check

Remind the maintainer to audit user-level global rules, skills, and MCP server instructions outside the repository to ensure stale personal configs do not silently re-pollute the context window.
