---
name: code-review
description: Independent read-only diff review; dual-axis for high risk.
---

# Code Review

## Freeze the scope

Use the user request, approved Spec or ticket and subsequent approvals. Check matching
tracker or durable records as needed. Never infer requirements from the diff or the author's
plan. Reuse the supplied scope and base, including a pre-ticket or pre-delivery base.
Resolve it with `git rev-parse`. Only explicit `--staged` needs no base.

| Scope | Evidence |
| --- | --- |
| Committed branch | `git diff <base>...HEAD` and `git log <base>..HEAD --oneline` |
| Active worktree | `git diff <base>` including staged and unstaged edits |
| Staged only | `git diff --cached` (HEAD to index), excluding unstaged and untracked files |

Include all task-owned untracked files for worktree review. Exclude unrelated edits explicitly. Prioritize behavior and security. Inspect shipped changes,
acceptance baselines and resolved dependency versions, sources and integrity even if manifests
are unchanged. Skip detailed inspection of generated files, snapshots or lockfiles only for
verified mechanical changes. List exclusions and reasons under `CHECKS_NOT_RUN`.

- Intentionally empty package → `NO CHANGES`. Missing required base, unverifiable critical change
  or missing required acceptance evidence → `BLOCKED`.
- Standalone review without confirmed requirements → Spec `NOT RUN`. Delivery still needs acceptance.
- Apply `rules/02-implementation.md` to shared logic. Unrequested changes fail Spec even with
  green tests. Missing required preservation evidence blocks clearance.

## Assign independent reviewers

State the mode and reason. Default `--mode auto` selects by risk and evidence. Reassess on change.

- `independent` — One fresh read-only subagent checks both [Standards](references/standards-reviewer-prompt.md)
  and [Spec](references/spec-reviewer-prompt.md) for routine changes with clear scope and evidence.
- `dual` — Two isolated subagents, one per prompt, for authorization or security boundaries,
  persistent schema or data migrations, destructive or irreversible operations, breaking contracts,
  core behavior without credible automated checks, repeated unexpected failures or explicit request.

Honor `--mode auto|independent|dual`. Only an explicit user request for one reviewer can downgrade
dual where project rules permit. Record residual risk. Run dual in parallel if possible or
sequentially in separate fresh contexts. Never self-review. Without independent capacity,
mark review `NOT RUN` and return `BLOCKED`.

Give each reviewer only its prompt, the same frozen scope and package, relevant rules and raw
commands, exit codes and output. Withhold author rationale and other reviewers' conclusions.
For behavior changes give Standards the request, callers, base and behavior diff first.
Record independent inputs and expected outcomes before revealing test changes and results.
Then review the full package. Inspect surrounding code read-only to verify claims.
Repository rules take priority over heuristics.

## Verify behavior

Match verification method to change risk and artifact type:

- **Executable logic, libraries, parsers, APIs or hooks**: Standards must design and run a counterexample
  and its control through the real entry point as described in the Standards prompt. Use the exact
  frozen candidate (index only for `--staged`) in an authorized disposable copy or isolated runner.
  Keep the reviewed tree untouched. No secrets or external writes.
  Record candidate, command, matched case, assertion, expected and actual outcomes, exit code
  and raw evidence. Reproduce behavioral findings. Confirmed defects fail review. Missing or unsafe
  execution, zero matches, skips or inconclusive required evidence mean `BLOCKED`.
- **UI, desktop, multi-service or heavy packaged changes**: verify call-chain invariants, shared-caller
  preservation, assertion validity and real acceptance evidence from `skills/feature-acceptance/SKILL.md`
  rather than duplicating full builds inside a read-only reviewer; run lightweight executable probes where
  feasible without external writes. Missing required acceptance evidence is `BLOCKED`.
- **Pure prose, Markdown skills, static docs or config**: justify omitting runtime counterexample probes
  and run structural, contract, trigger and path/reference checks instead of blocking for no runtime probe.

## Report and recheck

After a failure, keep checking other independent risks. Report mode, base, scope source, checks omitted
and remaining risks. Separate confirmed findings by axis and severity for Standards and Spec.
Distinguish confirmed defects (cite requirement, contract or protected baseline) from unconfirmed
requirement ambiguity; escalate ambiguity for explicit user decision rather than patching back and forth.

- **Critical** blocks for correctness, security, authorization, data loss or corruption,
  unrequested breaking behavior or missing core requirements.
- **Important** blocks for failure paths, scope creep, unrequested changes, misleading or
  weakened checks, hard rule violations or demonstrated maintenance risks.
- **Minor** covers advisory observations and clarity improvements.

Fix blockers or supply objective counterevidence for independent recheck. The implementer
cannot clear them. Escalate disputed findings with evidence for explicit user decision.
Use the same base and updated package. Recheck affected axes, both when scope, shared behavior
or assumptions change. Reuse valid evidence for unchanged inputs.

After repair replay affected tests and accumulated counterexamples with controls. Compare by case.
If rework replaces the underlying mechanism instead of making a small patch, re-verify original
requirements and previously passing regression checks alongside the new fix.
New failures and regressions each block clearance. Preserve confirmed failures as regression
tests where feasible. Review never replaces acceptance or required verification.

If blockers persist or alternate after two review-fix rounds, stop patching. Route repeated
defects to `skills/systematic-debugging/SKILL.md` and unresolved trade-offs to the user.
