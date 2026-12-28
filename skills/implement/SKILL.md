---
name: implement
description: Internal delivery flow selected by using-superpowers.
disable-model-invocation: true
---

# Implement

由 `using-superpowers` 分派（直接调用先回 router）。咨询不授权实施。

## 范围与隔离

- 明确低风险任务组成 `direct-scope contract`；正式设计以已批准 Spec 为准。验收不明、决策未定或高风险未批时返回 router。
- 会话内按结果分工，不建票、不写 tracker。已有 ticket 按 [ticket-delivery](references/ticket-delivery.md) 核实 frontier 并按权限 claim。路由选中并行才读 [parallel-delivery](references/parallel-delivery.md)。
- 按 `rules/05-git-workflow.md` 隔离，记基点 `git rev-parse HEAD` 并保护无关改动。只跑必要基线，无关失败单列，收尾对照。

## 实施与验收

1. 按 `rules/02-implementation.md` 追调用方。按符号定位实现、直接调用方与已有测试。先读命中片段，仅沿未确认的依赖扩读。复用已读规则、基点和测试结果。子 Agent 用全新上下文，仅交接原始要求、约束、基点、差异和证据位置，不继承会话。
2. 按 `test-driven-development` 最小实现。分期时保留可单独复验的各期产物或差异。共享转换链先用组合边界输入给非目标分支补通过的兼容回归，再改目标分支。目标分支按调用方既有契约确定校验、规范化和限额的先后，按生效值限长时用规范化会缩短的超限输入核对内容。复测非目标分支，保持基线输出和副作用。预期 RED 继续 GREEN，意外失败按 `systematic-debugging` 排查。
3. 按 `rules/common/testing.md` 先复用真实入口的自动化验收，补齐关键断言。满足独立验收条件才按 `skills/feature-acceptance/SKILL.md` 委派。大任务串行或并行均在集成验收通过后按 `skills/code-review/SKILL.md` 独立审查。ticket 仍须独立审查和验证才可 resolve。推送或创建 PR 前必须独立审查。
4. 验收或审查发现问题，交回反例返修。按 `skills/continuous-learning-v2/references/learn-operations.md` 防复发，发现可照搬的坏示例时按 `skills/codebase-design/references/legacy-patterns.md` 只查相关调用。范围外仅建议，不自动保存。新版本复测原反例、正常对照和受影响路径，重新执行受影响的独立门禁。无新证据不循环重试。
5. 汇总结果、证据和缺口。同一候选、范围和环境已有合格证据时复用，不重复派发。不得以自测代替独立执行。无额外授权不提交、不推送、不建 PR、不合并。
