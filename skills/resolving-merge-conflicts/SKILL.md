---
name: resolving-merge-conflicts
description: Resolve active merge/rebase conflicts hunk by hunk.
---

# Resolving Merge Conflicts

1. Inspect the active merge or rebase, its base, pending commits and conflicting paths.
   Trace each side's intent through history, diffs, tests, issues, PRs and contracts.
2. Resolve each hunk preserving both intents where compatible. Otherwise follow the stated
   goal and documented contract, explain the trade-off and avoid unrelated changes.
3. Check for semantic conflicts outside markers, including renames, duplicate migrations,
   mismatched schemas, tests and configuration.
4. Run project formatting, type, test and build checks by risk. Fix only integration failures.
   Report resolved files, decisions, verification and remaining risks.
5. Stage, commit or continue only with authorization for that action. Otherwise list the
   exact pending commands. Never discard either side via destructive checkout, broad clean,
   `git reset --hard` or `--abort` as a shortcut.
