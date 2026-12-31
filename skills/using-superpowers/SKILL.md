---
name: using-superpowers
description: Route non-trivial engineering workflows and resume outcomes.
---

# Using Superpowers

普通问答、翻译、总结和资料检索直接回答。工程任务只读当前步骤所需的规则和 Skill。
需求口语化、含糊或缺少领域方法与判据时，先用 2–3 行锚定 2–4 个行业专业术语、成熟方法与可验证判据（不扩范围）再按下方选路推进；若存在多义歧义先入 `skills/grilling/SKILL.md` 消歧。需求明确、改动清晰或简单问答跳过。
显式请求按能力描述匹配，`handoff`、`triage` 和学习系统管理仅在明确请求时使用。

## 选路

```text
工作流建议？                      -> 说明路径、前置条件和完成标准，不写文件
故障、偶发失败或性能回退？         -> skills/systematic-debugging/SKILL.md（预期 TDD RED 回 GREEN）
明确要求加深任务、换专业术语重述或改写 prompt（sharpen/reframe）？ -> skills/grilling/SKILL.md
缺少会改变结果的用户决定？         -> skills/grilling/SKILL.md
已有覆盖当前范围的获批 Spec？      -> 在授权范围内选择下方交付路径
明确要求正式 Spec（含 brainstorming）或高风险？ -> skills/spec-gate/SKILL.md
已授权交付且范围明确？
  需要拆成跨会话或互相依赖的任务  -> skills/to-tickets/SKILL.md
  单次交付或已有获批任务          -> read-reference skills/implement/SKILL.md
完成、修复或 ready 的验证证据？           -> rules/common/testing.md
```

## 交付和恢复

- 高风险包括架构、公共契约、认证或授权、schema 迁移和不可逆外部写入。
- 低风险小修（通常 1–2 个文件）走 direct，按核心红线和测试规则直接验证。行为变化走 `test-driven-development`。
- 一句话说明交付方式。只有至少两张已批准、无阻塞、写入互不重叠的任务才考虑并行，详见 `skills/implement/references/parallel-delivery.md`。
- 收到澄清、Spec 结果或准备交接时，按 [处理结果](references/process-outcomes.md) 继续已授权工作。交付授权不包含扩范围、commit、push 或 PR。
