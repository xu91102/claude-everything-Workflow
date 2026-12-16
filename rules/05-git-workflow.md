# Git 提交规范

需要 worktree 具体命令时按需读 `references/git-worktrees.md`。

## Worktree 隔离 (CRITICAL)

- 新功能（含单文件）必建独立 `git worktree` 和任务分支，复用本任务已有且基线正确的 worktree 时保留其基线；非新功能存在脏改动冲突、并行写入、受保护分支或高风险时隔离，干净分支上的小修/文档整理不强制。
- 新建 worktree 前查状态。为新功能创建时，除非用户指定其他基线，先拉取远端 `main` 并基于最新 `origin/main` 创建。仓库没有 `main` 时，先向用户确认替代基线。
- 隔离模式下实现、验证、审查、提交全在 worktree 内完成，不嵌套、不改原始 checkout、不丢弃用户改动。

## 提交与本地工件 (CRITICAL)

- 格式 `<type>(<scope>): <subject>`（`feat|fix|docs|style|refactor|perf|test|chore`），描述真实改动。提交前过 lint 与最小验证，只暂存本次相关文件。
- 禁提交 `node_modules` 等依赖目录、`.env` 等敏感配置、编译产物（`dist`/`build`）、无信息提交，以及 Superpowers 本地工件（Spec、tickets、默认被 `.gitignore` 忽略的 `docs/superpowers/`）。

## PR 与外部写边界

- 禁在 `main`/`master`/`prod` 直接提交；推送、建 PR、合并、发布均需各自明确授权，同任务已授权范围不重复确认。
- 推送或建 PR 走 `skills/pr/SKILL.md`，此前必过 `skills/code-review/SKILL.md` 独立审查（禁自审）及 `rules/common/testing.md` PR 质量门；仅本地提交不强制触发。PR 描述只写真实结果、未运行项与风险；禁跳过失败检查。
- `Subagent` 默认禁止任何外部写操作（提交、推送、建/合 PR、发消息、写外部文档/tracker 或生产变更），统一由主 Agent 按本规则处理。
