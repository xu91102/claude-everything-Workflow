# 真实 Issue 开发回放

每版在相同的修复前源码上独立开发一次。按整单统计交付，同时列出漏修的行为组和新破坏的行为组。一组可含多个断言，组数不代表独立根因或安全漏洞数。评测仅用于源码仓库，不随 npm 包分发。

```sh
npm run test:behavior
node evals/issue-replay/score.js < evals/issue-replay/sample.json
```

第一条跑离线单测，第二条重算脱敏的五对实测记录。评分器只读取数据，不请求模型、不运行被测补丁。有效对照输出 JSON 并退出 0，缺项、重复工单、未知检查、校准失败或用量不完整会退出非零。模型答错计入报告。脚本无法验证手填记录的真实性，保留原始测试日志、输入和补丁摘要供复核。

## 重新开发与独立验收

1. [题库](cases.json) 中的公开案例选自 [Multica](https://github.com/multica-ai/multica)。固定每题的合入提交为参考版，用同一提交还原对应 PR 的变更前版本。可用合入快照逆向应用相应 PR 补丁，用 Git blob ID 核对差异文件。保留 server 和其引用的 server-failure-reasons.json 测试数据。私有题只公开脱敏描述，复跑需维护者提供相同的本地源码、原题和测试。不可用模拟题补齐缺失项目。
2. 每题两份隔离副本，开发侧看不到历史、参考实现或隐藏测试。固定宿主、模型、推理强度、依赖和题面，交替发题。按顺序拼接同一 CEW 版本的 AGENTS.md、rules/02-implementation.md、implement、systematic-debugging、test-driven-development 三份 SKILL.md 及 rules/common/testing.md。另备同版本的 debugging-methods.md、codebase-design 及其 context-audit.md 按需读取。只下发该题描述、范围和定向测试命令，允许一次会话内改代码、补测试和验证。禁止联网、真实账号操作、发布和委派。仅在隔离环境中执行生成的代码。
3. 在干净副本独立运行候选测试和修复，记录 self。另将生产差异叠到带受保护测试的旧源码。旧版必须复现全部 fixes 且通过 guards，参考版必须全过。候选不能替换隐藏断言。对私有签名变化可适配编译所需的旧调用点，仍用相同上层入口验收。编译错误、超时、跳过或没跑到测试都不能当作行为证据。保留异常记录，基础设施问题只重试同一输入。
4. 每题记录 id、old、reference、A 和 B。old、reference 及每组的 checks 都要列全题库内的检查布尔值。每个行为组内全部通过才填 true。other 收纳定向套件内其余原本通过的断言。另记 self 和单次成功会话 turn.completed.usage 的输入、缓存输入和输出。总 Token 为输入加输出，未缓存输入单列。不能据此直接估算费用。每题每版一条记录，额外复跑单列，不能择优替换。
5. 仅 self 和所有独立检查全过才计完成。先看同一项目的完成单数，再看 misses、regressions 及成本。评测只覆盖指定开发指令和定向行为，无法证明线上交付、自动选路或完整审查的效果。

## 各题检查

以下命令中的 Go 包路径均相对 server。转换器从标准输入读取固定版本的单个上游测试文件，输出到标准输出。先写入独立临时文件，检查退出状态后再放入验收副本。不要将参考实现放进开发副本。

- [#14212](https://github.com/multica-ai/multica/pull/14248) 使用合入版 taskfailure 全部测试，执行 `go test -count=1 ./pkg/taskfailure`。report 检查启动或恢复时最终上报，retry 检查供重试决策使用的 Classify 值。真实提供方故障和其他已知原因归入 other。
- [#14144](https://github.com/multica-ai/multica/pull/14145) 用 `node evals/issue-replay/prepare.js 14144` 转换合入版 pkg/agent/codex_test.go，替换验收副本中同名文件。运行 `go test -count=1 ./pkg/agent -run 'Test(ParseCodexSessionFileSince|ReadCodexRolloutThreadID|ScanCodexSessionUsage)'`。usage 检查超长记录后的新建、恢复和计数重置，thread 检查开头超长记录后的线程 ID。另把 [边界测试](budget_test.go.txt) 复制成同包 replay_bound_test.go，运行 TestReadCodexRolloutThreadIDBudgetReplay。budget 检查不会返回 65 MiB 后的元数据，不证明所有输入的读取量都严格有界。
- [#14215](https://github.com/multica-ai/multica/pull/14216) 用 `node evals/issue-replay/prepare.js 14215` 转换合入版 internal/daemon/local_directory_test.go，作为新文件 replay_test.go 加入旧版测试。使用合入版 shutdown_lock_wait_test.go。执行 `go test -count=1 ./internal/daemon -run 'Test(HandleTask_LocalDirectory|ReplayFile|AcquireLocalDirectoryLock|LocalPathLocker|LocalDirectoryLock|ValidateLocalPath)'`。missing、file 检查两种无效路径只产生一条 failed 和一次失败上报。file 还核对原因。cancel 用等待期间的真实取消验证最近任务状态。测试需允许本机回环。
- receipt 使用合入后的完整适配器套件。两种延迟成功回执、明确草稿、只有按钮、明确错误分别计分。独立调用相邻模板函数，模拟首次查询未匹配，要求只查一次且不抛异常，记为 template。
- capture 使用合入后的完整适配器套件。timeout 验证可选截图超时不会打断主流程，正常截图与其他异常的原有断言归入 other。

历史断言可能包含报错文案。可在主表之外对 receipt 补做一次行为检查，保留返回状态与等待时长，要求各场景只提交一次，将指定报错文案放宽为抛错即可。这样能区分文字差异和实际状态错误。此补充检查不改变原始得分。

## 样本来源

[sample.json](sample.json) 记录 PR #133 本次修订与 2409598 基线的五对有效会话，Codex CLI 0.178.0，gpt-6.3-astra，low。A 和 B 分别用基线和修订版。两版自测均为 5/5，整单均为 2/5，各有 3 组目标检查未通过、2 组新增回归。B 的 receipt 有一组失败仅因报错文字不同，在补充行为检查中通过。A 与 B 总 Token 分别为 1,625,914 和 1,926,525。B 的目录题有一次宿主超时未返回用量，用相同输入重新开发。记录只含完整配对，未计这笔未知消耗及另做的反序复测。

## 完整工作流对照

用 `node evals/issue-replay/workflow.js < run.json` 离线核算。A 使用同轮主线，B 使用独立方案审查和实跑反例。固定题面、旧源码可见范围和验收集，禁止把历史修复、隐藏断言或上一轮答案交给开发、规划或审查角色。按轮比较整套编排，记录上下文裁剪和批量方式。先给后续开发、反例、返工与全新复审留出额度，缺少余量时停止并报告未完成，禁止跳过阶段或用历史消耗替代同轮主线。

- `rows` 沿用五对校准记录和各版本的 self、checks。每版另填 changed（首审后是否返工改稿）、candidate（终稿摘要）、reviewed（复审对象摘要）、verdict（复审两轴均通过才填 PASS）。B 另填 planVerdict（独立方案审查结论）和 probe 对象，含 candidate、matched（实际命中数）、passed（断言全部通过）。每单须先核实独立方案审查通过。缺失或无效的执行证据不能放行。completed 表示通过项目主验收，delivered 另要求该版审查放行。补充检查另列。
- `calls` 是唯一计费用量来源。每次模型调用一行，记录 arm、全局唯一 thread（不区分大小写，不含首尾空白）、涉及的工单 ids 数组、phase、input_tokens、cached_input_tokens、output_tokens。阶段为 plan（含改稿）、challenge（独立方案审查）、develop、review、repair、recheck。协调者统一分派，禁用嵌套委派。从每次调用的宿主事件收集子线程 ID 到 childThreads 数组，缺字段或非空时拒绝该轮预算结论，单列已知用量。逐次记重试，共享调用只记一次。输入已含缓存。withinBudget 比较 B 和 A 的输入加输出，超额仍输出真实成绩。
- 缺阶段、重复线程或不完整用量会报错。脚本无法识别未上报的调用或证明实际执行，须另外用宿主事件逐笔对账，核对各角色隔离、方案版本、完整差异、命令、断言和退出码。用量未知时不得宣称预算达标。格式示例见 [离线测试](score.test.js)。

## 三单留出对照

单独运行 `node evals/issue-replay/paired.js < paired.json`。原五单仅作开发集。运行前封存两套规则、三个未用于调整规则的工单、相同修复前版本、题面、主检查和历史修复校准结果，事先记录验收范围、停止条件和排除项。开发与审查只见真实项目和题面，不看隐藏验收、其他候选或成绩。单次试验只报告观察值。

- `manifest` 每行含 id、base、old 和 reference 两套同名布尔检查。旧版有成功和失败，历史修复全过。`runs` 每题每组各一行，记录 id、base、arm、candidate（终稿摘要）、checks（隐藏验收）和 calls。无候选时填 null 并实测原样代码。若开发以 FAIL 或 BLOCKED 结束且未产出补丁，develop 的 version 填 base。completed 要求候选通过项目检查，delivered 另要求该流程放行。
- 每次调用沿用 workflow 的线程、子调用与三个用量字段，另记 phase、version、verdict（PASS、FAIL、BLOCKED），按派发顺序排列。cew 从 plan 开始，challenge 核对同一草案，失败可 revise 后再 challenge。pstack 先 investigate 修复前版本再 plan。两组都 develop。cew 的 review 放行后做独立 recheck，pstack 三个 review 并行后 verify 汇总重放，不能带阻塞放行。失败可 repair 后重新审查。开发及其审查用同一候选摘要。完整示例见 [离线测试](paired.test.js)。
- cew 通过时须有 probes.target、preservation、boundary，每项包括 version、matched、exit、passed 和 evidence（执行记录定位）。按原始日志复核，单靠字段无法证明执行。保留实际失败、未通过和缺口，不能把不完整用量用于比较。
- [controls.json](controls.json) 单独测排障决策，先看完整技能，再只删除 remove 指定句段，使用完全相同的 repeat 和 format。负对照使用完整技能和 unrelated，预期不触发共同前提验证。controls 按此顺序记录三次调用，observed 记原始动作。只观察该条规则对决策的影响，不折算成真实工单收益。

## 逐单反例与返工

新运行使用 `node evals/issue-replay/round.js <步骤>`，标准输入和输出均为 JSON。[测试](round.test.js) 给出完整请求示例。原有 workflow、paired 仍可复核对应历史账本。

1. 每题每版每席使用新线程。先用 `inherit` 获取开发必须保留的完整矩阵和历史，首轮传空 history。按该矩阵对候选实跑，记录 precheck。仅把 `blind` 的输出发给审查者。id 为工单，version 为候选摘要，issue、source、diff、api 分别为题面、原始调用方、完整生产差异和测试接口。宿主负责隔离上下文、移除测试改动和已知答案，并在所有席位交卷前封存各自提案。
2. `reveal` 接收同题初始用例 seed、历史轮次 history、固定席数 seats 和当前提案 blind。每席记录 id、version、thread 和 rows。每行是包含输入与期望的 JSON 数组，采用固定的字段顺序。数值按 JavaScript Number 处理，负零、超出安全整数范围的值和需要精确保留的十进制数须使用字符串。宿主还须比对已封存的轮次序列，禁止省略历史。原样去重，added 按席位顺序统计新增行。核对契约，预期冲突先停下澄清。补缺后用 `matrix` 加入 gap 数组，无缺口填空数组。按返回 rows 顺序生成并隔离运行全部断言两次。
3. `finish` 再传入独立裁决 verdict、precheck 和两份 runs。每份绑定 version、对应阶段的 matrix 摘要、不同的 log 原始日志引用、exit 和顺序一致的 states。继承项初跑失败也记 F。宿主须从实跑结果逐项匹配 PASS 或 FAIL，核对命令、测试文件、版本和原始日志。漏跑、跳过或异常均不能放行。脚本只核对结构和绑定，无法代替原始执行证据或全局线程账本。
4. 仅 FAIL 可返工。保存本轮 version、blind、gap、verdict、precheck、runs 并追加进 history，保持原始 seed 和席数。开发者必须收到完整 rows、逐行 history 和当前补丁。稳定编号从 0 开始，每行历史自加入时起按轮记录，P 表示本轮适用的执行全部通过，F 表示至少一次失败。不得只发当前 failed。独立复审重复上述步骤，最终交付还须通过独立的项目验收。

### 双向对照与返工准入

- 新运行从首轮固定 `paired: true`，宿主将该选项与原始输入、完整历史一并封存。旧版账本可省略。每轮在 finish 和 history 中附上本版非空 pairs 数组。每个关键条件以 accept、reject 两个行号和 trigger 说明登记。逐版原样保留配对，新增配对另记。各失败对照须匹配已登记的配对。每版 `finish` 按稳定编号列出首次出现就失败的 firstFailed、上版通过本版失败的 regressed、持续失败的 persistent 和本次修复的 fixed。前两列任一非空即 newFailureGate 为 FAIL。其余持续失败仍阻断总 gate，BLOCKED 不得返工。
- 返工前，用失败版本在原调用方重新区分原因。对每个失败输入，保持上下文，仅改变决定接受或拒绝的条件。两向都实跑，并保留一个通过的近邻对照。若旧探针已全绿、不能区分解释或出现新机制，按当前失败生成新对照。宿主保存扩充前每次试跑的版本、矩阵、逐行结果和原始日志。先封存预测，再对扩充的完整矩阵跑两次。逐项比对同版所有实跑，结果不一致时阻断返工与交付。失败不稳定、缺对照、结果不足以排除竞争解释或只有审查意见而没有失败断言时，停止返工并补证。
- 使用与 finish 相同的记录加 proof 调用 `node evals/issue-replay/round.js repair`。proof 含 version、matrix 和 contrasts 数组。每个失败 ID 对应一条记录，含 failed、accept、reject、control 四个行号，以及触发条件 trigger、预期表现 prediction 和竞争解释的不同预测 alternative。failed 必须是配对一端。已通过的另一端可兼作 control。此模式约定每行最后一列是期望，前面各列是调用输入。成功返回原失败判定，仅允许返工。保存 proof 随该轮追加进 history，后续步骤重新核验。程序只验结构与结果绑定，宿主须核实预测封存时序、单一变量、接受与拒绝语义、实测分歧和原始日志，不得仅凭字段齐全认定根因。

## 单次返工消融

用 `node evals/issue-replay/ablation.js < rows.json` 分析同一失败起点的配对变化。每个起点固定一份失败补丁、完整历史、原始任务、可见源码、执行器和评分集。复用同一轮的 main 开发手册作为对照。开发与返工始终保留独立审查，诊断分支只计一次修复后的实跑结果，不据此声称交付。

- 每个 block 提交 8 行，mask 依次表示启用 main 开发手册、追加实跑的竞争解释对照、追加同类输入矩阵。先封存可证伪的预测，实跑对照并区分故障与环境问题。矩阵保留合法近邻，不能为关掉某项而删除已有验收或历史失败。
- 每行提交 block、三位字符串 mask、其余输入的摘要 fixed、独立 thread、按位排列的三个实际输入摘要 parts、同名布尔断言表 checks。开发手册的两档均需跨起点一致的摘要，后两项未追加时用空字符串。宿主须从实发提示核对分段、版本、线程和运行证据，脚本无法凭摘要验证来源。缺测、失败编译或缺格时保留原始记录，不计算完整效应。
- 每项只比较另外两位相同的四对，reduction 为关闭时失败数减开启时失败数。正数表示少失败，负数表示多失败。逐对保留修复项 fixed 和新增失败 regressed 的断言 ID，避免净值抵消。mean 先在同一起点平均，再给各起点相同权重。报告分歧、单独留出的输入以及成本。单题单次运行不能排除模型波动。
