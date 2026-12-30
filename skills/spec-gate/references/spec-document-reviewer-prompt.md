# Independent plan review

Give a fresh read-only reviewer the original request, confirmed decisions, verified facts and
exact draft (Spec, proposal or ticket graph). Include the decisive caller or contract evidence
up front. Exclude author advocacy and chat history. Report all material gaps together.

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

Reserve room for implementation, code review, probes and repairs within the existing task
budget. Count input (including cache hits), output and retries across roles. Reuse one
handoff. If evidence is missing, obtain it before re-review. If no budget or independent
context remains, or the same blocker persists without new evidence, stop as BLOCKED before recommending,
implementing or publishing a blocked plan. Return user choices to the router. For a formal
Spec use the corresponding outcome in the Spec Gate protocol. Review grants no approval.
