---
name: implement
description: Internal delivery flow selected by using-superpowers.
disable-model-invocation: true
---

# Implement

## 范围

- 由 `using-superpowers` 分派。直接调用先回该入口。低风险小修沿用请求中的目标、边界与验收（`direct-scope`），正式设计按已批准的 Spec。咨询只读，验收不明、关键取舍未定或高风险边界未批准时返回路由。
- 普通任务留在当前会话，不建票、不写 tracker。有票按 [ticket-delivery](references/ticket-delivery.md) 核实并认领。路由确认至少两张已批准、无阻塞、写入面不重叠的票后才按 [parallel-delivery](references/parallel-delivery.md) 分派。

## 实施

1. 按 `rules/05-git-workflow.md` 检查分支与隔离，记录 `git rev-parse HEAD`，保护用户已暂存、未暂存和未跟踪的文件。
2. 按 `rules/02-implementation.md` 从用户入口追到最终结果，查同类入口、共享调用方和失败分支，明确哪些行为不能变。只跑必要基线，记录失败命令、错误和现场，隔离无关失败供复查。
3. 按 `test-driven-development` 逐个验证行为。预期 RED 继续 GREEN，其他失败按 `systematic-debugging` 处理。无可测行为时做对应校验。
4. 方法失效就在授权内换方法复验。缺必要条件时先做独立事项，只请求缺少的条件。

## 验收与授权

- 按 `rules/common/testing.md` 验收，复用有效证据，完成已授权步骤。说明未完成项、未跑检查和风险。
- 仅本地提交默认不强制审查。推送或创建 PR 前必须按原范围和固定基点交 `skills/code-review/SKILL.md` 独立只读审查。用户、票据或集成门禁要求审查时也适用。禁自审，不可用则 `BLOCKED`。修复 Critical/Important 后复核相关审查与验收。
- 验收及必要审查通过后有票按流程结票，无票不刷新 frontier。实施本身不授权提交、推送、PR、合并或其他外部写入。
