# Independent plan review

Give a fresh read-only reviewer the original request, confirmed decisions, verified facts and
exact draft (Spec, proposal or ticket graph). Include the decisive caller or contract evidence
up front, including units, limits and one behavior that must survive. Exclude chat history
and author advocacy. Report all material gaps together with the smallest decisive checks.
Do not reopen settled choices or require implementation details that cannot affect the outcome.

Try to disprove the most consequential assumption. Derive what must hold from the user goal,
constraints and failure cost. Try a simpler option, then a concrete counterexample involving
a caller, failure, retry, partial state or compatibility boundary. Would the proposed checks
detect a wrong outcome? Check scope, unresolved choices, contradictory contracts, missing
decisions or placeholders, dependencies, migration and recovery where relevant.

Return a verdict, the counterexample, expected outcome and check. Cite the affected section
and consequence for each material gap. Omit style advice.

- PASS only if the plan survives and its acceptance checks are repeatable.
- FAIL for a concrete design or verification gap. Author corrects it and delegates a fresh
  review of the updated draft. Preserve the counterexample as an acceptance case.
- BLOCKED for missing evidence or a consequential user choice. Identify which one. Never
  decide for the user.

For a fixed budget, reserve implementation, probes, repairs and fresh rechecks before
dispatch. Charge each call once including cached input, output and retries. Unknown cost
blocks a budget claim. Reuse the handoff. Share instructions only within the same role
and same disclosure boundary. Keep evidence, draft identity and verdict separate per task.
Never combine authors with reviewers or independent axes required to stay isolated.

Recheck only changed drafts or evidence in a fresh context. If capacity is unavailable,
the remaining work cannot fit, or a blocker repeats without new evidence, stop as BLOCKED.
Return user choices to the router. For formal Specs follow the Spec Gate protocol.
Review grants no approval.
