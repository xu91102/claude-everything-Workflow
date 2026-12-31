# Sharpen and Reframe

Use only when explicitly requested (natural language requests to sharpen/deepen a task, map
expert vocabulary or reframe a problem, or rewrite a task prompt). Make the task deeper, not
bigger. Stay read-only apart from opening sources. Start from the user's own files, code and
description, not a summary.

Run the requested sections directly in one pass without switching into a multi-turn interview.
Run Deepen, Reframe and Rewrite in order. If the user asks only to sharpen, run Deepen and
Rewrite. If the user asks only to reframe, run Reframe and Rewrite.

## Deepen

1. Say what a top professional in this field would do here that the user is not asking for.
2. Name the rawest material they would start from instead of what has already been digested.
3. Name the specific methods and tools they would use.
4. Say what, other than the agent or the user, would show the result is right.

## Reframe

If the description could name more than one problem, first list the two or three problems it
could be, each with the one term that names it and the sign that would tell it apart from the
others. Then continue with the most likely one and say why you picked it.

1. Give 8 to 12 terms, ranked by how much each would change what gets built. For each, give the
   word and its meaning in one plain sentence, the part of the description it names, one real
   project, paper or system that uses it that way, with a link, and what it lets the user ask
   an agent for.
2. Pick 2 or 3 neighboring fields that solved the same shape of problem under other names. For
   each, say what carries over, where the analogy breaks, and which terms come back.
3. Name what the user did not mention but should care about.

Open every link and confirm it uses the term that way. Cut any citation you cannot confirm.
If sources cannot be opened, say so instead of guessing. No padding.

## Rewrite

Rewrite the user's prompt or description using the sections run above (the deeper task from
Deepen, the new words from Reframe, or both). Have the rewritten prompt ask the agent to
prototype any choice an experiment can settle and recommend an option based on what it
observed. Leave product or preference choices that no experiment can settle to the user.
Write the rewritten prompt for the target task itself, without repeating sharpen/reframe meta-instructions.

## Handoff

Return to `skills/using-superpowers/SKILL.md`. The rewritten prompt grants no implementation,
scope or external writes.

```text
Rewritten prompt: <prompt>
Experiment-settled choices: <choice -> prototype to run, omit if none>
Open user decisions: <preference choices, omit if none>
Dropped citations: <terms whose source could not be confirmed, omit if none>
```
