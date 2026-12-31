---
name: using-superpowers
description: Route non-trivial engineering workflows and resume outcomes.
---

# Using Superpowers

仅用于非琐碎工程交付（跨模块、高风险、排障、审查、Spec/多票）及显式工程工作流；普通问答、翻译、总结和资料检索直接处理。

## 选路原则与路由

选最短适用路径，只读当前阶段需要的 Skill（不预加载整条链路）；1–2 文件低风险小修也归 `implement`，按核心红线与 `rules/common/testing.md` 直接实施，显式请求专职能力按 `description` 直接命中（`handoff`、`triage` 仅限明确请求）。

```text
工程任务到达
  -> 询问工作流建议？                 -> 只返回推荐路径、前置条件和闭环，不写文件
  -> 故障 / 偶发失败 / 性能回退？      -> skills/systematic-debugging/SKILL.md（预期 TDD RED 留在实现循环）
  -> 未决关键用户决策？               -> skills/grilling/SKILL.md
  -> 显式 formal Spec（含 brainstorming）或高风险边界（架构/契约/认证或授权/schema 迁移/不可逆外部写入）？ -> skills/spec-gate/SKILL.md
  -> 明确范围的交付请求？             -> 选择交付拓扑（一行说明理由）：
       需要跨会话 / tracker 依赖图    -> skills/to-tickets/SKILL.md
       其余（direct 或已批准多票并行） -> read-reference skills/implement/SKILL.md
  -> 声明完成 / 修复 / ready？        -> rules/common/testing.md
```

行为变更型 Issue 或指定独立验收时，澄清后、规划前按`skills/implement/references/independent-acceptance.md`冻结用例。
交付技术方案时，从目标、约束和失败代价推导最小方案与验收标准。非正式方案也按 `skills/spec-gate/references/spec-document-reviewer-prompt.md` 交全新独立只读 Agent 提反例，通过后再交付。复用同版同依据审查。普通问答、流程建议和直接小修不另写方案。

## 交付收尾

- `direct` 低风险单次交付与行为变化结合 `test-driven-development`；仅当存在 ≥2 张已批准、无 blocker、写入面不重叠的 frontier tickets 时，按 `skills/implement/references/parallel-delivery.md` 并行分派。
- 处理 `grilling` / `spec-gate` 返回结果（含高风险 `resume_target: spec-gate`）或跨会话交接时，按需读 [references/process-outcomes.md](references/process-outcomes.md)。
- 交付授权不扩大范围或授权 commit/push/PR；完成前按 `rules/common/testing.md` 报告验证证据。
