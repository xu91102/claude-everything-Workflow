# Process Outcomes

## Grilling

Use the handoff's risk classification and resume target. Route low-risk work directly.
For high-risk or formal work with `resume_target: spec-gate`, start a fresh Spec Gate call.

For sharpen/reframe output, present the rewritten prompt, open user decisions, and any
experiment-settled choices or dropped citations once. Do not act on it until the user adopts
it or asks to continue; then route the rewritten prompt from the top of the router as a new
request. Resolve open user decisions with grilling inline. Keep experiment-settled choices in
the task for the delivery or Spec Gate prototype step. Adopting the prompt grants no new scope
or external writes.

## Spec Gate

Use the [Spec protocol](../../spec-gate/references/spec-protocol.md) for fields, decision
conflicts and tracker publication.

- `NOT_APPLICABLE` — Select the shortest applicable route.
- `BLOCKED_BY_UNRESOLVED_DECISION` — End this drafting call. Preserve decisions and evidence.
  Check for a conflict before asking anything. Show a compact decision map and use grilling
  inline for the missing question. Wait for an answer or explicit delegation, then use the
  updated handoff above. Never resume a partial draft or infer approval from silence.
- `READY_FOR_USER_REVIEW` — Present the saved path and decision/risk summary once.
  Wait for explicit approval. Then follow the tracker protocol and select delivery within
  approved scope without asking the user to name a Skill.

Stop if the user pauses or ends the task. Clarification grants no new scope or external writes.

## Cross-session handoff

If context is running short, recommend a [handoff](../../handoff/SKILL.md).
Follow its consent and cleanup rules. Keep durable decisions in Specs, ADRs or tickets.
