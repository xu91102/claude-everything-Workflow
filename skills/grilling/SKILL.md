---
name: grilling
description: Challenge a plan or clarify consequential user decisions one question at a time.
---

# Grilling

## Boundary

- Check relevant decisions, code, docs, logs and history first. Resolve empirical unknowns with the smallest authorized read-only probe or in-memory prototype. If blocked, report the gap and its impact. Never ask the user to guess technical facts.
- Ask only about user intent or decisions that materially affect the goal, scope, architecture or acceptance. Handle reversible implementation details yourself. High risk alone does not trigger an interview.
- Stay read-only. Do not generate or approve a Spec, implement code or own workflow continuation.

## Existing Confirmed Handoff

Treat confirmed decisions and delegated defaults from an existing handoff as approved input. Do not re-ask them.

Reopen one decision only when its recorded reversal evidence appears or an underlying premise is invalidated. A merely available alternative or changed agent preference is not new evidence.

## Interview Loop

Address the most consequential gap. Skip settled points. Start from first principles. Separate the outcome from the proposed solution. Derive the smallest
observable success check and what must stay true from facts and user constraints. Challenge the
costliest assumption first. Resolve conflicts by explicit priorities and failure cost, asking only
when the trade-off belongs to the user. Ask at most one question per turn and wait.

| Gap | Response |
| --- | --- |
| Unclear intent | Ask an open-ended question in the user's words about the pain, motivation or what would count as failure. Give no options, example answers or recommendations. Avoid assuming an experience. If context strongly suggests the goal, first state it in one tentative sentence for correction. |
| Questionable premise | Point out the specific conflict, blind spot or untested assumption that could change the plan. Distinguish evidence from inference. Check whether the feature is needed and agree on the problem before discussing solutions. |
| Clear goal, open value | Ask directly for the missing user constraint (such as a budget cap) without suggesting values, ranges or tiers. |
| Clear goal, finite user choice | Only compare options when real, mutually exclusive alternatives exist. Present two or three viable choices with trade-offs, a recommendation, rationale and reversal evidence. Mark recommendations based on weak evidence as tentative. If only one path is viable, recommend it directly and explain why. |

Reassess after each answer or new fact. Prune irrelevant branches and return to open discovery if the goal becomes unclear. For difficult cases, see [interview examples](references/interview-examples.md).

- Accept the user's choice without repeated persuasion. Record what would reopen the accepted choice, even when it differs from the recommendation.
- On “you decide,” adopt the recommended default for that choice only and mark it delegated. Keep the prior recommendation unless new evidence invalidates it. If none exists, justify the default you choose. Silence grants nothing.
- If the user ends the session, stop and list unresolved decisions.

## Modes

### Inline uncertainty mode

Resolve only the router's blocking decision. As soon as it is settled or delegated, return the handoff without another confirmation.

### Explicit grilling session

When asked to “grill me” or challenge an idea, follow consequential branches until resolved or delegated. At the shared-understanding gate, briefly summarize the goal, scope, exclusions, decisions, acceptance criteria and remaining risks. Ask for confirmation and wait. Confirmation establishes understanding only. It grants no Spec approval or permission to implement or publish.

## Handoff

All cross-Skill results use this structure:

```text
Goal: <user outcome and observable check>
Constraints: <invariants, priority and failure cost>
Open assumptions: <what would disprove each, omit if settled>
Route context:
- Risk classification:
- Resume target:
Resolved decisions:
- Decision: <accepted value>
  Reversal evidence: <evidence or condition that reopens it>
Delegated defaults:
- Default: <accepted default>
  Reversal evidence: <evidence or condition that reopens it>
Rejected alternatives:
Remaining risks:
```

Return to `skills/using-superpowers/SKILL.md` with the router's original classification. Low-risk work returns for direct or narrow routing. Set `resume_target: spec-gate` exactly when classified high-risk/formal. After `BLOCKED_BY_UNRESOLVED_DECISION`, return the resolved decision and updated handoff for a fresh Spec Gate call. Never call Spec Gate directly, resume incomplete drafting or approve the Spec.
