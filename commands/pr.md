---
description: 推送分支并创建 Pull Request 的标准工作流（含提交）
---

# /pr - 提交与创建 PR

`/pr` 是 Superpowers 风格闭环中的 PR Gate。进入本命令前必须已有 `/verify` 或等价验证结果，并确保已完成 `skills/code-review/SKILL.md` 独立只读审查（含此前跳过逐次审查的 1–2 文件低风险小修）；如果验证失败或未运行关键检查，先回到验证和修复阶段，除非用户明确授权带风险继续。

把当前工作区中的有效改动整理成可提交、可审阅、可追踪的 PR。

默认创建 Ready for review（可审查）PR；只有用户明确要求草稿或传入 `--draft` 时才创建 Draft PR。

## 使用方式

```text
/pr                         # 默认创建 Ready PR
/pr --draft                 # 创建 Draft PR
/pr --staged                # 只处理已暂存内容
/pr "fix: 修复登录过期处理"   # 使用指定提交标题
```

使用 `--staged` 时，只审查和提交已暂存内容，不主动修改暂存区；如果发现完成 PR 所需文件尚未暂存，先询问用户。

## 先检查

1. 读取仓库根目录 `AGENTS.md`、`CLAUDE.md` 或同类项目指令。
2. 运行 `git status --short --branch`，确认当前不在 `main`、`master`、`prod` 等受保护分支。
3. 区分本次任务改动与无关脏文件；不要擅自回滚或混入用户改动。
4. 查看 `package.json`、CI 配置和 README，识别项目使用的包管理器与验证命令。
5. 确认已有 `/verify` 或等价验证结果；若没有，先运行匹配改动范围的验证并记录结果。

## 默认流程

1. 汇总本次改动范围。
2. 按 `rules/common/testing.md` 与 `rules/05-git-workflow.md` 选择验证命令与 PR 契约。
3. 优先运行与改动范围匹配的最小验证。
4. PR 前补齐 `rules/common/testing.md` 定义的完整相关质量门（仓库卫生 → lint/format → 相关单测 → 类型与构建 → 关键路径 E2E）；与改动无关的层级标为不适用并说明原因。
5. 修复可安全修复的失败项，并重跑相关验证。
6. 只暂存本次任务相关文件。
7. 使用 conventional commit 提交。
8. 按 `rules/05-git-workflow.md` 的授权边界执行推送与创建 PR。
9. 创建 PR 后报告链接、验证结果、风险点和未运行检查。

若当前工作来自 tracker ticket，在 commit/PR 描述中加入不会误触发关闭的 ticket reference
及验证摘要。创建 PR does not authorize closing、resolve、改 label 或解锁其他 ticket；
这些 mutation 仍由 `implement` Skill 的完成门禁和外部写确认负责。

## 验证选择

优先使用项目已有脚本，不发明新命令：

```bash
pnpm lint
pnpm test
pnpm build
pnpm test:e2e
```

monorepo 中优先使用 filter 缩小范围：

```bash
pnpm --filter <pkg> test
pnpm --filter <pkg> build
```

如果项目有 Playwright，失败时收集 `playwright-report`、`test-results`、trace 和 screenshot 路径。

## PR 描述

没有模板时使用：

```markdown
## 背景

## 核心改动

## 验证
- 命令：结果

## 风险与回滚
```

## 约束

- 不要声称测试通过，除非确实执行过。
- 不要跳过失败检查直接提交，除非用户明确授权。
- 不要把无关文件混入提交。
- 不要在受保护分支直接提交。
- Git/PR 操作的授权边界统一见 `rules/05-git-workflow.md`。
