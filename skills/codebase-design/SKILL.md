---
name: codebase-design
description: Module design, architecture/rule audits, decision history.
---

# Codebase Design

Design deep modules around clear seams: substantial behavior behind a small interface, placed at a clean seam and tested
through that interface.

## Vocabulary

Use these terms consistently:

- **Module**: anything with an interface and implementation, at any scale.
- **Interface**: everything callers must know: signature, invariants, ordering, errors, configuration
  and relevant performance behavior.
- **Implementation**: behavior hidden inside the module.
- **Depth**: leverage provided per unit of interface a caller must learn.
- **Seam**: a place where behavior can change without editing the caller.
- **Adapter**: a concrete implementation that fills a role at a seam.
- **Leverage**: capability reused across callers and tests.
- **Locality**: change, knowledge and verification concentrated behind one interface.

Avoid substituting vague terms such as “component”, “service”, “API” or “boundary” when the design
question is specifically about a module, interface or seam.

## Design Checks

1. Define the caller-visible behavior and constraints.
2. Locate the current seam and list what leaks across it.
3. Apply the deletion test: if the module vanished, would complexity disappear or spread into callers?
4. Reduce methods, parameters, ordering knowledge and configuration callers must carry.
5. Hide policy and orchestration behind the interface while preserving observable behavior.
6. Treat the interface as the test surface; tests and callers should cross the same seam.
7. Introduce an adapter only when something actually varies. One adapter is hypothetical; two make a
   seam real.
8. Compare at least two materially different interfaces when the decision is consequential.

## Dependency Strategy

Read `references/deepening.md` when merging shallow modules or changing dependencies. Read
`references/design-it-twice.md` when alternative interfaces need independent exploration.

## Read-Only Architecture Audit

When the user explicitly requests an architecture-health audit, inspect high-churn subsystems for
shallow modules, pass-through layers, or leaked ordering/error invariants and report evidence-backed
deepening candidates without modifying files.

## Decision History

For “why was this chosen?”, trace the introducing change and later revisions with `git log -S`
or path history. Check the corresponding PR discussions or decision records. Cite each documented
reason separately from inference and unknowns. Current behavior alone cannot establish past intent.
Answer read-only and skip the design template.

## Context & Rules Audit

When auditing bloated `AGENTS.md`, rules, or project docs in a repository, follow the 4-step
inventory, shift-left, and blinded ablation guide in [references/context-audit.md](references/context-audit.md).

## Output

Before delivering an interface proposal, map the user goal, invariants and failure cost to
caller-visible checks. Require PASS from a fresh read-only agent using the independent review
in `skills/spec-gate/references/spec-document-reviewer-prompt.md`. Test the proposal against
a counterexample from an actual caller. Reuse a verdict for identical inputs. History queries
and audits without a proposed design skip this gate.


```text
Module:
Current interface and seam:
Leaked complexity:
Proposed interface:
Hidden implementation:
Adapters:
Depth / leverage / locality:
Test surface:
Compatibility and migration:
Open consequential decisions:
```

Return unresolved user decisions to `skills/using-superpowers/SKILL.md`. Do not implement or persist
an architectural decision unless the active workflow authorizes it.
