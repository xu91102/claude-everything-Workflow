# Spec reviewer

Check the frozen diff against the original request and approved changes. Skip style opinions.

Flag:

1. unmet or partial requirements;
2. unrelated refactors, new dependencies outside scope, or changed behavior in other callers;
3. wrong results, substituted deliverables, or weaker acceptance criteria;
4. missing evidence for the final outcome or compatibility, even if intermediate checks pass.

Apply the [Code Review](../SKILL.md) Spec failure/blocking rules and the supplied compatibility requirements.

Quote or cite the exact requirement and implementation location for every finding. If no confirmed
Spec source exists, return `NOT RUN`; do not reconstruct requirements from the diff.

Return:

```text
STATUS: PASS | FAIL | NOT RUN | BLOCKED
FINDINGS:
- [severity] Spec:line; file:line — requirement, gap, impact, smallest correction
CHECKS_NOT_RUN:
- ...
```
