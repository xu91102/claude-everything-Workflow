# Parallel Delivery

仅当 router 为已授权范围选择 `implement` 的并行模式时读取；单张 ticket 的交付步骤见
[ticket-delivery.md](ticket-delivery.md)，共用的隔离、审查和验证见 `skills/implement/SKILL.md`。

## 会话内大任务（无需 tracker）

先核对本阶段至少两块工作各自需要独立集成，局部改动交回主 Agent 串行处理。主 Agent 协调就绪项并负责集成。下列步骤适用于路由已判定可以并行的会话任务。已有正式票另走下方 frontier 流程，不能用会话项绕过审批。

1. 记录共同基点、干净的集成 worktree 及每项独立的 worktree 和分支。可复用本任务的干净工作区作为集成目标。可用宿主明确分配给本任务、已核对基点且干净的独立 worktree，不占用其他工作区。不能安全隔离时退回串行，不丢弃已有差异。
2. 同一轮向每个就绪项分派一个独立实现者。明确要求子 Agent 在指定目录工作，传入可解析的项目规则路径。只给该项目标、保留行为、验收点、依赖结果、允许写入范围、基点与绝对工作区路径。要求执行下方 Dispatch 中的测试、禁写与回传约束。实现者只做本项实现与自测，不再分派或自行收尾。若实际写入冲突、阻塞或需新决策，暂停相关项。
3. 核对每项差异、任务新增文件和自测证据，沿用下方 Integrate and Resolve 第 2、3 步逐项应用到集成区并验证。仅会话任务遇索引只读时，可对干净且同基点的目标先用 git apply --check 核对完整补丁，再 git apply，不修改索引。失败保留原差异交回返修。如后续项依赖未提交的集成差异，直接在集成区串行实施，不从旧基点分派。
4. 主 Agent 对最终工作区做合并验证，按 `skills/implement/SKILL.md` 优先复用该版本自动化验收，按需独立验收，再独立审查。无票不执行 claim 或 resolve。

## Tracker tickets

Run several independent frontier tickets in parallel without reintroducing a long implementation plan.
Each fresh subagent receives one approved ticket, discovers current code details itself, and returns evidence
for review. The controller owns ticket selection, worktree isolation, review, tracker mutations and user
communication.

## When to Use

Use only when all of the following are true:

- the router is executing a user-authorized delivery scope and records why SDD is safer or faster than
  serial delivery;
- at least two selected tickets are `ready-for-agent`, unclaimed and have no unresolved blocker;
- the tickets do not modify the same files, shared migration, release boundary or external state;
- each ticket can finish in one fresh subagent context.

Announce the selected topology and its reason in one line, then continue. Otherwise deliver one ticket
serially with `implement`. Do not manufacture extra tickets merely to justify parallelism.

## Prepare

1. Read the full source ticket and its blocker status; record its acceptance criteria and the user-approved
   scope.
2. Confirm the selected tickets form the frontier and have no overlapping write surface. If overlap is
   uncertain, run them sequentially.
3. Create one clean controller-owned integration worktree at the common base, plus one separate worktree
   and branch per ticket using `rules/05-git-workflow.md`. The integration worktree is the only
   delivery target; do not share a checkout between implementers.
4. Record the common base and every worktree path. The integration worktree must have no unrelated dirty
   or untracked files before the first diff is applied.
5. Do not generate a detailed implementation plan, task brief file, or code skeleton. The ticket is the
   implementation contract.

## Dispatch

For each ticket, dispatch one fresh subagent with only:

```text
Ticket: <reference and full body>
Worktree: <absolute path>
Base: <commit>
Context: <why this behavior exists, confirmed interfaces, and completed blockers>

Implement only this ticket. Inspect the current code to choose files and implementation details.
Use test-driven-development for behavior changes. Keep the ticket's acceptance criteria as the
source of truth; do not expand scope or start another ticket.

Do not stage, commit, push, open a PR, claim/resolve/comment on a tracker, or perform any other external
mutation. Leave only this ticket's worktree diff, including task-owned untracked files.

Before reporting, run focused verification and report the diff for the controller's review:
- status: DONE | BLOCKED | NEEDS_DECISION
- changed files and tests run
- task-owned untracked files created since dispatch
- RED/GREEN evidence when TDD applied
- unresolved risk or assumption
```

If an agent finds a consequential decision, stop that ticket and return it to `using-superpowers`; do not
let a parallel worker decide it unilaterally.

## Review, Integrate and Resolve

1. Review each completed ticket against its ticket body and its worker review package. That package must
   include tracked, staged, unstaged and task-owned untracked files from the recorded worker base. Run the
   ticket's required verification, then use `skills/code-review/SKILL.md`; the ticket is the Spec source.
2. For each ticket that passes, generate an applyable binary patch from its recorded worker base. Record
   task-owned untracked files before and after dispatch, then append a `git diff --binary --no-index`
   patch for every new untracked file. Apply both tracked and untracked patches with a three-way apply to
   the controller-owned integration worktree. Never copy files between worktrees.
3. Confirm every applied tracked and task-owned untracked file is present in the integration worktree, run
   `git diff --check`, and run the ticket's integration-sensitive verification. An apply conflict or
   regression keeps that ticket `in-progress`; do not resolve it or silently discard its worker diff.
4. After every selected ticket is integrated, run automated acceptance and any independent acceptance required by
   `skills/implement/SKILL.md` on the integrated candidate, then use `skills/code-review/SKILL.md` against the complete
   integration worktree package from the common base. Include its tracked, staged, unstaged and
   task-owned untracked files, and give every selected ticket body as the combined Spec source. Then run
   the combined verification required by the selected tickets. Do not resolve any selected ticket until
   this integrate-and-verify gate passes.
5. Update a local tracker only for integrated tickets that pass the gate. External claim, comment or close
   operations still require the confirmation specified by `implement`.
6. Refresh the graph after every resolve and return it to the router. The router may select the next
   topology only for frontier tickets that remain inside the same user-authorized delivery scope.

## Boundaries

- One fresh subagent owns one ticket and one separate worktree.
- Do not generate a detailed implementation plan or depend on file-by-file instructions.
- Do not parallelize tickets with a real dependency, overlapping files, shared migrations or shared external
  side effects.
- Do not auto-commit, push, open a PR or close an external Issue. A topology choice does not authorize
  external tracker mutation or a new product scope.
- Keep the integration worktree and its uncommitted, task-owned diff as the handoff target until the user
  separately authorizes commit, push, PR or cleanup.

## Example

Tickets `01` and `02` are both unblocked and modify different packages. The router selects parallel mode, creates one
integration worktree plus two worker worktrees, then dispatches two fresh subagents. Each implements and
verifies only its own ticket. Review both worker diffs, apply passing diffs to the integration worktree, and
run the combined gate before resolving either ticket or returning the unlocked frontier to the router.
