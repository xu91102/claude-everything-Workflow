# 工作流规则

优先级：用户指令 > 项目 AGENTS/规则与项目同名 Skill > CEW 全局规则与 Skill。

## 沟通与红线

- 中文作答，先结论与 1–3 点证据/下一步；区分事实、推测、阻塞。大输出给摘要、退出码与路径。
- 边界未明前只读不改文件/不写外部；明确动手且可逆的本地实现直接推进到底，不中途求计划确认。
- 改行为先查调用方与保留边界；1–2 文件低风险小修直接按 `rules/common/testing.md` 只跑直接相关最小验证，不扩跑全量。高风险、跨模块或需决策/Spec/多票按需读 `using-superpowers`。
- 本地开发看新鲜验证；推送/建 PR 前必过 `code-review` 独立审查（禁自审），合并需单独授权。禁硬编码密钥、SQL 拼接、未校验输入、明文密码及绕过验证/Hook。

## 规则按需加载

- 不默认全量读；先查项目根 `rules/`，否则按宿主回退（Antigravity `~/.gemini/config/plugins/claude-everything-workflow/references/rules/`、Codex `~/.codex/rules/`、Claude `~/.claude/rules/` 与 `~/.claude/references/rules/`），个人修改优先：
  - `01-base.md`：复用边界与范围变更
  - `02-implementation.md`：调用方兼容、异步/边界防错与安全
  - `05-git-workflow.md`：Worktree、提交格式与 PR/Subagent 边界
  - `common/testing.md`：完成证据、验证分层与 PR 质量门
