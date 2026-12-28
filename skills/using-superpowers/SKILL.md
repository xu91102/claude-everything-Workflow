---
name: using-superpowers
description: Route engineering delivery, large tasks, debugging and review.
---

# Using Superpowers

开发或修复先确认交付意图。普通问答、翻译、总结和资料检索直接处理。

## 选路原则与路由

只读当前阶段所需 Skill。显式请求专职能力按描述命中（`handoff`、`triage` 仅限明确请求）。用户提供多条反馈时，就地按 `skills/triage/references/feedback.md` 去重并区分已选目标与待选问题；不给未选问题开工，不扩大数据来源。

```text
工程任务到达
  -> 询问工作流建议？                 -> 只返回推荐路径、前置条件和闭环，不写文件
  -> 故障 / 偶发失败 / 性能回退？      -> 诊断用 skills/systematic-debugging/SKILL.md；已授权修复仍走下方交付流程，预期 TDD RED 留在实现循环
  -> 未决关键用户决策？               -> skills/grilling/SKILL.md
  -> 显式 formal Spec（含 brainstorming）或高风险边界（架构/契约/认证或授权/schema 迁移/不可逆外部写入）？ -> skills/spec-gate/SKILL.md
  -> 明确范围的交付请求？             -> 先简述目标、保留行为与验收标准，已确认不再追问
       需新建跨会话 / tracker 依赖图    -> skills/to-tickets/SKILL.md
       其余（含已有票和会话内交付） -> read-reference skills/implement/SKILL.md
  -> 声明完成 / 修复 / ready？        -> rules/common/testing.md
```

## 交付收尾

- 小任务不拆。局部小改、同一行为的多个入口和配套测试即使跨文件也直接交付；风险独立判断，一行权限变更仍须先过 Spec。大任务按结果拆解，仅在跨领域且有多个独立交付结果或必须分阶段交付时使用。主 Agent 在会话中列出结果、验收点和依赖，复用已批准的票，不为分工另行建票或等待批准。
- 从已授权范围中选择就绪项。有共享测试入口时先看能否沿用项目约定分别新增测试，不强拆共享逻辑。至少两项无未完成依赖、无写入重叠（含测试、数据及外部状态），且宿主允许委派和隔离时，默认按 `skills/implement/references/parallel-delivery.md` 并行分派。否则说明原因，依赖优先串行。每轮验证后重查剩余项。显式限制、正式 Spec 和 tracker 门禁始终有效。
- 处理 `grilling` / `spec-gate` 返回结果（含高风险 `resume_target: spec-gate`）或跨会话交接时，按需读 [references/process-outcomes.md](references/process-outcomes.md)。
- 交付授权不扩大范围或授权 commit/push/PR；完成前按 `rules/common/testing.md` 报告验证证据。
