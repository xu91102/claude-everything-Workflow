# Interview examples

Use the example that matches the gap. Each question below belongs to a separate turn.

## Intent and failure

“Add offline mode” names a feature. Ask “What prompted you to ask for offline mode?”

If support reports describe drafts lost on reconnect, start there. “It sounds like the goal is to keep unfinished work safe. What would still count as a failure after reconnecting?”

## Challenge an assumption

A team wants more workers to cut wait time. Check queue and execution timings first. If jobs spend 2 seconds in the queue and 58 running, extra workers alone may save little for a single job. “Which wait are users trying to shorten?” If timings are unavailable, keep the bottleneck an open hypothesis.

When the proposal duplicates an existing recovery flow, check what users can already do. Ask “What, if anything, is missing from the current recovery flow?” If it meets the goal, recommend keeping it.

## An open value

If the only missing constraint is a monthly spending cap, ask “How much can we spend per month?” Once the user supplies the cap, an inline interview ends there.

## A real trade-off

The user wants every offline edit preserved. A conflict can produce a separate copy or pause for a manual merge. “A copy keeps work moving but leaves duplicates. A manual merge keeps one draft but blocks syncing. I recommend a copy because neither edit is lost and work can continue. I'd change that if a single authoritative draft is required. Which policy should apply?”

If the user replies “Actually, the problem is knowing whether the save succeeded,” drop the conflict-policy branch. Ask what they need to know when they return to the draft.
