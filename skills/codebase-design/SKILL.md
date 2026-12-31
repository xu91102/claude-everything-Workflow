---
name: codebase-design
description: Rethink module ownership and interfaces or audit architecture read-only.
---

# Codebase Design

Design deep modules that hide complex behavior behind a small interface. Place seams where
implementations can change without requiring callers to change.

## Design checks

1. Trace affected callers. Separate required behavior, errors, ordering and side effects
   from assumptions inherited from the current implementation.
2. If this requirement had existed from day one, who would own the data and decisions?
   What would callers need to know? Compare that design with the current one. If a module
   vanished, would complexity disappear or spread to callers?
3. For consequential choices, compare at least two materially different interfaces.
   Prefer the one that keeps policy in one place and reduces caller coordination.
   Add an adapter only where implementations actually vary.
4. Trace the impact on callers, types, tests, docs and examples. Recommend the smallest
   compatible step within scope and how to verify old and new behavior through the caller's interface.

Use [dependency guidance](references/deepening.md) for module merges or dependency changes and
[compare interfaces](references/design-it-twice.md) for independent exploration of alternatives.

## Audits

- Only on explicit request, audit high-churn areas for shallow modules, pass-through layers
  and leaked ordering or error handling. Report evidence and recommendations read-only.
- For bloated instructions or architecture docs, follow the [context audit](references/context-audit.md).

## Handoff

Explain the trade-off, caller impact, migration and verification in the current task's output.
Return unresolved user decisions to `skills/using-superpowers/SKILL.md`. Design advice alone
does not authorize implementation or saving a decision.
