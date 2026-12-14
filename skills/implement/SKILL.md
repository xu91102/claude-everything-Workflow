---
name: implement
description: Internal delivery flow selected by using-superpowers.
disable-model-invocation: true
---

# Implement

## 范围

- 由 `using-superpowers` 分派，直接调用时先回该入口。咨询不授权实施。
- 明确低风险任务以请求、目标行为、边界和验证组成 `direct-scope contract`；正式设计以已批准的 Spec 为准。验收不明、用户决策未定或高风险边界未批准时返回 router。
- 普通任务留在当前会话，不建票、不写 tracker。仅 ticket 任务按 [ticket-delivery](references/ticket-delivery.md) 核实 frontier 并 claim。仅当路由确认至少两张已批准、无阻塞、写入面不重叠的 frontier tickets，按 [parallel-delivery](references/parallel-delivery.md) 隔离分派并集成。

## 实施

1. 按 `rules/05-git-workflow.md` 检查分支与隔离，不嵌套 worktree。记录基点 `git rev-parse HEAD`，区分并保护已有暂存、未暂存和未跟踪改动。
2. 只跑必要基线。失败留存命令、错误和工作区状态。已证实无关且可隔离的失败单列，继续目标验证，收尾对照基线。其余失败按下文分级。
3. 按 `rules/02-implementation.md` 追踪目标和需兼容的调用方，用已有测试或反例保护最易误改的行为。复用证据，不另写逐文件计划。
4. 按 `test-driven-development` 逐个行为最小实现。预期 RED 继续 GREEN，其他失败按 `systematic-debugging` 分级。无可测行为时运行对应校验。

## 验收与授权

- 按 `rules/common/testing.md` 验收，复用覆盖最终状态的证据，报告范围、结果、未运行项与风险。
- 本地默认不强制审查。用户要求、ticket 或集成门禁触发、推送或创建 PR 前，按原范围与固定基点冻结全部任务改动（含已提交、暂存、未暂存、未跟踪），按 `skills/code-review/SKILL.md` 独立只读审查。禁自审，无法独立审查则 `BLOCKED`。修复 Critical/Important 后复核受影响的审查与验收项。
- 验收、验证及所需审查通过后，ticket 按引用 resolve，普通任务结束且不刷新 frontier。后续提 PR 须提示独立审查和 PR 质量门。
- 实施不授权扩大范围、commit、push、PR、合并或其他外部写入。按 Git 规则继续已获授权的动作，不重复确认。
