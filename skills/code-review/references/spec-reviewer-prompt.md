# Spec reviewer

Use the [frozen scope and review rules](../SKILL.md). If no confirmed requirements
exist, return `NOT RUN`. Inspect affected callers, contracts and tests read-only.

Check for missing, partial or incorrect behavior, scope creep and unintended effects on
other callers. Verify each required acceptance and preservation check against the evidence.
Flag weakened or bypassed verification. Omit style opinions.

Cite the exact requirement and implementation location for each finding.

```text
STATUS: PASS | FAIL | NOT RUN | BLOCKED
FINDINGS:
- [Critical | Important | Minor] Spec:line; file:line — requirement, gap, impact, smallest correction
CHECKS_NOT_RUN:
- ...
```
