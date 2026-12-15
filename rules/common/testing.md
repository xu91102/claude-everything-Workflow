# 测试与验证

## 完成声明与验证证据

- 声明完成、修复、通过或 ready 前，必核对最终状态的命令输出与`退出码`，提供真实`验证证据`；修复需复现/回归证据，委派结果须核对差异与验证。未执行项、原因与风险须如实报告，不得算通过。
- 本轮输入未变的结果可直接复用；改动或疑点出现后重跑受影响项。预期 TDD RED 留在实现循环，意外失败交 `skills/systematic-debugging/SKILL.md`。

## 验证分层与 PR 质量门

- 优先项目已有脚本与覆盖率。常规小修只跑覆盖改动面的最小验证；高风险、跨模块或 PR 前按影响面跑质量门（本仓运行 `npm run verify`）：1. 仓库卫生与安全 2. Lint/Format 3. 单测/组件 4. 类型与构建 5. 关键路径 E2E。
- 行为变化与公共 API 按 `skills/test-driven-development/SKILL.md` 验证，同步检查调用方保留行为；高风险补异常、边界、并发重复、部分失败与权限场景。真实用户流程验收见 `skills/feature-acceptance/SKILL.md`（Playwright 细节见 `skills/feature-acceptance/references/e2e-testing.md`）。
- PR 前逐项报告命令、通过/失败数、未运行/不适用原因及剩余风险。
