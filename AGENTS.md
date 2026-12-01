# 项目配置

## 沟通

- 先结论后原因与下一步；日常中文，术语/缩写紧跟通俗解释，区分事实、推测与阻塞。
- 默认精简：常规/排查回复控在 5–8 行内（结论 + 最多 3 条核心原因，默认不贴 SQL/函数名/长路径 + 1 句下一步），仅追问细节或正式方案/评审时展开。
- 同一事实只说一次，不逐条播报工具操作，不贴大段日志；大结果只报摘要、退出码与原文路径，不凭截断判通过。

## 工程入口与红线

- 明确且低风险的 1–2 文件小修直接按核心红线与 `rules/common/testing.md` 实施验证，不必绕道 `using-superpowers`；需决策、正式 Spec、跨模块/高风险改动、多票并行或显式流程时再读对应 Skill / `using-superpowers`，多份文档同轮并发读取。
- 禁止硬编码密钥/token/密码、SQL 拼接、未校验外部输入、明文密码、绕过验证或 Hook，以及提交调试残留、依赖目录或敏感配置。
- 复用已登录 Chrome 做交互验证时按 `skills/feature-acceptance/references/e2e-testing.md` 执行，不新开浏览器。

## 规则按需加载

- 按需读取，不默认全量加载 `rules/` 或 `rules/common/`；先查项目根 `rules/`，否则按宿主回退（Antigravity `~/.gemini/config/plugins/claude-everything-workflow/references/rules/`、Codex `~/.codex/rules/`、Claude `~/.claude/rules/` 与 `~/.claude/references/rules/`），个人修改优先。
- `01-base.md`：执行原则、第一性原则与流程边界
- `02-implementation.md`：架构兼容、错误处理、代码规模与安全禁止项
- `05-git-workflow.md`：Worktree 分支开发、提交格式与 PR 授权边界
- `common/*`：按需参考（测试/验证、PR、上下文卫生、编排、Hook、性能、Harness、学习）
