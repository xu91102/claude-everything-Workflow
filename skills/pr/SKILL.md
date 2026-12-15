---
name: pr
description: 推送分支并创建 Pull Request 的标准工作流（含提交）
---

# PR

## 适用范围

用户要求推送分支或创建 PR 时使用。仅本地提交不进入本 Skill，见 `rules/05-git-workflow.md`。授权边界以 `rules/05-git-workflow.md` 为准，验证范围以 `rules/common/testing.md` 为准。

## 进入前门禁

提交或创建 PR 前必须满足两项硬门禁：
1. 已有覆盖最终改动的 `rules/common/testing.md` PR 前质量门结果；
2. 已通过 `skills/code-review/SKILL.md` 独立只读审查（禁自审，Critical/Important 发现项须修复并复核；本地已有覆盖最终改动的审查通过记录可直接复用，否则须在推送/创建 PR 前先执行审查）。

独立审查未通过（含阻塞或未运行）前严禁提交/创建 PR；验证失败或关键检查未运行时先回到验证和修复阶段，除非用户明确授权带风险继续。

## 默认行为

默认创建 Ready for review（可审查）PR；只有用户明确要求草稿时才创建 Draft PR。如果用户要求仅处理已暂存内容，只审查和提交已暂存内容，不主动修改暂存区；发现完成 PR 所需文件尚未暂存时先询问用户。

## 先检查

1. 读取仓库根目录 `AGENTS.md`、`CLAUDE.md` 或同类项目指令。
2. 运行 `git status --short --branch`，确认当前不在 `main`、`master`、`prod` 等受保护分支。
3. 区分本次任务改动与无关脏文件；不要擅自回滚或混入用户改动。
4. 查看 `package.json`、CI 配置和 README，识别项目使用的包管理器与验证命令。

## 默认流程

1. 汇总本次改动范围，并做净 diff 自检（清理本轮引入的复述代码注释、单调用透传包装、死分支与冗余文案）。
2. 复用已有覆盖最终改动的验证证据；若有缺失，先运行与改动范围匹配的最小验证并在 PR 前补齐 `rules/common/testing.md` 定义的 PR 前质量门（仓库卫生 → lint/format → 相关单测 → 类型与构建 → 关键路径 E2E），与改动无关的层级标为不适用并说明原因。
3. 若尚未有覆盖最终改动的独立审查通过记录，以基础分支为基点执行 `skills/code-review/SKILL.md` 独立只读审查；修复 Critical/Important 发现项或验证失败项后，重跑相关验证并复核受影响的审查轴。审查未通过前不得继续提交/创建 PR。
4. 只暂存本次任务相关文件，使用 conventional commit 提交。
5. 按 `rules/05-git-workflow.md` 的授权边界执行推送与创建 PR。
6. 创建 PR 后报告链接、审查结论、验证结果、风险点和未运行检查。

若当前工作来自 tracker ticket，在 commit/PR 描述中加入不会误触发关闭的 ticket reference 及验证摘要。创建 PR 不授权关闭、resolve、改 label 或解锁其他 ticket；这些外部变更仍由 `implement` Skill 的完成门禁和外部写确认负责。

## 验证命令

优先使用项目已有脚本（如 `pnpm lint`、`pnpm test`、`pnpm build`、`pnpm test:e2e`），不发明新命令；monorepo 中优先使用 `--filter <pkg>`（如 `pnpm --filter <pkg> test`）缩小范围。如果项目使用 Playwright，失败时收集 `playwright-report`、`test-results`、trace 和 screenshot 路径。

## PR 描述

没有模板时使用（表述简洁直接，只写事实与验证证据，不写空泛套话）：

```markdown
## 背景

## 核心改动

## 验证
- 命令：结果

## 风险与回滚
```

## 约束

- 不要声称测试通过，除非确实执行过。
- 不要跳过失败检查直接提交，除非用户明确授权。
- 不要把无关文件混入提交，也不要在受保护分支直接提交。
