# Compare interfaces independently

Use the [design checks](../SKILL.md) when an interface affects callers, testing or future changes.

1. Give every design the same constraints, dependencies and behavior to preserve.
2. Explore a different goal for each design. Try the smallest interface, the simplest common
   call or a real variation in dependencies. Add another option only if it changes the trade-off.
3. Show a caller example for each. Compare what callers must know, what stays hidden,
   how a change spreads, how to test it and how to migrate.
4. Recommend one design or justify combining parts.

When independent exploration is authorized and supported, give each agent one objective.
Keep the preferred answer and the other proposals private until comparison.
