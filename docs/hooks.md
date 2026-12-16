# Hooks 系统

## 契约

- `PreToolUse` 负责调用前校验或阻止；`PostToolUse` 负责调用后检查；`Stop` 负责必要的最终门；`PreCompact` 只保存高恢复价值状态。
- 自定义 Hook 从 stdin 读取 JSON；警告写 stderr，只有协议需要时写 stdout。
- 退出码 `0` 表示继续，`2` 仅供 `PreToolUse` 阻止调用，其他非零表示记录错误但不自动阻止。

## 摘要与 Profile

- 摘要保留目标、决策、关键文件、验证结果与风险；不按轮数机械总结，不保存完整 transcript，不覆盖用户规则和决策；敏感内容只记录风险和证据位置，不持久化原值。
- `ECC_HOOK_PROFILE` 支持 `minimal`、默认 `standard` 和 `strict`；`ECC_DISABLED_HOOKS` 禁用指定 Hook ID。
- `standard`、`strict` 默认启用提交检查：疑似密钥命中或试图通过 `--no-verify` / `-n` / `-c core.hooksPath=...` 绕过 Git Hook 时阻止提交，提交格式与调试代码仅警告；`minimal` 不启用此 Hook。它不替代目标项目的安全检查与质量门。
- 提交检查按 Bash 语法识别重定向，保留引号内和转义的尖括号。其他 Shell 对多位文件描述符的解释可能不同，跨 Shell 使用时建议把数字消息用引号括起来，并与重定向分开。
- 合并时，Hook 只对与单个合入提交路径和内容完全一致的文件消除重复的调试提示和少数明确的测试占位符误报。其他疑似密钥仍会阻止提交，包括同一测试文件里的其他凭据。无法核实来源时保留原检查。
- 依赖上述测试占位符例外时，请先单独执行 `git add`，再独立执行 `git commit --no-edit` 或 `git commit -m "静态消息"`，可用 `git -C` 指定仓库。复合命令、动态参数或未确认只提交当前暂存区的选项不能使用例外。暂存差异超过扫描缓冲区或扫描超时也会阻止提交。
- `check-edited-file`（`post:edit:quality`）提供兼容性提示，可通过 `ECC_DISABLED_HOOKS` 单独关闭
  `post:edit:console-log` 或 `post:edit:code-size`。项目的 lint、类型规则和质量门仍须独立执行。
  - `Edit` / `MultiEdit` 优先使用 `tool_response.originalFile`，缺失时按相反顺序还原能唯一定位的替换。
    对比编辑前后的完整行，保留真实跨行关系。仅在文件行数净增长时提示文件超限。
  - 没有原文且无法定位时，仅比较可用的替换片段，按换行符差估算增长，不猜测行号。
    重复片段、删除拼接或末尾换行变化可能影响判断。`Write` 和仅提供路径的旧调用仍检查整文件。
  - 此 Hook 以退出码 0 将提示写入 stderr。[Claude Code](https://code.claude.com/docs/en/hooks) 不会将这类输出传给模型。
    提示数只衡量脚本输出，不能用来推算模型上下文或 token 节省。

## 权限

仅为受信任、定义明确的计划启用自动接受；探索性工作保持确认。禁止使用 `dangerously-skip-permissions`，工具权限使用受控配置。
