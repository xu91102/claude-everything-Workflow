# 工作流规则

优先级：用户指令 > 项目 AGENTS/规则与项目同名 Skill > CEW 全局规则与 Skill。

## 沟通

- 日常中文，先结论和关键的 1–3 点原因与下一步，术语随文解释。区分事实、推测、阻塞，保留验收结论和风险。
- 不重复、不逐步播报。SQL、日志和清单按需展开，大结果给摘要、退出码与原文路径，不凭截断判通过。

## 工程入口与红线

- 提问、探讨方案或改动边界未明确前，只做只读调查与回答，不改文件、不建分支、不执行外部写操作；仅在明确要求动手后实施。
- 改行为先看调用方和同类实现，明确目标、应保留的行为和最可能的失败方式。复用证据，不另写计划。
- 明确、低风险的 1–2 文件小修按核心红线和 `rules/common/testing.md` 直接实施验证。涉及共享逻辑、持久化、权限、公共契约、跨模块或其他高风险改动，需决策、正式 Spec、多票或显式流程时，按需读 `using-superpowers` 或对应 Skill。多份独立材料同轮并发读取。
- 本地开发与提交以新鲜测试/验证为准，不强制触发 `code-review`；提交/创建 PR 前必须先通过 `code-review` 独立审查（禁自审），审核通过后才允许提交 PR，未经审查通过或用户单独授权严禁合并 PR（`gh pr merge`）。
- 禁止硬编码密钥/token/密码、SQL 拼接、未校验外部输入、明文存储密码、绕过验证或 Hook，以及提交调试残留、依赖目录或敏感配置。

## 规则按需加载

- 按需读取，不默认全量加载 `rules/` 或 `rules/common/`；先查项目根 `rules/`，否则按宿主回退（Antigravity `~/.gemini/config/plugins/claude-everything-workflow/references/rules/`、Codex `~/.codex/rules/`、Claude `~/.claude/rules/` 与 `~/.claude/references/rules/`），个人修改优先。
- `01-base.md`：执行原则、第一性原则与流程边界
- `02-implementation.md`：架构兼容、错误处理、代码规模与安全禁止项
- `05-git-workflow.md`：Worktree 分支开发、提交格式、PR 契约与外部写操作边界
- `common/testing.md`：测试、验证分层与完成声明证据
