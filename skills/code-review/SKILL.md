---
name: code-review
description: Independent read-only diff review; dual-axis for high risk.
---

# Code Review

Review depth belongs here; callers supply the scope, base, risk and available evidence.
In both modes the Standards reviewer looks for observable defects first, then checks rules and design.
Keep this work within the existing review axes.

## Pin the review package

1. Resolve the user-supplied or caller-recorded base with `git rev-parse`. A pre-delivery/pre-ticket base
   is valid input. Never invent a missing base; explicit `--staged` review needs none.
2. Select the package:
   - committed branch: `git diff <base>...HEAD` and `git log <base>..HEAD --oneline`;
   - active worktree: `git diff <base>` includes committed changes and tracked staged and unstaged edits;
   - staged-only: `git diff --cached`.
3. Include task-owned untracked files in full; exclude unrelated dirty files explicitly. On large
   diffs, prioritize behavior and security. Skip line-by-line review of generated artifacts, lockfiles,
   and build snapshots only for verified mechanical changes. Check changes to resolved dependency
   versions, sources, and integrity even when manifests are unchanged. Review changes to shipped
   behavior and acceptance baselines directly. List skipped files and reasons under `CHECKS_NOT_RUN`.
   If a critical change cannot be verified, return `BLOCKED`.
4. Use the original user request, including user-approved Spec/ticket and scope changes, as the scope
   authority. An implementer's plan or summary cannot broaden it. Only then inspect tracker references
   or matching durable documents if needed.
   Do not ask again for a base or scope the caller already supplied. Never infer requirements from the diff.
5. Missing base or required acceptance evidence is `BLOCKED`. An intentionally empty package is `NO CHANGES`.
   For a standalone review with no confirmed requirements, report the Spec axis as `NOT RUN` without
   requiring an extra user confirmation; implementation completion still requires its acceptance criteria.

For local fixes touching shared logic, apply the preservation requirements in `rules/02-implementation.md`.
Unrequested behavior changes fail the Spec axis even if all tests pass; missing required preservation
evidence is `BLOCKED`, not `PASS`.

## Select review depth

`--mode auto` is the default. Always delegate review to a fresh independent read-only subagent (`independent` or `dual`), selected by risk and verification evidence, not file count, model generation or confidence. State the selected mode and reason briefly.

| Mode | Trigger | Execution |
| --- | --- | --- |
| independent | Standard changes with clear scope and verification evidence (including read-only queries, backward-compatible extensions, or docs/config updates), or an explicit user request for single-subagent review | One fresh read-only subagent checks Standards and Spec against the same frozen package |
| dual | High-risk changes touching authorization/security boundaries, persistent schema/data migrations or destructive writes, irreversible/destructive operations, or breaking public contract changes; core behavioral changes lacking credible automated verification; repeated unexpected failures; or an explicit request for two isolated axes | Spawn two parallel subagents: separate Standards and Spec reviewers |

`--mode auto|independent|dual` selects the review mode. Do not silently downgrade a `dual`-triggered scope to
`independent`; only downgrade when the user explicitly requests `--mode independent` (or single-subagent review;
record the downgrade and remaining risk in the report), and never override explicit project-mandated review rules.
Reassess if the scope grows or verification exposes a gap. Review never replaces required tests.

The implementing agent must never review its own diff (no self-review mode is offered).
Load the [Standards](references/standards-reviewer-prompt.md) and [Spec](references/spec-reviewer-prompt.md) prompts only for the
reviewer(s) that need them (`independent` receives both; `dual` passes each prompt only to its respective
subagent). Repository standards override smell heuristics. Each independent context receives only the
frozen package, relevant rules, confirmed scope and raw verification commands with exit codes/outputs.
For behavior changes, give Standards the request, caller contract, base and behavior diff first.
Record its independent inputs and expectations before revealing test changes and results, then
review the complete package. Never pass the implementer’s rationale or conclusions. Reviewers stay read-only and scoped to findings in the frozen
package, may read surrounding repository files (callers, contracts, configs, and tests) strictly to verify
claims, and must not influence each other.

Lack of agent capacity is never a reason to fall back to self-review. If parallelism is unavailable during
`dual` review, run dual axes sequentially in fresh isolated contexts. If no independent context is
available, return `BLOCKED`, mark review `NOT RUN`, and do not claim completion.

## Execute a counterexample

For behavior changes, including changes to agent instructions, the Standards reviewer must design
and run a counterexample through the real entry point. Use the exact frozen candidate (index only
for `--staged`) in an authorized disposable copy or direct an isolated runner. Keep the reviewed
tree untouched. No secrets or external writes. For pure prose or formatting, explain why this
does not apply and run the relevant document checks.

Record the candidate, command, matched case, assertion, expected and actual outcomes, exit code
and raw evidence. Reproduce behavioral findings before confirming them. A demonstrated defect
fails review. Missing or unsafe execution, zero matches, skips or inconclusive required evidence
mean `BLOCKED`, even with a green suite. Existing scope and hard-rule checks still apply.

On repair, replay the affected regression suite and accumulated counterexamples with their
controls. Compare by case. New failures and regressions each block clearance regardless of fixes.
Keep confirmed failures as project regression tests where feasible.

## Report and follow-up

Report mode, base and scope source, then separate `Standards` and `Spec` findings with evidence and severity:
- `Critical` (blocking): correctness defect, security/authorization breach, data loss/corruption, unrequested
  breaking behavior, or missing core requirement.
- `Important` (blocking): edge-case or failure-path defect, unrequested non-breaking behavior change or scope
  creep, weakened/misleading verification, hard repository rule violation, or concrete maintainability/AI-slop
  risk on changed paths.
- `Minor` (advisory): non-blocking smell, readability polish, or minor non-behavioral clarity note.

Do not merge or rerank findings across axes. Include checks not run and remaining risks.

Fix `Critical` and `Important` findings before completion. The implementer must never unilaterally clear a
`Critical` or `Important` finding. If a finding appears to be a false positive, do not silently ignore it or
add defensive clutter to appease the reviewer: either supply objective code/test evidence (such as a new
test, exact `file:line` contract, or raw command output — never persuasive rationale) for clearance in an
independent recheck, or leave it blocking and escalate it with that evidence to the user for an explicit
decision. Recheck affected axes against the same base and updated package; rerun both when scope, shared
behavior or review assumptions change. Reuse checks whose relevant inputs are unchanged. If
`Critical`/`Important` findings persist or oscillate after 2 review-fix rounds, stop patching and route
recurring defects to `skills/systematic-debugging/SKILL.md` or escalate unresolved trade-offs to the user. A
task's complete acceptance and required verification remain completion gates. When the same defect class
recurs in a repository, recommend pushing the guardrail down into types, lint rules, tests, or CI checks
instead of adding more prose rules.
