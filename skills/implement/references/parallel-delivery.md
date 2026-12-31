# Parallel Delivery

Use [ticket delivery](ticket-delivery.md) for eligibility, claims, permissions and final
branch checks. The controller owns selection, isolation, review, integration, tracker
changes and user communication.

## Select and isolate

Choose at least two approved, unclaimed `ready-for-agent` tickets on the unblocked
frontier. Each must fit one fresh context. Explain why parallel work helps. If dependencies,
files, migrations, release boundaries or external state overlap or are uncertain, work
serially. Never create extra tickets to fill slots.

Read full tickets and blockers. Under `rules/05-git-workflow.md` create a clean integration
worktree and a separate branch and worktree per ticket at one recorded base. Record paths.
Keep the integration worktree free of unrelated changes. It is the only delivery target.

## Dispatch

Give each fresh subagent its full ticket, absolute worktree path, base, purpose, confirmed
interfaces and completed blockers. No separate plan or code skeleton.

```text
Implement only this ticket. Discover the files yourself. Use test-driven-development for
behavior changes. Stop on a consequential decision and return it to the controller.
Do not stage, commit, push, open a PR, change the tracker or perform external writes.
Leave the complete diff in your worktree. Run focused verification. Return DONE, BLOCKED
or NEEDS_DECISION with changed and new files, tests, RED/GREEN evidence and remaining risks.
```

Return unresolved choices to `using-superpowers`.

## Review, Integrate and Resolve

1. Verify and independently review each completed working tree against its ticket using
   `skills/code-review/SKILL.md`. Include staged, unstaged and task-owned untracked files.
2. For passing tickets, generate a binary diff from the recorded base. Append
   `git diff --binary --no-index` patches for new untracked files. Use three-way patch
   application in the integration worktree. Never copy files between worktrees.
3. Confirm all intended files and edits, run `git diff --check` and the affected integration
   checks. Conflicts or regressions leave the ticket in progress with its diff intact.
4. After all selected tickets are integrated, independently review the complete integration
   worktree against the common base and every selected ticket. Run combined verification.
   No ticket may close before both gates pass.
5. Update only passing integrated tickets under the single-ticket authorization rules.
   Refresh dependencies after each closure and return to the router. Keep the integration
   diff and worktree pending separate authorization for further Git actions.
