---
name: handoff
description: Create redacted handoff doc for an explicit fresh session.
---

# Handoff

Bridge one context window to a fresh session without copying the repository or mutating project files.

## Preconditions

- Use only for an explicitly requested fresh session. Built-in compaction is for continuing
  the same conversation at a phase boundary.
- Create the handoff only when the user explicitly requests it or accepts a concrete handoff proposal.
  Ordinary language, `/handoff`, and `$handoff` are valid requests; do not require repeated invocation.
- Resolve the operating system's temporary directory with the available runtime and create a unique
  private subdirectory accessible only to the current user; fail closed if isolation cannot be enforced
  or verified. On POSIX, enforce mode `0700`. On Windows, create the subdirectory under the current user's
  profile temp directory (`os.tmpdir()` / `%TEMP%`) and tighten ACLs via `icacls` (remove inheritance and
  grant full control only to the current user) when shared temp locations are used. Do not write the
  handoff into the repository, tracker, home directory, or a guessed path.

## Build the document

Create one uniquely named Markdown file inside that private directory using exclusive creation (`wx` /
`O_CREAT | O_EXCL`) and restrict access to the current user before writing content (mode `0600` on POSIX;
inherited user-only ACL on Windows). Never overwrite or follow an existing path. Include:

1. current objective and intended next-session focus;
2. completed work and current status;
3. confirmed decisions, constraints, and user authorizations;
4. unresolved decisions, blockers, and remaining risks;
5. repository/worktree/branch state when relevant;
6. verification already run and its exact outcome;
7. the smallest concrete next actions;
8. a `Suggested skills` section naming only skills the next session should load.

Do not duplicate content already preserved in Specs, plans, ADRs, tickets, commits, diffs, or research
artifacts. Reference each durable artifact by exact path, URL, commit, or ticket identifier and summarize
only why it matters.

Redact secrets, credentials, tokens, private keys, personal data, and unrelated sensitive output. Do not
invent missing facts. Mark uncertainty explicitly.

## Return contract

After writing, verify that the file exists and is readable. Return:

- the exact path;
- the intended next-session focus;
- instructions to open a fresh session and reference that path;
- instructions for the fresh session to delete the handoff after consumption, remove its now-empty
  private directory, and verify both removals;
- any information intentionally omitted or redacted.

Do not continue the old workflow after returning the handoff. The fresh session re-enters
`skills/using-superpowers/SKILL.md` and loads the suggested skills from disk before acting.
