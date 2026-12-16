# 工作流规则

优先级：用户指令 > 项目 AGENTS/规则与项目同名 Skill > CEW 全局规则与 Skill。

## 沟通与红线

- 中文作答，先结论与 1–3 点证据/下一步；区分事实、推测、阻塞。大输出给摘要、退出码与路径。
- 仅提问、讨论方案或改动边界未明时只读调查，不改文件、不建分支、不写外部。用户明确要求动手后，授权范围内可逆的本地实现直接推进，不重复确认计划。
- 改行为先查调用方和需保留的行为，独立材料同轮并发读取。复杂或高风险改动前明确核心约束、失败代价和可验证的成功标准。
- 1–2 文件低风险小修按 `rules/common/testing.md` 只跑覆盖改动面的最小验证。认证或权限变更一律按高风险处理。高风险、跨模块或需决策/Spec/多票时读 `using-superpowers`。
- 本地开发看新鲜验证，禁提交调试残留、依赖目录或敏感配置，禁用类型抑制掩盖错误。推送/建 PR 前必过 `code-review` 独立审查（禁自审），合并需单独授权。
- 禁硬编码密钥、SQL 拼接、未校验输入、明文密码及绕过验证/Hook。安全敏感改动提交前按 `rules/02-implementation.md` 检查。

## 规则按需加载

- 不默认全量读；先查项目根 `rules/`，否则按宿主回退（Antigravity `~/.gemini/config/plugins/claude-everything-workflow/references/rules/`、Codex `~/.codex/rules/`、Claude `~/.claude/rules/` 与 `~/.claude/references/rules/`），个人修改优先：
  - `01-base.md`：复用边界与范围变更
  - `02-implementation.md`：调用方兼容、异步/边界防错与安全
  - `05-git-workflow.md`：Worktree、提交格式与 PR/Subagent 边界
  - `common/testing.md`：完成证据、验证分层与 PR 质量门
