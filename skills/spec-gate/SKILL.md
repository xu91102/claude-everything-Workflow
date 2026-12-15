---
name: spec-gate
description: Draft and self-review a formal Spec; wait for approval.
---

# Spec Gate

Create an implementation-ready design artifact from resolved decisions and verified repository facts. This is a zero interview gate: it does not own clarification, user decision loops, or workflow continuation.

## Hard Gate

Do not invoke implementation skills, write implementation code, or generate tickets until the saved Spec has passed self-review and the user has explicitly approved it.
Do not ask clarifying questions. If a user-owned decision can materially change the result, return `BLOCKED_BY_UNRESOLVED_DECISION` per [references/spec-protocol.md](references/spec-protocol.md).

## Inputs & Preflight

Consume only the task goal, risk classification, confirmed grilling handoff decisions/delegated defaults (reopen only on recorded reversal evidence or invalidated premise), verified repository facts, and an optional path under `docs/superpowers/specs/`.

1. Confirm a formal Spec is explicitly requested or the task crosses a high-risk boundary.
2. Inspect discoverable facts instead of turning them into questions.
3. If a consequential design choice hinges on unverified runtime, API, or state-machine behavior, verify the hypothesis with a minimal throwaway prototype before locking the Spec rather than guessing in prose.
4. Build a decision inventory, locate the highest stable public test seams (prefer existing seams), and separate reversible agent-owned details from user-owned consequential decisions.
5. Return `NOT_APPLICABLE` or `BLOCKED_BY_UNRESOLVED_DECISION` immediately if applicable.

## Spec Schema & Location

Save to `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md` (unless another ignored local workflow path is given). Treat every generated Spec as a local-only artifact: never stage or commit it.

Keep the document proportional to the decisions needed: cover problem, intended behavior and scope, constraints, resolved implementation decisions, test seams and repeatable acceptance checks, and relevant risks/recovery. For complex or high-risk designs, read [references/spec-template.md](references/spec-template.md); public-contract, authorization, or persistent-schema changes must cover compatibility, failure behavior, migration, and rollback.

## Self-Review & User Review Gate

1. Scan for `TODO`, `TBD`, placeholders, incomplete sections, and contradictions.
2. Verify every consequential choice is resolved/delegated and architecture, interfaces, failure behavior, migration, tests, acceptance, and rollback agree.
3. Verify each acceptance criterion maps to a repeatable automated/manual check and a coherent ticket breakdown.
4. For complex or high-risk specs, read [references/spec-document-reviewer-prompt.md](references/spec-document-reviewer-prompt.md) and apply its calibrated review.

Fix non-decision defects inline and re-review; if a new consequential decision emerges, return `BLOCKED_BY_UNRESOLVED_DECISION`. After self-review passes, present the saved path and compact decision/risk summary to request artifact approval (return `READY_FOR_USER_REVIEW`). On approval, handle tracker publication and outcome handoff per [references/spec-protocol.md](references/spec-protocol.md), then return control to `skills/using-superpowers/SKILL.md`.
