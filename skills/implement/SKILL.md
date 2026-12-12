---
name: implement
description: Internal delivery flow selected by using-superpowers.
disable-model-invocation: true
---

# Implement

执行 `using-superpowers` 选定的交付范围，直接调用时先由它判断。来源：`mattpocock/skills@2ab9580`。

## 范围

- 明确、低风险的交付用原始请求、目标行为、边界和验证组成 `direct-scope contract`。咨询不授权实施。
- 正式设计以用户已批准的 Spec 为准。缺少可复核验收、存在未决用户选择或未经批准的高风险边界，返回 router。
- 仅 ticket 任务读 [ticket-delivery](references/ticket-delivery.md) 核实 frontier，按其处理 claim 和 tracker。仅当路由确认至少两张已批准、无阻塞、写入面不重叠的 frontier tickets，读 [parallel-delivery](references/parallel-delivery.md) 隔离分派并集成。普通任务留在当前会话，不建任务、不写 tracker。

## 实施

1. 按 `rules/05-git-workflow.md` 检查分支和 worktree，按需隔离，不嵌套。记录 `git rev-parse HEAD` 为 pre-delivery base，区分任务与无关的 staged、unstaged、untracked 改动，保护已有工作。只做必要 setup 和基线测试，基线失败记录命令、错误和工作区状态，返回 router。
2. 改行为按 `rules/02-implementation.md` 相关段核对调用方和先例。找出最可能破坏的行为，复用现有测试或用一个能暴露问题的反例约束实现。已有证据不重查，不另写逐文件计划。
3. 按 `test-driven-development` 逐个行为完成最小改动。预期 RED 继续 GREEN，其他失败按 `systematic-debugging` 分级处理。无可测试行为时运行对应校验。

## 验收与授权

- 按 `rules/common/testing.md` 逐项验收，复用仍覆盖最终状态的证据。报告范围、结果、未运行项和风险。
- 本地默认不强制审查。用户明确要求、ticket 或集成门禁触发、推送或创建 PR 前，须以原始范围及固定基点冻结任务全部改动（含 committed、staged、unstaged、untracked），按 `skills/code-review/SKILL.md` 独立只读审查。禁自审，无法独立审查则 `BLOCKED`。修复 Critical/Important 后复核受影响的审查与验收项。
- ticket 须在验收、审查和验证通过后按引用 resolve。普通任务验收、验证和所需审查通过后结束，不刷新 frontier。若后续需提 PR，提示须先通过独立审查与 PR 前质量门。
- 实施不授权扩大范围、commit、push、PR、合并或其他外部写入。按 Git 规则继续已获授权的动作，不重复确认。
