---
name: spec-gate
description: Draft a Spec for independent review and approval.
---

# Spec Gate

Create an implementation-ready design artifact from resolved decisions and verified repository facts. This is a zero interview gate: it does not own clarification, user decision loops, or workflow continuation.

## Hard Gate

Do not invoke implementation skills, write implementation code, or generate tickets until the saved Spec has passed independent review and the user has explicitly approved it.
Do not ask clarifying questions. If a user-owned decision can materially change the result, return `BLOCKED_BY_UNRESOLVED_DECISION` per [references/spec-protocol.md](references/spec-protocol.md).

## Inputs & Preflight

Consume only the task goal, risk classification, confirmed grilling handoff decisions/delegated defaults (reopen only on recorded reversal evidence or invalidated premise), verified repository facts, and an optional path under `docs/superpowers/specs/`.

1. Confirm a formal Spec is explicitly requested or the task crosses a high-risk boundary.
2. Inspect discoverable facts instead of turning them into questions.
3. If a consequential design choice hinges on unverified runtime, API, or state-machine behavior, verify the hypothesis with a minimal throwaway prototype before locking the Spec rather than guessing in prose.
4. Build a decision inventory, locate the highest stable public test seams (prefer existing seams), and separate reversible agent-owned details from user-owned consequential decisions.
5. Return `NOT_APPLICABLE` or `BLOCKED_BY_UNRESOLVED_DECISION` immediately if applicable.

For behavior-changing Issues or explicit independent acceptance, verify the
frozen acceptance per `skills/implement/references/independent-acceptance.md` before drafting.
Keep its reference in the Spec and send its checks to the independent challenger.

## Spec Schema & Location

Save to `docs/superpowers/specs/YYYY-MM-DD-<topic>-design.md` (unless another ignored local workflow path is given). Treat every generated Spec as a local-only artifact: never stage or commit it.

Derive the design from the user outcome, verified constraints and failure cost, even without a
handoff. Carry forward priorities and falsifiable assumptions. Map each invariant to a decision
and repeatable acceptance check, including any existing behavior that must survive. Compare the
smallest viable option against the proposed solution. Reuse the resolved handoff in the
draft without another interview or recap. Include the actual caller, units of each limit
and a negative case with an observable result. For complex or high-risk designs use
[the template](references/spec-template.md). Public contracts, authorization and persistent schema
changes require compatibility, failure handling, migration and rollback.

## Independent review and approval

Before presenting the saved Spec, delegate [adversarial review](references/spec-document-reviewer-prompt.md)
to a fresh independent read-only agent. Only PASS on this exact version permits
`READY_FOR_USER_REVIEW`. Missing independent review or missing decisive evidence returns `REVIEW_BLOCKED`.
Return user decisions via `BLOCKED_BY_UNRESOLVED_DECISION`. Never approve your own design.
Carry deferred checks in the review result through implementation and independent code review.
Present the path, key decisions, review result and remaining risks for explicit approval. Follow
[the protocol](references/spec-protocol.md) for publication and handoff to the router.
