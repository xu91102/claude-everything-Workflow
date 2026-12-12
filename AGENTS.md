# 工作流规则

优先级：用户指令 > 项目 AGENTS/规则与项目同名 Skill > CEW 全局规则与 Skill。

## 沟通

- 默认精简：先结论，再给最关键的 1–3 点原因与下一步；日常中文，术语/缩写紧跟通俗解释，区分事实、推测与阻塞；SQL、长日志、完整清单等细节放文件或等追问再展开，验收结论、阻塞与风险不得省略。
- 同一事实只说一次，不逐条播报工具操作，不贴大段日志；大结果只报摘要、退出码与原文路径，不凭截断判通过。

## 工程入口与红线

- 提问、探讨方案或改动边界未明确前，只做只读调查与回答，不改文件、不建分支、不执行外部写操作；仅在明确要求动手后实施。
- 改行为前先看调用方和同类实现，确认要保留的行为。涉及共享逻辑、并发、资源或写入时，按 `rules/02-implementation.md` 检查失败路径。
- 明确且低风险的 1–2 文件小修直接按核心红线与 `rules/common/testing.md` 实施验证，不必绕道 `using-superpowers`；需决策、正式 Spec、跨模块/高风险改动、多票并行或显式流程时再读对应 Skill / `using-superpowers`，多份文档同轮并发读取。
- 本地开发与提交以新鲜测试/验证为准，不强制触发 `code-review`；提交/创建 PR 前必须先通过 `code-review` 独立审查（禁自审），审核通过后才允许提交 PR，未经审查通过或用户单独授权严禁合并 PR（`gh pr merge`）。
- 禁止硬编码密钥/token/密码、SQL 拼接、未校验外部输入、明文存储密码、绕过验证或 Hook，以及提交调试残留、依赖目录或敏感配置。

## 规则按需加载

- 按需读取，不默认全量加载 `rules/` 或 `rules/common/`；先查项目根 `rules/`，否则按宿主回退（Antigravity `~/.gemini/config/plugins/claude-everything-workflow/references/rules/`、Codex `~/.codex/rules/`、Claude `~/.claude/rules/` 与 `~/.claude/references/rules/`），个人修改优先。
- `01-base.md`：执行原则、第一性原则与流程边界
- `02-implementation.md`：架构兼容、实施风险、错误处理、代码规模与安全禁止项
- `05-git-workflow.md`：Worktree 分支开发、提交格式、PR 契约与外部写操作边界
- `common/testing.md`：测试、验证分层与完成声明证据
