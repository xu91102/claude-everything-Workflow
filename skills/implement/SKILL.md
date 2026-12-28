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

1. 按 `rules/02-implementation.md` 追调用方，用测试或反例护住易误改行为，不写逐文件计划。
2. 按 `test-driven-development` 最小实现：预期 RED 继续 GREEN，意外失败交 `systematic-debugging`。
3. 行为改动从项目真实入口运行，观察结果和副作用；纯文档或静态配置按项目校验器检查，按 `rules/common/testing.md` 核验。失败保留证据，交回实现者返修并复测原反例与正常对照。受阻或达到调试停止条件时如实报告，不把未验证项算通过。
4. 大任务由主 Agent 在所有结果集成后依次调用 `skills/feature-acceptance/SKILL.md` 做独立验收（纯静态交付由独立执行者核验产物和校验结果）、`skills/code-review/SKILL.md` 做独立审查。串行实施也一样。验收者、审查者都不能参与实现。独立门禁不可用时标 BLOCKED，不以自验替代。验收或审查发现需改动时回到第 2 步，按新版本复测受影响路径并复审。ticket 按专属流程完成独立审查和验证才可 resolve。小任务按项目、风险及提交要求验收和审查。
5. 遇到用户纠正、复发或真实验收与审查缺陷，按 `skills/continuous-learning-v2/references/learn-operations.md` 复盘防复发。在范围内优先用设计或回归检查消除错误路径。发现可照搬的旧写法时按 `skills/codebase-design/references/legacy-patterns.md` 只读检查相关调用，范围外清理只建议。防护改变候选时重走相关验证和审查，不自动保存经验。
6. 汇总目标、实际执行证据、返修结果、未运行项和风险。复用同版本已完成的门禁。无额外授权不提交、不推送、不建 PR、不合并。
