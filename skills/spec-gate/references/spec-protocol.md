# Spec Gate Protocol & Outcomes

Use for decision conflicts, outcome fields and tracker publication.

## Blocking Contract

Return the blocking outcome below. Derive a stable `decision_id` from the decision subject, independent of wording.

This ends only the current Spec drafting call. Return the outcome to `skills/using-superpowers/SKILL.md`
for continuation within the authorized task. Do not ask a question, generate options, choose for the user,
add `resume_target`, or invoke grilling here.

Reopen a confirmed decision only on recorded reversal evidence or an invalidated premise.
If the same `decision_id` blocks again without either, report a `Spec Gate contract conflict` and stop.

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

## Outcomes

Return exactly one of:

```text
READY_FOR_USER_REVIEW
- spec_path
- self_review_checks
- non_blocking_risks

BLOCKED_BY_UNRESOLVED_DECISION
- decision_id
- blocking_reason
- known_constraints
- evidence

NOT_APPLICABLE
- reason
```

`READY_FOR_USER_REVIEW` does not mean approved. `NOT_APPLICABLE` returns routing responsibility without recommending another Skill.

## Examples

- A clear breaking public API migration goes directly to Spec drafting and user review.
- An API migration with an unresolved compatibility policy returns the blocking contract before writing the document.
- A low-risk typo or configuration edit returns `NOT_APPLICABLE` unless a formal Spec was requested.
