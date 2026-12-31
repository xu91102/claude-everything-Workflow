---
name: code-review
description: Independent read-only diff review; dual-axis for high risk.
---

# Code Review

## Freeze the scope

Use the user request, approved Spec or ticket and later approvals. Check tracker or durable
records as needed. Never infer requirements from the diff or author's plan. Reuse the supplied
scope and base (even pre-ticket or pre-delivery). Resolve the base with `git rev-parse`.
Only explicit `--staged` needs no base.

| Scope | Evidence |
| --- | --- |
| Committed branch | `git diff <base>...HEAD` and `git log <base>..HEAD --oneline` |
| Active worktree | `git diff <base>` including staged and unstaged edits |
| Staged only | `git diff --cached` (HEAD to index), excluding unstaged and untracked files |

For worktrees include all task-owned untracked files. Exclude unrelated edits. Prioritize
behavior and security. Check shipped changes, acceptance baselines and resolved dependency
versions, sources and integrity even with unchanged manifests. Only verified mechanical changes
to generated files, snapshots or lockfiles may skip detailed review. Justify exclusions in `CHECKS_NOT_RUN`.

- Intentionally empty package → `NO CHANGES`. Missing required base → `BLOCKED`.
- Standalone review without confirmed requirements → Spec `NOT RUN`. Delivery still needs acceptance.
- Apply `rules/02-implementation.md` to shared logic. Unrequested changes fail Spec even with green tests.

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

For behavior changes, including agent instructions, Standards must design and run a counterexample
and control through the real entry point. Use the frozen candidate (index only for `--staged`)
in an authorized disposable copy or isolated runner. Keep the reviewed tree untouched.
No secrets or external writes. For pure prose or formatting, justify omitting probes
and run document checks.

Record candidate, command, matched case, assertion, expected and actual results, exit code
and raw evidence. Reproduce behavioral findings.

For a non-unique result, show identical visible inputs requiring different correct results.
Clear it only if requirements permit the fallback and a real test confirms it is reasonable.
Still test decidable cases and prohibited behavior.

## Report and recheck

Report mode, base, scope source, omissions and risks. Separate findings by axis and severity.

Any confirmed defect → `FAIL` (**Critical** or **Important**). For each, cite the requirement,
confirmed contract or protected baseline behavior. Give repro input, control, expected result with
source and actual difference. Preferences or conjecture alone never justify `FAIL`.

Otherwise `BLOCKED` for a pending key decision, missing input without approved handling or
unverified requirements (including acceptance and preservation). Missing or unsafe execution,
zero matches, skips or inconclusive required evidence also block. List gaps or questions.

- **Critical** — correctness, security, authorization, data loss or corruption, unrequested
  breaking behavior or missing core requirements.
- **Important** — failure paths, scope creep, unrequested changes, misleading or weakened
  checks, hard rule violations or demonstrated maintenance risks.
- **Minor** — advice and clarity improvements.

Fix blockers or supply objective counterevidence for independent recheck. The implementer
cannot clear them. Escalate disputed findings with evidence for explicit user decision.
Use the same base and updated package. Recheck affected axes, both when scope, shared behavior
or assumptions change. Reuse valid evidence for unchanged inputs.

After repair replay affected tests and accumulated counterexamples with controls. Compare by case.
New failures and regressions each block clearance. Preserve confirmed failures as regression
tests where feasible. Review never replaces acceptance or required verification.

If blockers persist or alternate after two review-fix rounds, stop patching. Route repeated
defects to `skills/systematic-debugging/SKILL.md` and unresolved trade-offs to the user.
