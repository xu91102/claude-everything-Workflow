# Independent acceptance for Issue delivery

Use for behavior-changing Issue work or explicitly requested independent acceptance.
Leave routine edits and advice on their current routes.

1. After clarifying the outcome and before planning, the coordinator assigns a fresh
   acceptance agent. Supply only the request, confirmed constraints, base revision and
   original public caller or test seam. Exclude proposed solutions, implementation,
   author arguments and hidden grading. The agent must not design or implement the fix.
2. Freeze a runnable matrix per Issue. Record the command or executable fixture, stable
   case IDs, caller inputs, expected observable outcomes, a preservation case and a
   negative control. Include a nearby variation of each material failure mechanism.
   Group by behavior and keep every assertion visible. Run the baseline in isolation.
   A bug needs a reproduced target failure and a passing control. Resolve missing
   evidence before planning. A setup error is not a reproduction.
3. Keep the original matrix, base, Issue ID, author, baseline result and raw log together
   in a local artifact with a content digest. Share its reference across stages and
   tickets. Verify the binding on resume. Never overwrite a failure or loosen an
   expectation to pass. Append new probes separately. If the user changes the contract,
   record why, freeze a new version independently and recalibrate.
4. An independent runner executes the full suite on each candidate before review and
   again after repair. Compare each unchanged assertion with the previous run. A changed
   result needs evidence on that revision. An unrun case, failed control, missing log,
   unverified digest or failed requirement blocks delivery even after reviewer PASS.
5. Before each repair, give the implementer the current diff and every prior failure,
   including repaired cases. Keep each stable ID, original input, expected outcome
   and per-revision results. Mark passing cases to preserve. Carry the full matrix
   forward, including controls and new probes. A failure summary alone is insufficient.
   Missing history blocks repair until recovered.
6. For a behavior failure, recheck the cause on the failing revision before editing.
   Contrast the current explanation with a competing explanation. Record a prediction
   that separates them, then vary one trigger at the caller against a passing control.
   Derive probes from each current failure, including new IDs. If old probes pass
   or both explanations predict the same outcome, build a fresh distinguishing
   pair. Seal predictions before replay. Identify the first divergence from actual
   results and discard refuted assumptions. Reuse only matching revision, inputs
   and predictions. Block repair on inconclusive evidence or setup failure.
7. Keep both directions in replay. Report newly failing probes separately from
   regressions, persistent failures and fixes. Either kind of new failure blocks
   delivery independently of net improvement. Never subtract fixes from failures.

Under a fixed token budget, reserve the entire remaining path before dispatch. Reuse
the original failing run for TDD. Keep each Issue isolated. Compact repeated logs,
never the set of assertions or their history. Count each call once, including cached input, retries and output. Stop as BLOCKED if the remaining
work cannot fit. Never drop tests or independent review to stay under budget.
