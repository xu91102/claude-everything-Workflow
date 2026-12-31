---
name: to-tickets
description: Split approved scope into vertical tickets; wait for approval.
---

# To Tickets

Read the approved Spec, issue or conversation and all relevant comments. Use tracker, domain
and label settings from `docs/agent-workflow/project-context.md` or confirmed context.
Missing configuration does not block drafting. Preserve approved choices and return
consequential gaps to the router.

## Split by behavior

Inspect only unfamiliar affected code, domain terms and architecture decisions.
Each ticket should deliver one verifiable user outcome across the necessary layers
and fit one fresh session. Include only real dependencies. Reject cycles, speculative work
and batches split purely by layer. Start with refactoring only when it enables delivery.
For a wide mechanical refactor that cannot stay green in slices, split introduction,
migration and removal into reversible steps.

```markdown
# <NN> — <Title>

**What to build:** <end-to-end behavior>
**Blocked by:** <tickets or None>
**Status:** ready-for-agent

## Acceptance criteria

- [ ] <publicly verifiable behavior>
```

Omit file paths, line numbers, snippets and per-file plans. Keep minimal labeled prototype
evidence only when prose loses a verified state machine, reducer, schema or type constraint.

## Approve and publish

Present the numbered drafts. Ask about acceptance, size, dependencies and any merges
or splits. Wait for approval. Confirm missing targets, labels and permissions.
Publish blockers first.

- Local tracker — Write one file per ticket in the configured feature directory.
- External tracker — Show project, titles, labels and relationship changes. Obtain explicit
  confirmation of those writes. Use native dependencies where supported.

Leave parent issues untouched unless separately requested. Return

```text
TICKETS_PUBLISHED
- source
- tracker
- ticket references
- dependency frontier
- next implementable tickets
```

The frontier contains open, unclaimed, unblocked tickets. Pass approved tickets to
`implement` within the authorized scope without creating another plan.
