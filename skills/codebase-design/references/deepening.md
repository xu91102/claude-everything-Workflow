# Simplify dependencies

Choose the smallest boundary that lets callers use the behavior directly.

| Dependency | Approach |
| --- | --- |
| Pure computation or in-memory state | Merge related behavior and test the resulting interface. |
| Local resource | Keep the replacement internal, such as an in-memory filesystem or database. |
| Internal service | Separate transport from policy. Supply an in-memory implementation in tests. |
| Third party | Expose only the operations needed. Replace the external client in tests. |

Keep test-only access private. Prefer a single useful interface to a chain of pass-through calls.
A production implementation and a test substitute count as real variation.

## Migrate safely

1. Record observable behavior and compatibility constraints.
2. When a single change cannot keep tests green, introduce the new interface alongside the old.
3. Move callers in reversible batches. Verify both the new interface and existing public behavior.
4. Retire superseded tests only after equivalent coverage exists. Remove the old interface
   once no callers remain and rollback has been verified.
