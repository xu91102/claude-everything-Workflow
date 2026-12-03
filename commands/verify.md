---
description: 运行全面验证检查
---

# /verify - 代码验证

`/verify` 是 Superpowers 风格闭环中的 Verify Gate。推送或创建 PR 前，必须有明确验证结果：已运行检查、未运行检查及原因、失败项、剩余风险，以及是否可以进入 `/pr`。仅本地提交本身不触发 `/verify`，按 `rules/common/testing.md` 与改动风险对应的门禁执行（常规小修保持最小验证）。

对当前代码库运行全面验证。

## 使用方式

```
/verify          # 完整检查
/verify quick    # 仅构建+类型
/verify pre-pr   # PR 前相关质量门
```

## 验证流程

`quick` 只执行项目识别和构建/类型检查；`full` 执行完整流程；`pre-pr` 按 `rules/common/testing.md` 运行与本次改动相关的完整质量门层级，并补充 PR 风险、制品和描述建议；与改动无关的层级（如纯文档改动的构建、E2E）标为不适用并说明原因，不写成通过。

按以下顺序执行；层级遵循 `rules/common/testing.md` 的验证分层，此处只列出具体执行动作：

1. **项目识别**
   - 读取 `package.json`、workspace 配置、CI 配置和 README
   - 确认包管理器、monorepo package、已有脚本

2. **仓库卫生**
    - 检查临时文件、备份文件、调试残留
    - 检查 hooks / command / agent 配置引用是否存在
    - 对本仓库 Harness 配置运行 `node scripts/verify-harness.js`

3. **Lint 检查**
   - 运行代码检查器
   - 报告警告和错误

4. **测试套件**
   - 优先运行相关单测
   - PR 前运行与本次改动相关的仓库规定 server/web/package 测试（无关包或层级标为不适用并说明原因）
   - 报告通过/失败数量
   - 报告覆盖率（如项目已配置）

5. **构建与类型**
   - 运行项目构建命令；失败则报告错误并停止
   - 运行 TypeScript 类型检查并报告所有错误（文件:行号）

6. **E2E 检查**
   - 若项目已配置 Playwright，运行 E2E（如 `npx playwright test` 或 `package.json` 中的脚本）
   - 失败时报告 trace、screenshot、HTML report、test-results 路径

7. **Console.log 审计**
   - 搜索源文件中的 console.log
   - 报告位置

8. **Git 状态**
   - 显示未提交的更改
   - 显示自上次提交后修改的文件

## 输出格式

```
验证结果: [通过/失败]

构建:    [OK/失败/不适用]
类型:    [OK/X 错误/不适用]
Lint:    [OK/X 问题/不适用]
测试:    [X/Y 通过, Z% 覆盖率/不适用]
E2E:     [OK/失败/未配置/不适用]
日志:    [OK/X 个 console.log/不适用]

可提交 PR: [是/否]
```

## 参数

- `quick` - 仅构建 + 类型
- `full` - 所有检查（默认）
- `pre-commit` - 提交相关检查
- `pre-pr` - 相关完整质量门 + 与风险相关的安全检查

## PR 前补充

`pre-pr` 模式需要按 `rules/05-git-workflow.md` 核对 PR 契约，并输出：

- 已运行命令和结果
- 未运行检查及原因
- 失败制品路径
- 剩余风险和建议的 PR 描述
