# Claude Everything Workflow

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![CI](https://github.com/xu91102/claude-everything-Workflow/actions/workflows/ci.yml/badge.svg)](https://github.com/xu91102/claude-everything-Workflow/actions/workflows/ci.yml)

**面向 Claude Code 和 Codex 的可复用工程工作流。**

[English](README.md) · **简体中文**

让编程 Agent 用一致的方法排查问题、实现改动、审查结果，并清楚报告实际验证了什么。Claude Everything Workflow（CEW）将规则、任务技能和辅助脚本打包为可安装的 Agent Harness，也就是围绕 Agent 的指令与工具体系。

CEW 使用你已有的项目和模型，不提供模型，也不替代 Claude Code 或 Codex。首页提供中英文版本，分发的工作流指令目前以中文为主。

[安装](#安装) · [如何使用](#如何使用) · [设计原则](#设计原则) · [文档](#文档)

## 它能做什么

| 场景 | CEW 提供的支持 |
| --- | --- |
| 交付改动 | 从明确需求到实现、审查、验证的完整路径。 |
| 排查故障 | 调用链追踪、可检验假设、定向实验，以及有证据的根因报告。 |
| 审查代码 | 基于固定版本和明确范围，按风险选择审查深度。 |
| 处理较大任务 | 按需使用正式设计、依赖任务、隔离并行执行和交接。 |
| 控制上下文 | 精简入口，只加载与当前任务有关的详细材料。 |
| 如实报告进展 | 区分已定位、已修复、测试通过、CI 通过和已发布。 |

## 安装

也支持 **Claude Code / Codex 插件安装**，从 GitHub 插件市场获取并更新，保留原有 npm 安装方式。见[插件安装与更新](docs/plugins.md)。

### 环境要求

- 已安装并配置 Claude Code、Codex 和/或 Antigravity。
- Node.js **18+**，以及 npm/npx。
- macOS/Linux：Bash 和 `rsync`（安装 Claude Code / Codex 时需要 `rsync`）。Windows：PowerShell；Git Bash/WSL 配有 Bash 和 `rsync` 时也可使用 shell 安装器。

### 从 npm 安装

先预览，再执行安装（默认安装 Claude Code 和 Codex；若本机已存在非软链 `~/.gemini` 会一并自动同步 Antigravity）：

```sh
npx claude-everything-workflow install --dry-run
npx claude-everything-workflow install
```

只安装到其中一个（若本机尚未有 `~/.gemini`，请使用 `--antigravity-only` 显式安装）：

```sh
npx claude-everything-workflow install --claude-only
npx claude-everything-workflow install --codex-only
npx claude-everything-workflow install --antigravity-only
```

### 从源码安装

```sh
git clone https://github.com/xu91102/claude-everything-Workflow.git
cd claude-everything-Workflow
npm install --ignore-scripts --no-package-lock
node bin/claude-everything-workflow.js install --dry-run
node bin/claude-everything-workflow.js install
```

命令行入口会按系统选择 shell 或 PowerShell 安装器，同样支持 `--claude-only`、`--codex-only` 和 `--antigravity-only`。npm 命令安装已发布版本；源码命令安装当前 checkout 中的内容。

### 安装会修改什么

| 宿主 | 安装目录 | 接入方式 |
| --- | --- | --- |
| Claude Code | `~/.claude/` | 共享工作流文件、`CLAUDE.md` 入口、规则，以及合并后的 hooks 配置。 |
| Codex | `~/.codex/` | 共享工作流文件、`AGENTS.md` 和合并到 `hooks.json` 的 JS/TS 异常检查。需在 `/hooks` 审阅并信任。 |
| Antigravity (Gemini) | `~/.gemini/config/plugins/claude-everything-workflow/` | 原生插件（`plugin.json`、`hooks.json` 与 `hooks/`、`rules/AGENTS.md`、按需加载的 `references/rules/`、`skills/`、`scripts/learning/`）。 |

安装修改的是用户级目录，可能影响多个项目。顶层配置内容不同时会先备份；共享目录中的同名文件按仓库版本同步。未知文件通常保留，已登记的退役文件按明确清单清理。升级前请备份对共享文件的个人修改。不要直接复制整个 `rules/` 目录，安装器会处理不同宿主各自的规则加载位置。

Codex 安装器会保留 `~/.codex/rules/02-implementation.md` 中的个人修改；Antigravity 安装器也对 `~/.gemini/config/plugins/claude-everything-workflow/references/rules/02-implementation.md` 采用相同的 Git 三方合并机制。首次升级会记录本次分发的规则，供后续版本比较。此后上游规则变化时，安装器用 Git 自动合并互不冲突的改动。遇到冲突或 Git 不可用时，个人规则继续生效，安装日志会给出新版规则副本和手动合并方法。

Antigravity 插件只把入口 `rules/AGENTS.md` 放入自动加载目录 `rules/`，其余详细规则放在 `references/rules/` 按需读取。默认 `install` 仅在存在非符号链接的 `~/.gemini` 目录时自动同步 Antigravity，不存在则跳过；需要首次显式安装时使用 `--antigravity-only`。若存在旧版 `~/.gemini/AGENTS.md`，安装器不会擅自删除，只打印提示供你手动备份或移除。

全新安装时，CEW 将执行原则、Git 和安全规则放入 Claude Code 自动读取的 `~/.claude/rules/`，其余规则从 `~/.claude/references/rules/` 按需读取。升级时，本次迁移的三份规则如有个人修改，仍在原处生效。更早版本遗留的退役规则也可能继续加载。

### 从旧版斜杠命令升级

仓库已退役 `commands/` 目录。升级时安装器会自动清理旧版分发的斜杠命令文件（个人自建文件与符号链接目录会保留）。升级后在 Claude Code 中输入旧命令会提示命令不存在，改用自然语言描述需求或使用对应 Skill 即可：

| 旧斜杠命令 | 当前入口 |
| --- | --- |
| `/pr` | `pr` 技能（`skills/pr/SKILL.md`） |
| `/verify` | `rules/common/testing.md` 中的 PR 前质量门 |
| `/code-review` | `code-review` 技能（`skills/code-review/SKILL.md`） |
| `/to-spec` | `spec-gate` 技能（`skills/spec-gate/SKILL.md`） |
| `/learn` | `continuous-learning-v2` 技能（`skills/continuous-learning-v2/SKILL.md`） |

在 Antigravity 下，沉淀后的学习产物存放在 `references/skills/learn/<category>/`；升级不会删除旧 `skills/learn/` 下已有的个人学习文件。

### 浏览器验证（可选）

需要在你已登录的页面上做交互式核对时，让 agent 连接你当前的 Chrome，而不是新开浏览器。Claude Code 插件安装会通过仓库根目录的 `.mcp.json` 注册 `chrome-devtools` MCP；npm 安装需手动添加：

```sh
# Claude Code
claude mcp add -s user chrome-devtools -- \
  npx -y chrome-devtools-mcp@latest --autoConnect \
    --no-usage-statistics --no-performance-crux

# Codex
codex mcp add chrome-devtools -- \
  npx -y chrome-devtools-mcp@latest --autoConnect \
    --no-usage-statistics --no-performance-crux
```

需要 Node.js 20.19+、Chrome 144+，并在 `chrome://inspect/#remote-debugging` 启用远程调试。已有同名 `chrome-devtools` 配置时，需为其补上 `--autoConnect`，否则会新开浏览器而不是复用当前 Chrome。agent 会先列出已打开的页面，按项目地址选中标签页。可复跑的 `npx playwright test` 仍使用独立浏览器，登录态通过 `storageState` 准备。

## 如何使用

加载 [CEW 入口](AGENTS.md)、规则和技能后，直接描述想要的结果即可。[路由](skills/using-superpowers/SKILL.md) 按交付结果和依赖判断规模。只咨询时保持只读。

| 需求示例 | 默认做法 |
| --- | --- |
| “修好任务截止日期校验，保留闰日和清空功能。” | 同一行为即使涉及多个入口和测试也不拆。低风险时按符号定位调用方和已有测试，不预读整套流程。先复现，再验证修复、正常对照及副作用。发现影响扩大时沿依赖补查。 |
| “修好日期校验和启动参数解析。” | 中任务由一人完成多处局部修复，逐项验证。即使有空闲工作区也不用拆。 |
| “分期交付导入和审计报表。” | 须分阶段或多块复杂工作需独立集成时才按大任务拆解。每期局部改动仍由一人完成。只有多块复杂工作可隔离、写入互斥且收益足以抵消协调开销时才并行。 |

优先复用项目的自动化验收。核心流程和分期任务也先通过真实入口核对正常、异常、恢复结果与副作用。缺断言时补到原测试中。已确认的失败交回返修，复测新版本。

只有高风险、用户或项目明确要求独立执行、补测后仍缺关键证据或证据冲突时，才由未参与实现的执行者独立验收。前两种情况即使自动化通过也不能省略。必需的独立验收无法执行时标记 `BLOCKED`。大任务集成验收后、推送或创建 PR 前仍须独立代码审查。

规模与风险分开判断，小改动涉及权限等高风险时仍需设计审批。会话内拆分不自动建票。提交、推送、提 PR、合并与发布仍按[项目授权边界](rules/05-git-workflow.md)执行。

## 设计原则

1. **先有证据，再下结论。** 合理猜测不等于根因，本地检查通过也不等于生产发布成功。
2. **选择最短的适用流程。** 按任务和风险安排流程与验证，不为套模板而制造文档。
3. **按需加载上下文。** 入口保持精简，专项规则、技能和参考资料只在相关任务中读取。
4. **尊重项目约定与用户控制。** 保护现有改动，服从目标项目的明确要求。安装技能不自动授权发布、外部写入或破坏性操作。
5. **每项规则只有一个维护入口。** 路由、Git 边界和验证要求分别由指定来源维护，避免多套规则互相冲突。

这些指令用于引导 Agent 行为，不是运行时安全隔离，也不保证每次都能找到根因。仓库检查验证结构与约定，真实任务效果需要单独评估。

## 目录结构

```text
claude-everything-Workflow/
├── README.md             # 英文首页
├── README.zh-CN.md       # 中文首页
├── LICENSE               # MIT 许可证
├── AGENTS.md             # 共享规则入口
├── CLAUDE.md             # Claude Code 入口
├── skills/               # 任务工作流
├── rules/                # 项目及专项规则
├── hooks/                # Hook 实现
├── scripts/              # 安装与校验脚本
├── references/           # 详细指南及参考材料
└── harness/              # Skill 元数据与职责登记
```

## 文档

- [Skill 分类索引](skills/README.md)：可用工作流及其分类。
- [排障工作流](skills/systematic-debugging/SKILL.md)：调查方法与完成条件。
- [验证规则](rules/common/testing.md)：声明完成前需要哪些证据。

## 开发与贡献

在已安装依赖的源码目录运行：

```sh
npm run verify
npm run test:manifest
npm run test:invocation
npm run test:scenarios
npm run test:behavior
npm run test:install-rules
npm run verify:upstream
npm run pack:dry-run
```

`verify:upstream` 检查已登记的上游能力映射。`npx claude-everything-workflow verify` 检查已发布的分发包。这些检查无法证明与最新上游能力相同或 Agent 在真实任务中的表现。

`test:behavior` 在 PR 的 CI 中离线回放 8 道题的正反例及已评阅的执行证据。从源码目录运行，只需要 Node.js，无需认证或模型调用。题目、预期失败和回放范围见 `evals/behavior/README.md`。

`npm run eval:workflows -- --base HEAD` 预览防复发、独立验收、坏示例审计和反馈聚类的对照。题目、按需模型调用和计分方式见源码仓库 `evals/behavior/README.md`。

`test:scenarios` 检查路由题库和评测脚本。`npm run eval:scenarios -- --dry-run` 仅预览，去掉 `--dry-run` 会调用模型。比较两版指令生成的代码、返工次数和 token 用量，见源码仓库 `evals/first-pass.md`。

提交贡献时说明问题与预期行为，保持改动范围集中，并列出实际运行的检查。具体要求见 [Git 规则](rules/05-git-workflow.md)。

## 致谢

项目参考了 [Everything Claude Code](https://github.com/affaan-m/everything-claude-code)、[Superpowers](https://github.com/obra/superpowers) 和 [Matt Pocock 的 skills](https://github.com/mattpocock/skills)，并按本项目的工作流进行适配。

## 许可证

采用 [MIT 开源许可证](LICENSE)。Copyright © 2026 xu91102。
