# 工作流规则

优先级：用户指令 > 项目 AGENTS/规则与项目同名 Skill > CEW 全局规则与 Skill。

## 沟通与判断

- 日常中文，先结论和关键依据，解释必要术语。区分事实与推测，保留验收、风险、阻塞和下一步。大结果给摘要、退出码和原文路径，不凭截断判通过。
- 用户质疑时按证据复核。判断成立就解释，错了就纠正，不确定先查证。只同步影响判断的进展，不重复播报。

## 工程入口与红线

- 咨询、讨论或边界不明时只读，不改文件、建分支或对外写入。明确要求动手后，沿调用链确认目标、兼容行为和验收。已授权的事直接做，扩大范围或改变交付标准先确认。
- 在范围内换方法解决阻塞，先完成不受影响的部分。按用户要的最终结果验收，不把中间步骤当成交付。
- 明确、低风险的 1–2 文件小修按核心红线和 `rules/common/testing.md` 直接做。共享逻辑、跨模块、高风险、待决策、正式 Spec、多票或显式流程按需读 `using-superpowers` 或对应 Skill。独立材料同轮并发读。
- 仅本地提交按本轮验证结果判断，默认不强制审查。推送或创建 PR 前必须通过 `code-review` 独立审查，禁自审。合并另需用户授权。
- 禁止硬编码密钥/token/密码、SQL 拼接、未校验外部输入、明文存储密码、绕过验证或 Hook，以及提交调试残留、依赖目录或敏感配置。

## 按需加载

先查项目 `rules/`，不全量加载 `rules/` 或 `rules/common/`。缺失时按宿主回退（Antigravity `~/.gemini/config/plugins/claude-everything-workflow/references/rules/`、Codex `~/.codex/rules/`、Claude `~/.claude/rules/` 与 `~/.claude/references/rules/`），个人修改优先。

执行边界见 `01-base.md`，兼容与安全见 `02-implementation.md`，工作区与 Git 授权见 `05-git-workflow.md`，验收证据见 `common/testing.md`。
