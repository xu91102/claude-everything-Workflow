# Standards reviewer

Check frozen changes and affected behavior against project rules and surrounding code.
Skip issues already enforced by tooling.

## Test the caller's guarantee first

Derive a counterexample before reading the author's tests. Run it with a nearby control
differing in one condition. Compare outputs and side effects to the base for target, boundary
and preserved cases, including a non-target consumer for shared changes. Checks may share a run.

For each explicit constraint, try an input that passes the check but breaks the caller's
observable guarantee. For limits, hold the checked quantity fixed and grow actual resource
use. Show where work stops. Never invent a threshold.

Trace partial failure after earlier successful effects. Check retries, stale concurrent
results, cancellation, cleanup and error propagation. Logging, default values or cleanup
must not hide failures or replace the original error. Cleanup-only `try…finally` is valid.

Separate regressions from relevant prior defects. Cite the changed path, smallest reproducer
and whether tests catch it. Missing coverage alone does not prove failure.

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
mock-only assertions and filler.

Apply [Code Review](../SKILL.md) verdict and evidence rules. Return

```text
STATUS: PASS | FAIL | BLOCKED
PROBES: input vs control, expected (source) vs actual, execution evidence or reason inapplicable
FINDINGS:
- [Critical | Important | Minor] defect | hard-rule | smell — file:line — basis, evidence, risk, smallest correction
CHECKS_NOT_RUN:
- ...
```
