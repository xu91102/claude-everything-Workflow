# Context & Rules Audit

Use this 4-step workflow when a target repository's `AGENTS.md`, `CLAUDE.md`, rule files, project skills, or architecture docs have grown bloated or contradictory. Do not delete or overwrite files without explicit user confirmation.

## 1. Inventory & Three-Bucket Classification

List every instruction, rule, project skill, and architecture doc in the target repository along with its line count and byte size. Break down every distinct claim or rule into one of three buckets:

- **Bucket A — Restates Code or Types (Delete)**: rules that merely repeat directory layout, function signatures, type definitions, or framework defaults already discoverable from the repository.
- **Bucket B — Mechanically Enforceable (Shift-Left & Delete Prose)**: formatting, forbidden APIs/imports, naming, debug leftovers, schema/migration invariants, or test gates that can be enforced by compilers, types, custom linters, tests, or CI checks.
- **Bucket C — Irreducible Judgment Call (Keep Lean)**: non-obvious architectural boundaries, product trade-offs, authorization/release gates, or domain invariants that tooling cannot infer. Keep only the shortest unambiguous phrasing.

## 2. Prune & Shift-Left

- Translate Bucket B items into concrete compiler flags, linter rules, automated tests, or CI checks in the target repository.
- Draft an explicit deletion/consolidation manifest showing each removed/trimmed file, the corresponding Bucket B code guardrail (if any), and the retained Bucket C rules.
- **Confirmation gate**: Present the manifest and wait for explicit user approval before deleting or overwriting repository documentation.

## 3. Blinded Ablation

Verify that pruning did not create blind spots by evaluating representative tasks under blinded arms (full historical instructions vs. pruned instructions vs. minimal baseline) with fresh sessions:

- Compare first-pass correctness, independent acceptance pass rate, rework count, unnecessary pauses/over-testing, and token usage.
- If a removed rule causes a reproducible regression, convert that failure into a deterministic check first (Shift-Left); restore prose only when static or test enforcement is infeasible.

## 4. Global Configuration Check

Remind the maintainer to audit user-level global rules, skills, and MCP server instructions outside the repository to ensure stale personal configs do not silently re-pollute the context window.
