# Learn 操作参考

原斜杠命令入口已退役，本文件保留 Continuous Learning 的操作说明。用户可直接用自然语言提出需求（如“评估当前会话可复用模式”“查看学习项目注册表”“预览直觉推广”），宿主不再注册原生斜杠命令。请求缺少或无法识别操作时，只显示帮助，不猜测、不执行写操作。整体模型与安全边界以 `skills/continuous-learning-v2/SKILL.md` 为准。

交付流程引用本文件复盘缺陷时，直接使用下方“纠正与防复发”小节，不进入管理子命令。

## 使用方式

```text
eval [--preview]
status [--domain <name>] [--high] [--review] [--scope project|global|legacy]
projects [--json] [--register-current]
promote [--project-id <id>] [--min-confidence <value>] [--dry-run|--apply]
prune [--reviewed-only] [--dry-run]
evolve [--domain <name>] [--apply]
```

## 子命令路由

| 子命令 | 作用 | 默认写入 |
| --- | --- | --- |
| `eval` | 从当前会话提取并评估可复用模式 | 否；保存前确认 |
| `status` | 查看置信度、证据和待审查状态 | 否 |
| `projects` | 查看 Continuous Learning 项目注册表 | 否 |
| `promote` | 预览 project instinct 到 global instinct 的推广 | 否 |
| `prune` | 清理人工明确标记删除、拒绝或归档的 instinct | 否 |
| `evolve` | 按倒金字塔评估模式优先下沉硬门禁，其次演化为 hook、rule 或 skill | 否 |

## `eval`

从当前会话提取错误解决模式、调试技巧、变通方案和项目特定模式。默认完成质量门后展示
建议；`--preview` 只评估，不保存。

1. 提取一个具体、可复用的模式。
2. 递归检查 `skills/learn/` 是否已有重复或可吸收目标。
3. 选择 `skills/learn/<category>/<pattern-name>.md`；禁止保存到 `skills/learn/` 根目录。
4. 把 observations、project instincts、global instincts 和 legacy homunculus 只作为候选证据；
   保存后的权威学习产物必须位于 `skills/learn/<category>/`。
5. 给出 `Save / Improve / Absorb / Drop` 判决。
6. `Save` 或 `Absorb` 必须展示路径与内容或 diff，并在用户确认后写入。

不保存琐碎修复、一次性故障、重复内容或无法形成触发条件的抽象建议。

### 纠正与防复发

复盘时先用当前项目和版本核实原要求、实际结果及副作用。把审查意见、测试失败和用户反馈按同一事件去重。区分已复现的机制、推测、个人偏好和环境偶发问题。不能复现时保留证据缺口，不把相似症状归为同一根因。

- 对可复用的纠正，找出允许错误发生的最早接口及其调用方。按下文 `evolve` 顺序选一处负责，检查现有约束为何漏检。写明失败时应提示的位置、原因和正确替代方法。存在可照搬的旧写法时，可建议按 `codebase-design` 审计存量。
- 给出最小反例和一个可能误报的正常对照。只在授权范围内执行，用同一输入、环境和断言对照旧版与候选，逐项列出预期、实测、退出码及脱敏证据。防护应在旧版漏掉反例、候选拦住反例，正常路径两版都通过。修复行为本身时则要求旧版复现、候选恢复、对照不变。
- 区分“修好了”和“防护能识别复发”。已有修复时，在隔离副本回放已知坏版本验证检查的检出能力。仍漏检或误伤正常路径就标无效并说明回退办法。未跑、缺少对照或证据不全标未验证，多个变量同时变化时不归功于单项改动。

交付一条可复核建议，包含触发条件、根因证据、约束归属、反例与正常对照、效果和撤销方式。一次通过不证明长期复发率下降。未确认前不改项目、不写学习库、不推广。

### Harness 改动的效果归因

评估 Harness 改动时，复用报告的 `attribution`，核对成对样本。证据不足、改动无法拆分或结果冲突时标为 `confounded`。只有确认有效的经验才可推广。记录前按需查阅源码仓库 `evals/first-pass.md` 的「归因记录」一节，核对必填字段和示例。

## `status`

显示 project/global/legacy instincts 的数量、置信度、证据数量、最后观察时间和待审查状态。

- 置信度不会因时间流逝自动衰减。
- 长期无观察只标记待审查，不自动删除。
- `--review` 调用 `scripts/learning/review-confidence.js`；报告只标记待审查，不修改置信度。
- 此子命令不删除文件。

## `projects`

调用 `scripts/learning/projects.js`。

- 默认只读显示项目 ID、名称、路径和最近观察时间。
- `--json` 输出机器可读格式。
- `--register-current` 注册当前项目，但不创建 instinct。

## `promote`

调用 `scripts/learning/promote.js`。

- 默认等同 `--dry-run`，只展示达到阈值的 project instinct；默认阈值为 `0.7`。
- 带 `verdict` 的记录还须为 `helped`，上述必填字段齐全且 `evidence` 中至少有两个不同的逗号分隔引用。未知或不完整的归因按 `confounded` 处理。无 `verdict` 的旧记录沿用原条件。
- 已存在的 global instinct 不覆盖。
- `--apply` 写入前必须展示候选结果并获得用户确认。

## `prune`

扫描 project/global/legacy instincts，只选择满足以下任一人工标记的文件：

- `delete: true`
- `status: rejected`
- `status: archived`
- `review_decision: delete`

`keep: true`、`status: active`、`review_decision: keep` 或仅长期无观察的内容必须保留。
默认先展示待删除列表和保留原因；`--dry-run` 只预览，真正删除前必须取得用户确认。
置信度和时间不能单独作为删除依据，也不得执行自动衰减。

## `evolve`

优先读取 `skills/learn/<category>/` 中已确认的模式，instinct 和 observations 只作为候选证据来源。

1. 聚类相似触发条件、动作和证据。
2. 按“信任倒金字塔”从高确定性到低确定性评估固化层级：
   1. 目标项目架构、接口或类型约束（从根源阻断错误状态）；
   2. 目标项目自定义 Lint、静态分析、CI 门禁或回归测试；
   3. 确定性 Hook；
   4. 仅当上述手段无法机械表达且依赖持续人工判断时，才沉淀为极简的 `skill` 或 `rule`。
3. 输出候选类型、理由、证据、风险、回滚方式和预计 token 影响。
4. 默认只生成建议；`--apply` 必须先展示将修改的文件并获得用户确认。

跨项目复用价值明确时，先执行 `promote --dry-run`；legacy 内容演化前先通过 `eval` 或人工确认沉淀到 `skills/learn/<category>/`。
