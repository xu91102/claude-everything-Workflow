---
name: grilling
description: Challenge a plan, clarify consequential decisions, or sharpen/reframe a prompt.
---

# Grilling

Stay read-only. Clarify the consequential user decision, leaving reversible implementation
details to the agent. High risk alone does not require an interview.

## Sharpen or reframe (explicit request)

Only when the user explicitly asks to sharpen or deepen a task, map expert vocabulary
(reframe), or rewrite a task prompt, follow [sharpen and reframe](references/sharpen-and-reframe.md)
directly instead of running a one-question interview. Do not enter this mode during an
ordinary decision interview or when resolving `Open user decisions` inline.

## Start from first principles

- Separate the desired outcome from the proposed solution. Derive an observable success
  check, what must stay true, and which assumption matters most by priority and failure cost.
- Check raw primary artifacts (code, docs, logs, decisions and history) rather than
  pre-digested summaries. Resolve empirical questions with the smallest authorized read-only
  probe or in-memory prototype. Report gaps and impact if blocked.
- Honor confirmed choices and delegated defaults. Reopen only on recorded reversal evidence
  or an invalid premise. A new preference or alternative alone changes nothing.
- When a request is colloquial or vague, translate it into the 2–4 domain terms, standard
  problem framing and verifiable criteria that most change the outcome (explaining terms inline,
  without widening scope). Only pause to disambiguate when 2–3 materially different problem
  interpretations exist; skip for clear tasks.

## Ask one question at a time

Start with the most consequential gap. Wait for the answer and reassess after each new fact.
See [interview examples](references/interview-examples.md) for difficult cases.

- **Unclear intent** — Ask an open-ended question about the pain or failure in the user's words.
  Give no options, example answers or recommendations. State a strongly supported guess tentatively.
- **Questionable premise** — Explain the specific conflict, separating evidence from inference.
  Confirm the problem and need before comparing solutions.
- **Open value** — Ask for the missing constraint without suggesting a number, range or tier.
- **Finite choice** — Compare two or three viable, mutually exclusive options by trade-off.
  Recommend one with reasons and reversal evidence. Flag weak evidence. If only one works, explain why.

Accept the answer. “You decide” delegates only this choice. Use the recommended default unless
new evidence invalidates it, or justify a new default if none exists. Silence grants nothing.
If the user stops, list unresolved decisions and stop.

## Handoff

Inline, return as soon as the blocker clears, without another confirmation.
When resolving `Open user decisions` from sharpen/reframe inline, settle only those preference
choices without re-running sharpen/reframe or rewriting the prompt.
For an explicit grilling session, follow consequential branches to resolution or delegation.
At the shared-understanding check, summarize goal, scope, exclusions, choices, acceptance and risks.
Ask for confirmation and wait. This grants no Spec approval, implementation or publication rights.

```text
Goal: <user outcome and observable check>
Constraints: <invariants, priority and failure cost>
Open assumptions: <what would disprove each, omit if settled>
Route context:
- Risk classification:
- Resume target:
Resolved decisions:
- Decision: <accepted value>
  Reversal evidence: <condition for reopening>
Delegated defaults:
- Default: <accepted default>
  Reversal evidence: <condition for reopening>
Rejected alternatives:
Remaining risks:
```

Return the updated handoff to `skills/using-superpowers/SKILL.md` with the original classification.
Set `resume_target: spec-gate` only for high-risk or formal work. The router owns continuation.
