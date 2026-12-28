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

1. 按 `rules/02-implementation.md` 追调用方。先定位相关片段，复用已读规则、基点和测试结果。子 Agent 只接收目标、约束、必要路径与证据索引，不复制整段会话。
2. 按 `test-driven-development` 最小实现。共享转换链分支分别验证。目标分支按调用方既有契约确定校验、规范化和限额的先后，非目标分支用相同边界输入对比基线结果和副作用。预期 RED 继续 GREEN，意外失败按 `systematic-debugging` 排查。
3. 按 `rules/common/testing.md` 从真实入口验收。小中任务默认单人完成，核心流程或高风险行为另按 `skills/feature-acceptance/SKILL.md` 独立验收。大任务即使串行，也要在集成后先独立验收，再按 `skills/code-review/SKILL.md` 独立审查。静态交付核验产物和校验结果。验收者和审查者不参与实现，必需的独立门禁无法运行时标 BLOCKED。ticket 仍须独立审查和验证才可 resolve。推送或创建 PR 前必须独立审查。
4. 验收或审查发现问题，交回反例返修。按 `skills/continuous-learning-v2/references/learn-operations.md` 防复发，发现可照搬的坏示例时按 `skills/codebase-design/references/legacy-patterns.md` 只查相关调用。范围外仅建议，不自动保存。新版本复测原反例、正常对照和受影响路径，重新执行受影响的独立门禁。无新证据不循环重试。
5. 汇总结果、证据和缺口。同一候选、范围和环境已有合格证据时复用，不重复派发。不得以自测代替独立执行。无额外授权不提交、不推送、不建 PR、不合并。
