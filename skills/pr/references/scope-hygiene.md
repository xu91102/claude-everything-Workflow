# PR 与分支范围净化

当分支基线过期、混入无关提交/文件，或用户要求“只保留本次相关改动”时按需使用。不要凭记忆判断范围，先以真实差异核对。

## 1. 固定目标范围

1. 运行 `git status --short --branch` 检查脏文件与分支。
2. 确定目标基线（通常为 `origin/main`），抓取远端引用后再对比真实清单：
   - 已有 PR：`gh pr view <num> --json url,title,isDraft,headRefName,baseRefName,commits,files`
   - 本地分支：`git diff --name-only origin/<base>...HEAD` 与 `git log --oneline origin/<base>..HEAD`
3. 以用户原话确认的目标文件/功能为准，列出“应保留 / 应剥离 / 待确认”三栏；不要自行把“顺手相关”的改动塞进本次 PR。

## 2. 净化方式

- **少数无关文件（原地剥离）**：
  - 跟踪文件用 `git restore --source=origin/<base> -- <paths>` 恢复到基线；
  - 本分支误增的无关文件用 `git rm <paths>` 移除；
  - 单独提交净化动作并保留清晰提交信息。
- **基线错误或混入大量历史提交（干净重建）**：
  - 确认目标提交列表后，从最新 `origin/<base>` 另建干净分支/worktree；
  - 仅 `cherry-pick` 本次需要的提交；
  - 仅在用户明确授权推送/改写远端分支时使用 `git push --force-with-lease` 更新原 PR，否则新建或停下确认。

## 3. 复验与回报

1. 针对净化后的最终文件集合重跑最小相关校验、测试与 `git diff --check origin/<base>...HEAD`。
2. 重新读取 `gh pr view` 或 `git diff --name-only origin/<base>...HEAD`，确认仅剩目标改动。
3. 汇报精确文件列表、净化方式（原地剥离或基线重建）、验证结果与阻塞项。
