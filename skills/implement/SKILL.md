---
name: implement
description: Internal delivery flow selected by using-superpowers.
disable-model-invocation: true
---

# Implement

由 `using-superpowers` 分派。直接调用、仅咨询、验收不明、关键决策未定或高风险未批时返回路由。

## 范围与隔离

- 低风险任务以已明确的范围和验收要求为准（`direct-scope contract`），正式设计以已批准 Spec 为准。
- 普通任务不建票、不写 tracker。执行已有任务按 [单票交付](references/ticket-delivery.md) 核实并领取可执行任务（frontier）。路由选择并行时再读 [并行交付](references/parallel-delivery.md)。
- 按 `rules/05-git-workflow.md` 隔离，记录基点 `git rev-parse HEAD`，保护无关改动。仅跑必要基线，已有失败单列对照。

## 实施与验收

1. 按 `rules/02-implementation.md` 追调用方，用测试或反例保护原行为。
   涉及职责归属、数据模型或调用关系的取舍时，按 `skills/codebase-design/SKILL.md` 重审方案。沿用已批准的决定，无设计取舍的局部小修只跳过设计检查。
2. 行为变化按 `test-driven-development` 最小实现。意外失败交 `systematic-debugging`。
3. 按 `rules/common/testing.md` 验收。关闭 ticket、推送或建 PR 前须通过 `skills/code-review/SKILL.md` 独立审查。外部写入须有相应授权。
