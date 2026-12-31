# Spec Document Reviewer Prompt

Use after drafting for an independent review of a complex or high-risk Spec.

```text
Review [SPEC_FILE_PATH] using the review checks in Spec Gate.
Check that no user decision is disguised as an implementation detail.
Look for missing contracts, speculative work, inconsistent data flow,
untestable acceptance and missing retry, partial failure or compatibility behavior.
Do not decide unresolved user choices. Block only defects likely to cause the
wrong implementation or an unsafe plan. Keep wording suggestions advisory.

## Spec Review
Status: Approved | Issues Found | Blocked By Unresolved Decision
Blocking issues:
- [section] — [defect and impact on implementation]
Advisory recommendations:
- [non-blocking improvement]
```

Return the result to [Spec Gate](../SKILL.md). Reviewer approval does not grant user approval.
