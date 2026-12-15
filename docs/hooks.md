# Hooks 系统

## 契约

- `PreToolUse` 负责调用前校验或阻止；`PostToolUse` 负责调用后检查；`Stop` 负责必要的最终门；`PreCompact` 只保存高恢复价值状态。
- 自定义 Hook 从 stdin 读取 JSON；警告写 stderr，只有协议需要时写 stdout。
- 退出码 `0` 表示继续，`2` 仅供 `PreToolUse` 阻止调用，其他非零表示记录错误但不自动阻止。

## 摘要与 Profile

- 摘要保留目标、决策、关键文件、验证结果与风险；不按轮数机械总结，不保存完整 transcript，不覆盖用户规则和决策；敏感内容只记录风险和证据位置，不持久化原值。
- `ECC_HOOK_PROFILE` 支持 `minimal`、默认 `standard` 和 `strict`；`ECC_DISABLED_HOOKS` 禁用指定 Hook ID。
- `standard`、`strict` 默认启用提交检查：疑似密钥命中时阻止提交，提交格式与调试代码仅警告；`minimal` 不启用此 Hook。它不替代目标项目的安全检查与质量门。
- 合并时，Hook 只对与单个合入提交路径和内容完全一致的文件消除重复的调试提示和少数明确的测试占位符误报。其他疑似密钥仍会阻止提交，包括同一测试文件里的其他凭据。无法核实来源时保留原检查。
- 依赖上述测试占位符例外时，请先单独执行 `git add`，再独立执行 `git commit --no-edit` 或 `git commit -m "静态消息"`，可用 `git -C` 指定仓库。复合命令、动态参数或未确认只提交当前暂存区的选项不能使用例外。暂存差异超过扫描缓冲区或扫描超时也会阻止提交。
- `check-edited-file`（Hook ID `post:edit:quality`，仍兼容单独禁用 `post:edit:console-log` 与 `post:edit:code-size`）是兼容性提示，不替代目标项目 lint 或类型规则；`Edit` / `MultiEdit` 仅检查本次新增或修改行及文件净增长，不因存量代码产生无关告警，`Write` 及无增量信息的调用仍检查整文件；项目已有等价检查或约定不适用时，可用 `ECC_DISABLED_HOOKS` 关闭相应提示，不能借此绕过项目质量门。

## 权限

仅为受信任、定义明确的计划启用自动接受；探索性工作保持确认。禁止使用 `dangerously-skip-permissions`，工具权限使用受控配置。
