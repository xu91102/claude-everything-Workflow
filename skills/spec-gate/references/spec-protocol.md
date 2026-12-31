# Spec Gate Protocol & Outcomes

Read only when returning a blocking outcome, publishing to a tracker, or formatting Spec Gate return contracts.

## Blocking Contract

Use a stable `decision_id` derived from the decision subject, not from the current wording. Return exactly:

```text
BLOCKED_BY_UNRESOLVED_DECISION
- decision_id
- blocking_reason
- known_constraints
- evidence
```

This ends only the current Spec drafting call. Return the outcome to `skills/using-superpowers/SKILL.md`
for continuation within the authorized task. Do not ask a question, generate options, choose for the user,
add `resume_target`, or invoke grilling here.

If the same `decision_id` already has a confirmed resolution and evidence has not changed, report a `Spec Gate contract conflict` and stop. Reopen it only when reversal evidence appears or a foundational premise becomes invalid.

## Tracker Publication

Read `docs/agent-workflow/project-context.md` when it exists:

- For a configured local tracker, copy the approved Spec to its configured feature `spec.md` path,
  preserving the local-only policy.
- For an external tracker, show the exact repository/project, title, body source and labels; publish
  only after explicit confirmation of that external write. Apply the configured `ready-for-agent`
  label when the tracker contract defines it.
- If no tracker is configured, keep the approved local artifact and report `tracker: not configured`.

Record the local path and optional tracker reference together so `to-tickets` can consume one canonical
approved source. Publication does not authorize tickets, implementation, commit or PR creation.

After approval/publication, return control to `skills/using-superpowers/SKILL.md`; do not invoke
planning directly.

## Outcomes

Return exactly one of:

```text
READY_FOR_USER_REVIEW
- spec_path
- independent_review (reviewer, reviewed version, counterexample and result)
- self_review_checks (legacy field for draft checks only, never grants clearance)
- non_blocking_risks

BLOCKED_BY_UNRESOLVED_DECISION
- decision_id
- blocking_reason
- known_constraints
- evidence

REVIEW_BLOCKED
- missing_review_or_evidence

NOT_APPLICABLE
- reason
```

`READY_FOR_USER_REVIEW` does not mean approved. `NOT_APPLICABLE` returns routing responsibility without recommending another Skill.

## Examples

- A clear breaking public API migration goes directly to Spec drafting and user review.
- An API migration with an unresolved compatibility policy returns the blocking contract before writing the document.
- A typo, copy update, or reversible configuration edit returns `NOT_APPLICABLE`.
