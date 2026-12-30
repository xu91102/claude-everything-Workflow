# Independent plan review

Give a fresh read-only reviewer the original request, confirmed decisions, verified facts and
exact draft (Spec, proposal or ticket graph). Include the decisive caller or contract evidence
up front, including units, limits and one behavior that must survive. Exclude chat history
and author advocacy. Report all material gaps together with the smallest decisive checks.
Do not reopen settled choices or require implementation details that cannot affect the outcome.

For Issue delivery, check each decisive constraint against the actual caller and frozen acceptance.
Identify where the decision is made and whether the necessary information still exists there.
Trace inputs across merges and event ordering up to the observable result. Reject a draft
that cannot satisfy a required case. Never defer a missing design decision as a test detail.

Try to disprove the most consequential assumption. Derive what must hold from the user goal,
constraints and failure cost. Try a simpler option, then a concrete counterexample involving
a caller, failure, retry, partial state or compatibility boundary. Would the proposed checks
detect a wrong outcome? Check scope, unresolved choices, contradictory contracts, missing
decisions or placeholders, dependencies, migration and recovery where relevant.

For disputed runtime behavior, run the smallest distinguishing case on the current tree
or a disposable prototype, directly or via an isolated runner. Verify the raw result against
the caller contract. Record revision, command, matched assertion, expected vs actual and exit code.
For a runtime objection to fail the plan, show how the trigger is reachable through a real
caller or supported input and which required outcome would change. A prototype alone proves
a mechanism. Cite direct requirement contradictions. Missing decisive evidence, skipped
or unsafe required probes, unresolved safety or compatibility decisions remain BLOCKED.

If a reversible detail can be settled on the candidate without changing the design, return
it under deferred checks with the caller, input and expected outcome. Include these checks
in the plan handoff for independent execution after implementation. Keep out-of-scope
hardening advisory. Stop exploring variants once the design decision is settled.

Carry the premise, failing check and attempt count across drafts. After two failures of the
same check under the same premise, test that premise directly before another revision. Record
what would falsify it. If refuted, replace the approach. If confirmed, isolate the remaining
cause. Without a decisive result stop as BLOCKED. Do not count unrelated failures or expected RED.

Return a verdict, the counterexample, expected outcome and check. Cite the affected section
and consequence for each material gap. Omit style advice.

- PASS only if the plan survives and its acceptance checks are repeatable.
- FAIL for a material design or verification gap. Author corrects it and delegates a fresh
  review of the updated draft. Preserve the counterexample as an acceptance case.
- BLOCKED for missing decisive evidence or a consequential user choice. Identify which one. Never
  decide for the user.

For a fixed budget, reserve implementation, probes, repairs and fresh rechecks before
dispatch. Charge each call once including cached input, output and retries. Unknown cost
blocks a budget claim. Reuse the handoff. Even within the same disclosure boundary,
review one Issue per fresh context. Keep evidence, draft identity and verdict separate per task.
Never combine authors with reviewers or independent axes required to stay isolated.

Recheck only changed drafts or evidence in a fresh context. If capacity is unavailable,
the remaining work cannot fit, or a blocker repeats without new evidence, stop as BLOCKED.
Return user choices to the router. For formal Specs follow the Spec Gate protocol.
Review grants no approval.
