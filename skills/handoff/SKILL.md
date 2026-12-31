---
name: handoff
description: Create redacted handoff doc for an explicit fresh session.
---

# Handoff

Use only for an explicitly requested or accepted fresh session. Natural language, `/handoff`
and `$handoff` all count. Use compaction for continuing the same conversation.

## Write one private Markdown file

1. Resolve the OS temp directory at runtime. Create a unique user-only directory and verify
   isolation before writing. On POSIX use `0700`. On Windows use profile temp
   (`os.tmpdir()` or `%TEMP%`), removing inheritance and granting only the current user full
   control with `icacls` where shared. Stop if privacy cannot be verified. Never use a guessed
   path, the repo, tracker or home directory as the destination.
2. Use a unique name and exclusive creation (`wx` or `O_CREAT | O_EXCL`). Never overwrite
   or follow an existing path. Restrict access before writing (`0600` or inherited user-only ACL).
3. Record objective, next focus, progress, decisions, constraints, permissions, blockers,
   open decisions, risks, relevant repository/worktree/branch, verification results and next actions.
   Include only necessary skills under `Suggested skills`. Link durable artifacts by exact path,
   URL, commit or ticket ID and explain relevance instead of copying them.
4. Mark uncertainty. Redact credentials, tokens, private keys, personal data and sensitive output.

## Return and stop

Verify readability. Give the exact path, next focus, omissions and instructions to open a fresh
session with that path. The new session reads the document, deletes it and its empty private
directory, verifies both removals, then enters `skills/using-superpowers/SKILL.md` and reads
the suggested skills from disk before acting. End the old workflow.
