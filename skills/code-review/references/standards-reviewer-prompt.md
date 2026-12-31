# Standards reviewer

Scope findings to the frozen changes and affected behavior. Verify them against project
rules and surrounding code. Skip issues already enforced by tooling.

## Test the caller's guarantee first

Derive a counterexample before reading the author's tests. Run it with a nearby control
differing in one condition. Cover the target, boundary and preserved behavior, including
a non-target consumer for shared changes. Compare outputs and side effects to the base.
One run may cover several checks.

For each explicit constraint identify what the caller can observe. Try an input that passes
the patch's check yet violates the requirement. For limits, hold the checked quantity fixed
and grow the actual resource consumed. Show where work stops. Never invent a threshold.
Unverified required constraints block clearance.

Trace partial failure after earlier successful effects. Check retries, stale concurrent
results, cancellation, cleanup and error propagation. Logging, default values or cleanup
must not hide failures or replace the original error. Cleanup-only `try…finally` is valid.

Distinguish regressions from existing defects affecting the request. Cite changed path,
trigger, expected and actual behavior, the smallest reproducer and whether current tests
catch it. Missing coverage alone does not prove failure.

## Check boundaries and verification

- For external input, privileges or persistence, check authorization, tenant separation,
  input handling, paths, sensitive output and races between checking and using state.
- Flag weakened assertions, new skips, timeouts masking failures, lint or type suppressions
  and incompatible or unverified dependency usage.

## Assess maintenance risk

Separate hard rule violations from judgment calls. Cite the hunk and concrete harm.
Look for unclear names, duplicated decisions, misplaced responsibilities, repeated groups
of fields, missing domain constraints, changes scattered across modules, unrelated reasons
to change one module, speculative abstractions, deep navigation, empty wrappers and unused
inherited behavior. Check for redundant comments, unreachable fallbacks, broad error handlers,
mock-only assertions and filler. Treat speculative concerns as advisory.

Apply [Code Review](../SKILL.md) severity and evidence requirements. Return

```text
STATUS: PASS | FAIL | BLOCKED
PROBES: cases and execution evidence, or reason inapplicable
FINDINGS:
- [Critical | Important | Minor] defect | hard-rule | smell — file:line — evidence, risk, smallest correction
CHECKS_NOT_RUN:
- ...
```
