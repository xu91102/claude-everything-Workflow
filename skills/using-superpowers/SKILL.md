---
name: using-superpowers
description: Route non-trivial engineering workflows and resume outcomes.
---

# Using Superpowers

仅用于非琐碎工程交付（跨模块、高风险、排障、审查、Spec/多票）及显式工程工作流；普通问答、翻译、总结和资料检索直接处理。
优先级：用户指令 / `AGENTS.md` / `CLAUDE.md` / 项目 Rules > Skills / Commands / Agents / Hooks > 默认行为。

## 选路原则

- 选最短适用路径，只读当前阶段需要的 Skill，不预加载整条链路；多份规则或引用同轮并发读取。
- 明确、低风险的 1–2 文件小修（不涉及认证授权、持久化、公共契约或共享抽象）直接按核心红线与 `rules/common/testing.md` 实施，本地完成仅需新鲜测试证据；跨模块、>=3 文件、高风险及提 PR 前必须完成 `code-review` 独立审查。
- 显式请求专职能力（`grilling`、`feature-acceptance`、`handoff`、`triage`、`codebase-design`、`resolving-merge-conflicts`、`test-driven-development`、`code-review`）时按 `description` 直接命中；`handoff`、`triage` 仅在明确请求时使用。

## 三条交付通道

1. **direct**：需求明确、低风险 → `read-reference skills/implement/SKILL.md`（有测试路径的行为变化结合 `test-driven-development`）。
2. **needs-decision**：存在会实质改变结果且工具查不到的用户决策 → `skills/grilling/SKILL.md`（高风险或显式 Spec 场景记录 `resume_target: spec-gate`）。
3. **formal-spec**：用户要求 formal Spec（含旧称 `brainstorming`，引导至 `/to-spec`）或命中高风险边界（难逆架构/服务边界、公共契约兼容、认证授权、持久化 schema 迁移、不可逆外部副作用）→ `skills/spec-gate/SKILL.md`。

## 核心路由

```text
工程任务到达
  -> 询问工作流建议？                 -> 只返回推荐路径、前置条件和闭环，不写文件
  -> 故障 / 偶发失败 / 性能回退？      -> skills/systematic-debugging/SKILL.md（预期 TDD RED 留在实现循环）
  -> 未决关键用户决策？               -> skills/grilling/SKILL.md
  -> 显式 formal Spec 或高风险边界？  -> skills/spec-gate/SKILL.md
  -> 明确范围的交付请求？             -> 选择交付拓扑（一行说明理由）：
       需要跨会话 / tracker 依赖图    -> skills/to-tickets/SKILL.md
       其余（含已批准多票安全并行）   -> read-reference skills/implement/SKILL.md
  -> 声明完成 / 修复 / ready？        -> rules/common/testing.md
```

## 交付拓扑与收尾

- 单次会话可完成的范围用 `implement`；仅当存在 ≥2 张已批准、无 blocker、写入面不重叠的 frontier tickets 时，按 `skills/implement/references/parallel-delivery.md` 并行分派。
- 处理 `grilling` / `spec-gate` 返回结果或跨会话交接时，按需读取 [references/process-outcomes.md](references/process-outcomes.md)。
- 交付授权不扩大产品范围，也不覆盖 commit、push、PR 或外部写入；声明完成前按 `rules/common/testing.md` 报告本轮新鲜验证证据、未运行项和剩余风险。
