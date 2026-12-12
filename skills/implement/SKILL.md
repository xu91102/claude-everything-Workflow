---
name: implement
description: Internal delivery flow selected by using-superpowers.
disable-model-invocation: true
---

# Implement

执行路由选定的交付范围，沿用当前任务的授权与审查边界。
如果用户直接进入此 Skill，先由 `using-superpowers` 判断是否适用，再按选定路径执行。

## 入口

- direct scope：明确、低风险的用户交付请求。原始请求、目标行为、范围边界和相称验证组成
  `direct-scope contract`；咨询不等于交付授权。
- approved Spec scope：已获用户批准的 Spec 是范围与验收来源。
- ticket：仅此路径先读取 [references/ticket-delivery.md](references/ticket-delivery.md)，核实 frontier，
  再按该引用与下方共用步骤交付。无 ticket 范围不得 claim 或写入任何 tracker。
- 并行多票：仅当 router 确认存在至少两张已批准、无 blocker、写入面不重叠的 frontier tickets 时，
  读取 [references/parallel-delivery.md](references/parallel-delivery.md) 在隔离 worktree 中分派并集成。

缺少可复核验收、存在实质用户决策或命中尚未批准的 formal Spec/高风险边界时，返回 router，不能猜测或实施。
普通范围使用当前会话，不为满足流程创建新的上下文或 tracker。

## 隔离与基线

检查 branch、worktree、staged、unstaged 和 untracked，记录 `git rev-parse HEAD` 为 pre-delivery base，
并记录 task-owned 改动。已有无关改动必须排除，不能回滚。

是否创建 worktree 及具体操作按 `rules/05-git-workflow.md` 执行，不嵌套创建。
只做必要 setup 与相关 baseline tests。
只有 clean baseline 才进入实施；失败时记录命令、失败与工作区状态，返回 router 处理，不能伪装通过。

## 实施、审查与验证

改行为前按 `rules/02-implementation.md` 从入口找到受影响的调用方，选出最容易被误改的行为，用现有测试或一个反例验证。已有证据直接复用。

1. 以当前范围合同实施最小完整改动，不再生成逐文件、逐步骤的实施计划。行为变化按
   `test-driven-development` 的垂直切片推进；纯文档或没有可测试行为的整理运行对应校验。
   已确认失败原因正确的预期 TDD RED 继续 GREEN，不触发调试。其他失败按
   `systematic-debugging` 的分级入口处理，不跳过真实失败。
2. 本地交付阶段默认不强制启动 `code-review`（节省上下文与 token），统一在提交/创建 PR 前作为硬门禁执行；仅当用户明确要求提前审查，或触发 `references/ticket-delivery.md` / `references/parallel-delivery.md` 定义的 ticket、集成或收尾审查门禁时，才在本阶段用 pre-delivery base 冻结包含 task-owned committed、staged、unstaged、untracked 的完整审查包，以范围合同作为 Spec source，按 `skills/code-review/SKILL.md` 启动独立只读子代理（`independent` 或 `dual`，禁自审；代理不可用时返回 `BLOCKED`，修复 Critical/Important findings 后复核受影响的验收与审查项）。
3. 逐条核对验收，按 `rules/common/testing.md` 运行 fresh commands。已在当前阶段运行且仍对应
   最终改动的证据可以复用；新改动、失败或未决风险才触发重跑。记录实际结果、未运行项和剩余风险。

## 收尾与授权

- 无 ticket：fresh verification 与验收（及用户显式要求的 review）均通过后报告范围、证据、未运行项和风险；若后续需提 PR，明确提示须先通过独立 `code-review` 审查才允许提交 PR。到此结束，不查询或刷新 frontier。
- ticket：验收、所需 review 和 verification 全部通过后，回到 ticket 引用完成 resolve 与后续处理。
- 本地交付授权不覆盖 commit、push 或创建 PR，也不扩张产品范围。用户已明确授权的后续动作按授权继续，
  不重复索要同一批准；提交/创建 PR 前必须先通过 `skills/code-review/SKILL.md` 独立审查及 `rules/common/testing.md` 的 PR 前质量门。外部写入、merge 和 cleanup 遵循 Git 规则与用户授权。
