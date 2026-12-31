# Git 提交规范

需要创建、复用或清理 worktree 的具体命令时，按需读取 `references/git-worktrees.md`；隔离条件和授权边界仍以本规则为准。

## Worktree 分支开发 (CRITICAL)

- 开发新功能必须使用独立 `git worktree` 和任务分支，单文件新功能也不例外；已有属于本任务且基线正确的 worktree 直接复用。
- 非新功能按隔离需要判断：存在可能被覆盖的用户改动、并行写入、受保护分支上的实现或高风险改动时使用 worktree。干净任务分支上的普通修复、文档或配置整理不按文件数量强制创建。
- 创建 worktree 前必须检查当前仓库状态，确认基础分支、当前分支和未提交改动。
- 为新功能新建 worktree 时，除非用户明确指定其他基础分支，必须先拉取最新远端 `main`，再从最新 `origin/main` 创建工作区和任务分支；不得以过期的本地 `main` 或其他功能分支作为基础。仓库不存在 `main` 时，先向用户确认替代基础分支。复用正在执行本任务的 worktree 时保留已记录的基线，不因远端推进重置进行中的工作。
- 需要隔离时，实现、验证、审查、提交都在任务 worktree 内完成，不改原始 checkout。
- 不创建嵌套 worktree，不丢弃或覆盖用户已有改动。

## 提交格式与禁止项 (CRITICAL)

- 使用 `<type>(<scope>): <subject>`：`feat` 新功能、`fix` 修复、`docs` 文档、`style` 不影响逻辑的格式调整、`refactor` 重构、`perf` 性能、`test` 测试、`chore` 构建或工具。提交信息必须描述实际改动，例如 `feat(user): 添加用户登录功能`。
- 提交前确认：提交信息符合规范；代码已通过 lint 与覆盖改动面的最小验证；只暂存本次任务相关文件。推送或创建 PR 前另需记录 PR 验证结果。代码与安全禁止项见 `rules/02-implementation.md`。
- 禁止提交 `node_modules` 等依赖目录、`.env` 等敏感配置、`dist`/`build` 等应由 CI 生成的产物，以及无提交信息的提交。

## Superpowers 本地工件

- Superpowers 生成的 Spec 和本地 tickets 仅用于本地工作流，无论保存位置都不得暂存或提交。
- 默认目录 `docs/superpowers/` 由 `.gitignore` 保留在本地；PR 只包含实现、测试和长期维护文档。

## PR 授权边界

- 不在 `main`、`master`、`prod` 等受保护分支直接提交。
- 用户明确要求推送分支或创建 PR 时，可在同一任务与授权范围内直接执行，无需重复确认。未获明确授权、授权不清，或范围/风险发生实质变化时，先向用户确认。
- 创建 PR 的授权不覆盖合并 PR 或发布；合并和发布必须分别获得用户对该动作的明确授权，同一范围内已有授权不重复索要。
- 用户要求推送或创建 PR 时，读取 `skills/pr/SKILL.md`；仅本地开发与本地提交不强制触发 `skills/pr/SKILL.md`、PR 前质量门或 `code-review` 独立审查（按提交前确认与最小验证推进即可）；推送/创建 PR 前必须先通过 `skills/code-review/SKILL.md` 独立只读审查及 `rules/common/testing.md` 的 PR 前质量门，未审核通过严禁提交 PR。PR 描述只记录真实结果、未运行项与剩余风险，无模板时写明背景、核心改动、验证、风险与回滚；失败检查不得跳过，新提交应取消同 PR 过期 CI。
- Subagent 默认不得执行外部写操作，由主 Agent 按本规则处理。非 Git 外部写入（通知、公开账号、配额/定时任务）、超时 `UNKNOWN` 恢复与异步委派见 `references/external-actions.md`。
