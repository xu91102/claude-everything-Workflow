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

Only the coordinator dispatches reviewers. If you are an assigned reviewer, do not delegate again.
The coordinator sends the relevant review criteria without dispatch instructions. For a fixed
budget, disable nested delegation in the runner and check the event stream. If the runner
cannot bound or account for further calls, stop before dispatch. Never trade away an independent
review, counterexample or required recheck to fit the budget.

`--mode auto` is the default. The coordinator always delegates review to a fresh independent read-only subagent (`independent` or `dual`), selected by risk and verification evidence, not file count, model generation or confidence. State the selected mode and reason briefly.

| Mode | Trigger | Execution |
| --- | --- | --- |
| independent | Standard changes with clear scope and verification evidence (including read-only queries, backward-compatible extensions, or docs/config updates), or an explicit user request for single-subagent review | One fresh read-only subagent checks Standards and Spec against the same frozen package |
| dual | High-risk changes touching authorization/security boundaries, persistent schema/data migrations or destructive writes, irreversible/destructive operations, or breaking public contract changes; core behavioral changes lacking credible automated verification; repeated unexpected failures; or an explicit request for two isolated axes | Spawn two parallel subagents: separate Standards and Spec reviewers |

`--mode auto|independent|dual` selects the review mode. Do not silently downgrade a `dual`-triggered scope to
`independent`; only downgrade when the user explicitly requests `--mode independent` (or single-subagent review;
record the downgrade and remaining risk in the report), and never override explicit project-mandated review rules.
Reassess if the scope grows or verification exposes a gap. Review never replaces required tests.

The implementing agent must never review its own diff (no self-review mode is offered).
Load `references/standards-reviewer-prompt.md` and `references/spec-reviewer-prompt.md` only for the
reviewer(s) that need them (`independent` receives both; `dual` passes each prompt only to its respective
subagent). Repository standards override smell heuristics. Each independent context receives only the
frozen package (base, diff, and task-owned untracked files), relevant rules, confirmed scope, and (for Issue delivery, after probes are sealed)
raw verification commands with exit codes/outputs — never pass the implementer's rationale, self-justifications,
or summary of why the change is correct. Reviewers stay read-only and scoped to findings in the frozen
package, may read surrounding repository files (callers, contracts, configs, and tests) strictly to verify
claims, and must not influence each other.

Lack of agent capacity is never a reason to fall back to self-review. If parallelism is unavailable during
`dual` review, run dual axes sequentially in fresh isolated contexts. If no independent context is
available, return `BLOCKED`, mark review `NOT RUN`, and do not claim completion.

## Require an executed counterexample

For behavior changes (including instructions that change agent behavior), the Standards reviewer
must derive the expected result independently from the original request and caller contract.
Verify the units and scope of limits. Challenge an assumption shared by the patch and its
tests through an existing entry point. A new helper or the author's expectation alone
cannot establish the result. Cover target, preservation and boundary behavior at the caller. For each,
identify the input, expected result, actual assertion and execution evidence.

For Issue delivery, use a fresh reviewer for one Issue and one candidate at a time,
including rechecks. First give each reviewer the request, contract, base, test interface
and complete production diff. Keep test changes in the frozen package for the second step.
Record each reviewer's independently derived inputs and expectations before revealing
existing cases, results, deferred checks, other proposals or prior findings. Wait for
all independent proposals. Never share another axis's conclusions.

Then inspect the full diff, frozen acceptance and prior probes. Merge by input and
expectation, resolve conflicts against the contract and add only missing coverage.
An exact duplicate is no new coverage. Do not invent a gap. Independently exercise
the full set including deferred checks on this candidate before clearance.
Reconcile failed assertions with the actual diff before judging a fix.
Group inputs that share the same failure mechanism. Define the input class by caller
behavior. Vary each relevant condition independently, then combine interacting ones
such as event order and partial state. Include the nearest valid control. Enumerate
small finite combinations. For larger domains, sample boundaries and report uncovered
combinations. Run the set through the caller, keeping each assertion visible even after
a failure. Pass the class rule and actual results into repair and recheck.
Pair opposite decisions at the caller. For each material trigger, hold context
constant and change one condition to show both what must be accepted and what must
be rejected. Start from either direction. Run both, retain both IDs and flag any
missing counterpart. A broad rejection can hide a lost valid result.
Before requesting one repair per axis, report all failing rows together. Rerun the set after changes.
Compare the full original matrix and added probes by case ID. Review PASS cannot override
a failed or missing required check. Reuse matching raw
results on this candidate. One run may cover all three. Probe missing coverage separately. For pure prose or formatting
report why this does not apply and run the relevant document checks.

Run the check on the exact frozen candidate, including task-owned new files, in an authorized disposable
copy. A read-only reviewer may direct an isolated runner and inspect its raw output. Never change
the reviewed tree, use secrets, or perform external writes. Record candidate identity, command,
matched case, assertion, expected vs observed outcome and exit code. Compare the base when needed
to establish a regression. A demonstrated defect fails review. Missing execution, unsafe setup,
zero matches, skipped probes or inconclusive results mean `BLOCKED`, even with a green suite.
Rerun affected probes after edits and check prior passing behavior. Reuse unchanged evidence only.
Never batch Issue reviews. Keep each full diff, inputs, probe and verdict linked to
its own candidate. Missing evidence blocks that task.

Keep the full diff. Return matched counts, failed case IDs, expected vs actual, exit code
and a raw log reference. Fetch specific lines on demand. Reuse evidence only for the
same inputs, command, environment and candidate. A truncated summary cannot prove PASS.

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
behavior or review assumptions change. Reuse checks whose relevant inputs are unchanged. Track failed checks and premises across handoffs.
If the same premise fails the same check twice, stop revisions and directly test a prediction
that could refute it. Replace a disproven approach, isolate the cause if confirmed, or report
`BLOCKED` if inconclusive. Exclude unrelated failures and expected RED. If
`Critical`/`Important` findings persist or oscillate after 2 review-fix rounds, stop patching and route
recurring defects to `skills/systematic-debugging/SKILL.md` or escalate unresolved trade-offs to the user. A
task's complete acceptance and required verification remain completion gates. When the same defect class
recurs in a repository, recommend pushing the guardrail down into types, lint rules, tests, or CI checks
instead of adding more prose rules.
