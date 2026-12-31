---
name: spec-gate
description: Draft and self-review a formal Spec; wait for approval.
---

# Spec Gate

Draft and review only. Do not invoke implementation skills, write production code or
generate tickets before the saved Spec passes self-review and receives explicit user approval.

## Decisions

Return each outcome to `skills/using-superpowers/SKILL.md` using the
[protocol](references/spec-protocol.md).

- Unless explicitly requested or required by a high-risk change, return `NOT_APPLICABLE`.
- Verify repository facts against the goal and risks. Honor confirmed or delegated decisions.
  Check the protocol before reopening a decision.
- Handle reversible details within scope. At any stage, stop on a consequential unresolved
  user choice and return `BLOCKED_BY_UNRESOLVED_DECISION`. Do not interview the user or decide for them.

## Design and save

For open questions of ownership, data model or caller interaction,
apply the [design checks](../codebase-design/SKILL.md) before choosing a solution.
Test consequential runtime, API or state-machine assumptions with a minimal throwaway
prototype before relying on them.

When the request is colloquial, thin or in an unfamiliar domain, anchor it in the 2–4 domain
terms, raw primary artifacts, concrete tools and external verifiable check that most improve
the design without widening scope. Return `BLOCKED_BY_UNRESOLVED_DECISION` if multiple
materially different problem interpretations or a consequential user preference emerge.

Keep the Spec proportional. Record scope, behavior, constraints, decisions, risks and recovery.
Map each acceptance criterion to a repeatable check at the highest stable public interface available.
For public contracts, authorization or persistent schemas, include compatibility, failure
behavior, migration and rollback.

Save locally to `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md` or the supplied ignored
workflow path. Never stage or commit the Spec.

## Review and approval

For complex or high-risk work, use the [template](references/spec-template.md) when drafting
and the [review prompt](references/spec-document-reviewer-prompt.md) when reviewing.
Check for placeholders, gaps, contradictions and unresolved decisions. Verify that interfaces,
failure paths, migration, tests and rollback agree and the work can be split into coherent tickets.
Fix defects and recheck.

Once the review passes, return `READY_FOR_USER_REVIEW` with the saved path and a brief
decision and risk summary. The [router](../using-superpowers/references/process-outcomes.md) requests approval and waits.
