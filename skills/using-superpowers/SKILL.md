---
name: using-superpowers
description: Route engineering delivery, large tasks, debugging and review.
---

# Using Superpowers

开发或修复先确认交付意图。普通问答、翻译、总结和资料检索直接处理。

## 选路原则与路由

低风险局部任务按入口已给的实现和验证步骤直接执行，不递归读取引用。仅在涉及相应风险、依赖或证据缺口时加载对应章节。显式要求和项目强制步骤优先。显式请求专职能力按描述命中（`handoff`、`triage` 仅限明确请求）。需要从多条反馈发现需求时，就地按 `skills/triage/references/feedback.md` 去重并区分已选目标与待选问题；不给未选问题开工，不扩大数据来源。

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

- 小任务不拆，同一行为的多个入口和测试算一项。中任务如多处局部修复或一条调用链的调整，也由单人实施、逐项验证。跨模块、条目数或可用工作区本身不升级。风险另判，权限变更仍先过 Spec，卡住、终态错误、失败恢复等核心流程优先复用自动化验收。独立验收条件见 `rules/common/testing.md`。
- 大任务按结果拆解，仅限必须分阶段交付或多块复杂工作各需独立集成验证。列验收点和依赖，不为分工建票。每个阶段单独判断，阶段内局部改动由单人实施。仅当至少两块复杂工作各自需要独立集成、均已就绪且可安全隔离、写入互斥（含测试、数据和外部状态）、宿主允许且预计能抵消委派与集成开销时，按 `skills/implement/references/parallel-delivery.md` 并行。否则按依赖串行，验证后再看剩余项。显式要求与已批准的多票流程按各自门禁执行。
- 处理 `grilling` / `spec-gate` 返回结果（含高风险 `resume_target: spec-gate`）或跨会话交接时，按需读 [references/process-outcomes.md](references/process-outcomes.md)。
- 交付授权不扩大范围或授权 commit/push/PR；完成前按 `rules/common/testing.md` 报告验证证据。
