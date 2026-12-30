---
name: implement
description: Internal delivery flow selected by using-superpowers.
disable-model-invocation: true
---

# Implement

由 `using-superpowers` 分派（直接调用先回 router）。咨询不授权实施。

## 范围与隔离

- 明确低风险任务组成 `direct-scope contract`；正式设计以已批准 Spec 为准。验收不明、决策未定或高风险未批时返回 router。
- 普通任务不建票、不写 tracker；ticket 任务读 [ticket-delivery](references/ticket-delivery.md) 核实 frontier 并 claim，仅当路由确认 ≥2 张无阻塞、无写入重叠的 frontier tickets 时读 [parallel-delivery](references/parallel-delivery.md) 并行交付。
- 按 `rules/05-git-workflow.md` 隔离，记基点 `git rev-parse HEAD` 并保护无关改动。只跑必要基线，无关失败单列，收尾对照。

## 实施与验收

行为变更型 Issue 或指定独立验收时，先核对[冻结验收](references/independent-acceptance.md)。无记录先独立复现，再制定方案或实现；不得把已有方案交给验收者。复用基线红测。

1. 按 `rules/02-implementation.md` 追调用方，用测试或反例护住易误改行为，不写逐文件计划。改共享逻辑时，沿返回值、数据格式或事件时序追到间接消费者。选一个非目标调用方，构造反例验证其实际行为仍满足关键假设（如后续动作、资源总量上限），未验证的标明缺口。
2. 按 `test-driven-development` 最小实现：预期 RED 继续 GREEN，意外失败交 `systematic-debugging`。
3. 核对实际差异。批量替换逐处核对所在函数和变量作用域，撤回误改，用原有路径验证相邻行为。
4. 工单交付时，保留实施、TDD 和按需排障入口，不用验收摘要替代开发指令。返工前按本版失败动态复验根因，双向配对反例，接收原始验收、累计反例和每版结果，保留已修复行为。每版先全量回放，逐项对比。新反例失败、通过项回退分别阻断交付，不得用修复数抵消；未验证不得交付。待逐单独立审查者先提交反例，再揭示验收结果和方案留待核实的输入与预期。其他任务照常交验。方案待核实项须实跑并核清后才可交付。按 `rules/common/testing.md` 验收；ticket 须验收与独立审查通过后 resolve。推送/建 PR 前须按 `skills/code-review/SKILL.md` 独立审查（禁自审），不擅自扩范围或执行外部写入。
