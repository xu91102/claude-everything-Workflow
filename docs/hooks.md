# Hooks 系统

## 契约

- `PreToolUse` 负责调用前校验或阻止；`PostToolUse` 负责调用后检查；`Stop` 负责必要的最终门；`PreCompact` 只保存高恢复价值状态。
- 自定义 Hook 从 stdin 读取 JSON；警告写 stderr，只有协议需要时写 stdout。
- 退出码 `0` 表示继续，`2` 仅供 `PreToolUse` 阻止调用，其他非零表示记录错误但不自动阻止。

## 选择 Hook 运行时

每次通过 CEW CLI 安装或升级时，质量 Hook 优先使用 PATH 中的 Bun 1.4.2 或更高稳定版。找不到 Bun、版本不兼容或探测失败时自动选择 Node.js。安装器会打印所选运行时，探测时忽略相对路径和 npm 临时加入的 `node_modules/.bin`。源码安装可将下方的 `npx claude-everything-workflow` 换成 `node bin/claude-everything-workflow.js`。

```sh
npx claude-everything-workflow install --dry-run
npx claude-everything-workflow install
```

指定 `--hook-runtime=node` 会跳过 Bun 探测。指定 `--hook-runtime=bun` 会在没有兼容 Bun 时停止安装，避免旧版本读取项目的环境文件。以上选项只对本次安装生效。可配合 `--claude-only`、`--codex-only` 或 `--antigravity-only` 限定宿主。Codex 命令变化后在 `/hooks` 中重新审阅。

- Bun 只运行 Claude Code 和 Antigravity 的编辑、提交检查及 Codex 的补丁检查。安装器、学习观察器和市场插件保持 Node.js，仍需保留 Node.js 和 npm。
- 选择 Bun 后，宿主自身的 PATH 也需要能找到兼容的 `bun`。运行时不会自动切换。移除 Bun 前请用 `install --hook-runtime=node` 切回 Node.js。
- Bun 使用 CEW 自带的配置，关闭依赖自动安装和项目 `.env` 自动加载。检查范围与下方 Profile 规则保持一致。

## 摘要与 Profile

- 摘要保留目标、决策、关键文件、验证结果与风险；不按轮数机械总结，不保存完整 transcript，不覆盖用户规则和决策；敏感内容只记录风险和证据位置，不持久化原值。
- `ECC_HOOK_PROFILE` 支持 `minimal`、默认 `standard` 和 `strict`；`ECC_DISABLED_HOOKS` 禁用指定 Hook ID。
- `standard`、`strict` 默认启用提交检查：疑似密钥命中或试图通过 `--no-verify` / `-n` / `-c core.hooksPath=...` 绕过 Git Hook 时阻止提交，提交格式与调试代码仅警告；`minimal` 不启用此 Hook。它不替代目标项目的安全检查与质量门。
- 提交检查按 Bash 语法识别重定向，保留引号内和转义的尖括号。其他 Shell 对多位文件描述符的解释可能不同，跨 Shell 使用时建议把数字消息用引号括起来，并与重定向分开。
- 合并时，Hook 只对与单个合入提交路径和内容完全一致的文件消除重复的调试提示和少数明确的测试占位符误报。其他疑似密钥仍会阻止提交，包括同一测试文件里的其他凭据。无法核实来源时保留原检查。
- 依赖上述测试占位符例外时，请先单独执行 `git add`，再独立执行 `git commit --no-edit` 或 `git commit -m "静态消息"`，可用 `git -C` 指定仓库。复合命令、动态参数或未确认只提交当前暂存区的选项不能使用例外。暂存差异超过扫描缓冲区或扫描超时也会阻止提交。
- `check-edited-file`（`post:edit:quality`）提供兼容性提示，可通过 `ECC_DISABLED_HOOKS` 单独关闭
  `post:edit:console-log`、`post:edit:code-size` 或 `post:edit:exception-handling`。项目的 lint、类型规则和质量门仍须独立执行。
  - `Edit` / `MultiEdit` 优先使用 `tool_response.originalFile`，缺失时按相反顺序还原能唯一定位的替换。
    对比编辑前后的完整行，保留真实跨行关系。仅在文件行数净增长时提示文件超限。
  - 没有原文且无法定位时，仅比较可用的替换片段，按换行符差估算增长，不猜测行号。
    重复片段、删除拼接或末尾换行变化可能影响判断。`Write` 和仅提供路径的旧调用仍检查整文件。

## 异常处理检查

三个宿主在 `standard` 和 `strict` 下检查 JS/TS（含 JSX、TSX 和模块扩展名）的 `catch` 和常见 `.catch(...)` 回调。
空块、只有注释、只有 `return` 或直接返回布尔值、`null`、`undefined`、`[]` 时提示疑似吞错。允许仅清理资源的 `try…finally`。
每次只提示首处，退出码为 0，不阻止编辑或提交。用 `ECC_DISABLED_HOOKS=post:edit:exception-handling` 单独停用。

- [Claude Code](https://code.claude.com/docs/en/hooks) 同时注册编辑检查（`PostToolUse`）和提交前检查（`PreToolUse`），通过 `additionalContext` 提醒模型。
- [Codex](https://learn.chatgpt.com/docs/hooks) 当前通过 `.codex-plugin/hooks.json` / `~/.codex/hooks.json` 仅注册原生 `PostToolUse`（`apply_patch` 补丁检查，使用同一反馈字段）；提交前密钥和 `--no-verify` 门禁依赖目标项目 Git Hook 与规则。市场插件和 npm 安装器任选其一。后者保留已有 `~/.codex/hooks.json` 个人配置。首次使用或变更后需在 `/hooks` 审阅并信任。
- [Antigravity](https://antigravity.google/docs/hooks/?tab=cli) 同时注册提交前检查（`PreToolUse`）和编辑检查（`PostToolUse`：`write_file`、`edit_file` 含批量 `Edits` 数组及旧版写入和替换工具）。若宿主提供 `result`，在原结果后追加提示。旧版未提供时仅写 stderr，保留工具输出。

三个宿主均跳过项目内 `tmp/acceptance/` 与 `.tmp/acceptance/` 临时验收脚本的吞错提示（不跳过系统临时目录或普通测试文件）。Codex 和 Antigravity 仅分析工具输入中的代码片段。Shell 写文件、缺少上下文的局部替换、超长输入或复杂语法可能漏报。合法降级也可能触发提示，审查时仍需沿调用链确认异常处理方。

## 权限

仅为受信任、定义明确的计划启用自动接受；探索性工作保持确认。禁止使用 `dangerously-skip-permissions`，工具权限使用受控配置。
