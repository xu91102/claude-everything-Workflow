# Skills 分类索引

每个 Skill 都要在本项目内讲清何时使用、如何判断、做完怎么验证。共用约定引用本地规则，长案例放同目录参考文件。不要把第三方 Skill 的链接、仓库坐标、安装指令或原稿放进这里。

正式 skill 保持 `skills/<skill-name>/SKILL.md` 平铺结构，兼容 Claude Code、Codex 和打包安装的发现方式。分类只在本索引维护，不用物理嵌套目录；需要长材料时，放到对应 skill 的 `references/`。

入口只维护选择与通用约束：`using-superpowers` 的过程返回处理在 `references/process-outcomes.md`，`implement` 的 ticket 状态机在 `references/ticket-delivery.md`。只在对应模式读取；普通直接交付不加载这两份引用。

调用策略登记在 `harness/manifest.json`，由 `npm run verify` 按宿主校验。`implicit` 允许模型在命中描述与正文条件时调用，不等于授权外部写入；本项目需要明确请求的入口接受自然语言，不要求用户再输入 `/name` 或 `$name`；路由不能把任务复杂度当作用户请求。Skill 正文仍按命中后加载，不能把分类索引当作全量加载清单。

实施、审查、E2E 和持续学习依赖的能力允许工作流按条件调用，仍遵守各自的用户请求、同意和写入边界。`handoff`、`triage`、`sharpen` 仅在用户明确请求相应任务时使用；宿主允许模型识别自然语言请求，正文仍限制任务范围。

## Process / 门禁

- `using-superpowers`：工程交付及明确请求的工程工作流的 skill 路由、优先级和完成声明纪律。
- `grilling`：对计划、设计或重大用户决策进行单问式压力测试。
- `sharpen`：显式请求时加深任务（顶尖做法、原始材料、方法工具、外部判据），用专业术语与相邻领域重述并改写 prompt；来自 cursor/plugins pstack 的 sharpen 与 reframe。
- `spec-gate`：显式 formal spec 或高风险任务的零访谈成稿、自审和用户批准门。
- `to-tickets`：把已批准工作拆成 tracer-bullet tickets 和 blocking graph。
- `pr`：推送分支与创建 PR 的提交、验证、描述与授权边界流程。
- `implement`：执行用户授权的低风险 direct scope、已批准 Spec scope 或 frontier ticket；支持串行交付与安全并行多票（`references/parallel-delivery.md`）。
- `triage`：对 Issue/外部 PR 分类、验证并形成 agent-ready brief。
- `handoff`：将当前上下文脱敏压缩到临时 Markdown，供全新 session 接续。

## 旁路设计能力

- `codebase-design`：deep module、interface、seam、adapter、leverage、locality 设计及只读架构审计。

## Engineering / 开发实践

- `code-review`：基于固定基点和已确认范围启动独立只读子智能体审查，高风险升级为 Standards/Spec 双轴隔离审查；不提供自我审查，代理不可用时阻塞。
- `test-driven-development`：行为变化的 Red Test Gate。
- `systematic-debugging`：区分普通明确失败与疑难故障；预期 TDD RED 留在实现循环。
- `resolving-merge-conflicts`：按双方原始意图逐 hunk 解决 merge/rebase 冲突。
- `feature-acceptance`：建立/维护项目验收工具、功能地图与可重跑 Playwright E2E（`references/e2e-testing.md`）；按用户或项目验收合同执行真实流程并复核证据。

## Harness / 上下文与编排

- `continuous-learning-v2`：学习系统的观察 Hook、project/global instinct、学习评估和演化。

## Learn / 学习沉淀

学习目录 `learn/` 经 `continuous-learning-v2` 的 `eval` 质量门确认学习模式，必须继续按 `skills/learn/<category>/` 分类保存。
