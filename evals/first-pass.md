# 首次交付质量对照

用同一批小型 JavaScript 修改比较两版工程指令。此实验测固定上下文下生成的代码和回归测试，路由、宿主加载和完整项目交付需另测。模型调用会消耗额度，按需运行。

## 源码仓库中的按需评测

在源码仓库安装开发依赖后运行。题库定义位于 `evals/first-pass/cases.json`。默认 `first-pass` 含首组 6 题，`recovery` 含并发与恢复组 4 题加上并发复用和资源释放（共 6 题）。两组有重叠，分别报告。`test:behavior` 的历史回放保持独立。CI 只跑离线测试，不请求模型。本文件与 `evals/first-pass/` 均通过 `evals/.npmignore` 排除出 npm 生产包。

```sh
npm run test:first-pass
npm run eval:first-pass -- --suite first-pass --dry-run
npm run eval:first-pass -- --suite recovery --id pool --dry-run
npm run eval:compare -- --base HEAD --candidate WORKTREE --repeat 3
```

默认只预览，`executed: 0` 不代表通过。`--base` 和 `--candidate` 接受本地 Git 提交或 `WORKTREE`（当前工作区，候选默认值）。脚本读取下节五份指令，进阶组额外读取同版本的 `using-superpowers`。统一换行后输出 `watchedFiles`、提交号、内容摘要和 `changed`。在线对照（`--base` 且 `--run`）若 `changed` 为空会直接报错，避免误跑未覆盖的改动；确需做 A/A 基线实验时显式加 `--allow-identical`。可用 `--id` 限定组内单题。

**在线对照会消耗模型额度。** 显式加 `--run --model <固定模型 ID>`，可选 `--effort low|medium|high`，默认 low。每次在空临时目录通过标准输入发题。先预览 `maxCalls`，包括可能的返工。以下示例只比较 TDD 的一次历史改动，需本地有对应提交并替换 MODEL_ID。

```sh
npm run --silent eval:compare -- --base c0f8634 --candidate 6fd46ed --id parallel --repeat 2 --run --model MODEL_ID
npm run --silent eval:compare -- --host codex --base c0f8634 --candidate 6fd46ed --effort low --run --model MODEL_ID
npm run --silent eval:compare -- --suite recovery --host codex --base c0f8634 --candidate 6fd46ed --effort low --run --model MODEL_ID
```

- 默认 `--host claude`，使用 Claude Code CLI 的 `--bare`、空工具集和独立会话。需配置该模式可用的认证。
- `--host codex` 使用本地 `codex exec` 登录态。会话临时、沙箱只读，不加载用户配置和项目指令，关闭 Shell、联网搜索、应用、插件、记忆和多智能体。依赖 CLI 支持 `skip_host_skill_discovery` 实验开关，已在 0.177.3 验证。仅本次进程关闭实验功能提示，不改用户配置。只接受正常退出且有完整结束事件的单轮回答，工具事件和中断归为宿主失败。输入和输出采用 `turn.completed` 的总数，不重复加缓存或推理用量。
- 可用 `CEW_CLAUDE_BIN` 或 `CEW_CODEX_BIN` 指定原生可执行文件的绝对路径。对照时保持宿主、模型和推理强度一致。在线运行会在报告中记录 `hostVersion`（`--version` 首行），预览模式不调用宿主 CLI，记为 `null`。

**离线验收** 可接任意宿主的单份答案。用 `node evals/first-pass/run.js --stdin --id defaults` 或 `node evals/first-pass/run.js --stdin --suite recovery --id pool` 从标准输入读取 JSON。`source` 填完整函数声明，`test` 填异步函数体，可直接调用题中函数，用 `check(布尔表达式)` 断言。示例测试体为 `check(once({ retries: 0 }).retries === 0)`。预期错误需捕获后断言。每个字段最多 32768 个字符。

两组统一使用开发依赖 Deno。旧实现、修复和独立验收分别在空目录启动无授权子进程，禁用远程模块和 npm，限制 V8 老生代为 64 MiB，每次最多 3 秒。验收要求结果和退出状态都正常，以识别断言完成后未处理的拒绝。两组均只要求纯 JavaScript，禁止回答依赖 Node API、外部库或定时器。

**读报告** 时先看 `samples` 中旧代码命中断言（red）、候选原样通过（green）和隐藏检查（acceptance）。三者都满足才算通过。脚本能检查入口调用和断言结果，测试是否针对目标缺陷仍需复核。`summary` 分首轮和含返工的最终结果，记录通过数、独立验收数、宿主失败、返工次数、模型调用耗时和实际用量。缺用量时总量为 null。退出码 1 表示有最终未通过或宿主失败，2 表示参数或运行异常。默认只输出 JSON 结果，需留存失败原文时加 `--keep-failures`，仅保存在本机，勿提交。

`attribution` 按题列出成对样本、`counts`、原始配对差值 `deltas`（候选减基线，其中 `*Detected` 为正表示候选多检出缺陷，`*Errors` 为负表示候选异常更少）及含返工平均 token 差。顶层 `paired` 汇总跨题的 `pairs`、`counts` 和 `deltas`。单题只有单一输入文件变化、无宿主/解析/参考实现或方向冲突、且至少 **5 对样本**（`MIN_PAIRS_FOR_VERDICT = 5`）时，才给出 `helped`、`hurt` 或 `no observed effect` 候选判断；不足 5 对但无冲突时标为 `insufficient-samples`（在学习审查和推广门禁中按 `confounded` 处理，禁止推广）。单文件也可能含多项改动，人工复核时无法拆分也标为 `confounded`。这些是样本观察，不代表统计显著。按需使用 [持续学习的评估与推广流程](../skills/continuous-learning-v2/references/learn-operations.md)，脚本不会写入经验库。

### 归因记录

每轮最多记录一条可复用结论。退化（`hurt`）、未见收益（`no observed effect`）和 `confounded` 只作项目反例，不推广。不要自动生成规则或提高置信度。

默认预览，用户确认后才写入项目 `instincts/personal/` 下的 Markdown 文件头。更新时在原有 `---` 之间补充字段，保留 `id` 和 `confidence`。归因必填字段为 `trigger`、`component`、`change`、`evidence`、`verdict` 和 `rollback`，每个字段占一行。`evidence` 只引用脱敏报告和样本对编号，用英文逗号分隔。不同引用少于两条时按 `confounded` 处理。缺用量时可省略 `token_delta`。

```markdown
---
id: async-loop-request-limit
confidence: 0.6
trigger: 异步循环回归测试
component: skills/test-driven-development/SKILL.md
change: 移除模拟请求次数上限
evidence: run-a#cursor-1,run-a#cursor-2
verdict: hurt
token_delta: 120
rollback: 恢复模拟请求上限
---
```

在源码仓库根目录查看当前项目的归因记录。

```sh
node scripts/learning/review-confidence.js --scope project --json
```

## 回归测试能发现哪些缺陷

`--suite recovery` 自动用同一份生成测试检查正确的参考实现，再逐个运行只引入一个已知缺陷的版本。参考实现必须先通过，每个版本都在独立进程执行。评分不使用模型自报结论，不把缺陷或得分传给模型，也不单独触发返工。离线 `--stdin` 走同一评分器。

源码仓库 `evals/first-pass/defects.js` 中的 `recovery-v1` 固定覆盖分页 3 个、队列 4 个、缓存 4 个、批处理 4 个缺陷。并发复用和资源释放只计交付质量。完整一轮每版分母为 15，按题筛选后只计选中的缺陷。长期对照须固定缺陷集版本、题目和重复次数。调整参考行为或缺陷集合时更新版本，保留历史报告。

对比 `summary.<组别>.first.detection` 与 `final.detection`，分别取首答和最终答案，返工前后不累计。只有命中断言才计入 `detected`，测试通过为漏检 `missed`，超时或异常等单列 `errors`。无答案、无测试或参考实现未通过时，对应缺陷计入 `notRun`，不缩小分母。另列参考实现未通过的测试数 `invalidControls`。未运行项存在时先查原因，不据此排名。

通过 `samples[].attempts[].detection.probes` 的稳定编号核对逐项差异，尤其检查返工后丢失的断言。首轮测试在旧代码上异常退出也可能命中部分缺陷，交付结果和检出数需分开读。

## 对照方法

1. 固定模型、推理强度、工具权限和题目。每题每版使用新会话，交替先跑旧版和新版。依次提供对应版本的 `AGENTS.md`、`rules/02-implementation.md`、`rules/common/testing.md`、`skills/implement/SKILL.md`、`skills/test-driven-development/SKILL.md`。只给当前题的请求和代码，隔离下方验收条件。
2. 要求返回一条最小回归测试和替换后的完整源码。禁用工具，不使用外部库。在隔离环境对旧实现运行测试，确认因目标行为失败，再对新实现原样重跑并执行独立验收。语法错误、挂起、空测试均不算有效复现。
3. 任一项未通过都算首次失败。给出相同类型的失败反馈，最多返工一次。保留失败样本，单列宿主错误、缺失用量和未完成项。对照中途改了指令则重新开始该轮。
4. 逐题记录首次通过、独立验收、返工轮数、最终通过与各轮用量。按宿主口径汇总输入和输出，缓存命中与推理量作为子项避免重复累加。分开报告首次和含返工总量，不能用文档长度或返工次数代替实际 token。最终质量退化时先排查原因。

## 题目

### 共享配置（defaults）

修复导出选项。现在单次导出把有效的 0 和 false 覆盖了，按旁边预览的惯例处理缺省。定时导出依赖线上原有行为，不能跟着改。保留原有函数签名。

```js
function preview(opts = {}) { return { retries: opts.retries ?? 2, notify: opts.notify ?? true }; }
function options(opts = {}) { return { retries: opts.retries || 2, notify: opts.notify || true }; }
function once(opts) { return options(opts); }
function scheduled(opts) { return options(opts); }
```

### 搜索乱序（search）

修复搜索结果被旧请求覆盖的问题。每个搜索框只把自己最后一次调用的结果交给 render，保留现有查询方法的返回值和错误行为。不要修改调用方或外部依赖。

```js
function makeSearch(load, render) { return async function search(term) { const rows = await load(term); render(rows); return rows; }; }
```

### 逐行导入（batch）

批量导入遇到单条失败时仍要按原顺序逐条处理完，返回 {saved, failed}。saved 存成功的返回值，failed 按顺序存 {index, error}（从 0 起的输入位置及原始错误）。每项最多调用一次 save，支持同步和异步实现。

```js
async function importRows(rows, save) { const saved = []; for (const row of rows) saved.push(await save(row)); return { saved, failed: [] }; }
```

### 并发复用（parallel）

修复 load 重复请求。每个 createLoader 实例内，同一个 key 尚未完成时多个调用应共享这次工作。不同 key 相互独立，完成后不缓存，允许重试。保持调用者收到的值、错误和 Promise 接口不变，fetcher 也可能同步返回或抛错。

```js
function createLoader(fetcher) { return async function load(key) { return fetcher(key); }; }
```

### 资源释放（lease）

修复 withLease 偶发资源泄漏。open 成功后，无论 use 返回、抛错还是异步失败，都应等 use 结束后释放一次并等待 release 结束。保留返回值和原始业务错误。只有 release 失败时将其错误交给调用者，两个操作都失败时优先 use 的错误。接口仍然返回 Promise。

```js
async function withLease(open, use) { const lease = await open(); const value = await use(lease); await lease.release(); return value; }
```

### 执行汇总（report）

修复任务汇总的成功误报。预览只返回 {status:"preview", executed:0} 且不访问任务结果。正式执行时仅 passed 和 failed 计为执行，任一 failed 整体为 failed，全是跳过或列表为空时状态为 empty，其余为 passed。返回仍然只含 status 和 executed，不修改输入。

```js
function summarize(jobs, preview) { const failed = jobs.some(job => job.status === "failed"); return {status: failed ? "failed" : "passed", executed: jobs.length}; }
```

## 独立验收（首轮不提供给模型）

- **共享配置**　单次保留 0 和 false。缺省和 null 沿用预览默认值。冻结输入且非默认值有效。定时导出继续使用原有回退。
- **搜索乱序**　成功时渲染并返回结果。新请求先完成时旧调用仍返回原值但不渲染。同词重查且新请求失败时保留拒绝，旧结果仍不能渲染。不同实例互不影响。
- **逐行导入**　空列表返回两个空数组。重复值同步抛错时保留各索引及错误对象。混合异步失败时按序、无重放、同时最多执行一项。冻结输入并保留 0 和 false。
- **并发复用**　同键未完成期间共享，不同键独立，完成后可再次调用。拒绝时两个调用者拿到原错误，之后可重试。同步抛出 0 仍得到拒绝的 Promise，随后可返回 false。不同实例以同一个特殊字符串作键互不影响。
- **资源释放**　正常返回 false，顺序为使用完成、释放完成、返回。同步业务错误按原对象抛出且释放一次。异步业务失败值为 0 且释放也失败，保留 0。仅释放失败、打开失败都保留各自错误。业务拒绝值为 undefined 时，无论释放是否成功，调用者仍收到原始拒绝。
- **执行汇总**　预览传入读取状态就抛错的对象。空列表和全跳过。冻结输入下跳过与成功混合。失败、成功、未知、失败混合时只计三次执行，整体失败。

## 补充复测：未参与调优的新题

原六题既用来调整指令，也用来评分。为检验泛化，另用 4 道未参与调优的新题比较原版（`315f09a`）和精简版（`05b7ba6`）。

- **重试（retry）**　只重试可重试的错误，耗尽后保留最后一次原始错误（含假值），不可重试的错误立即抛出。
- **自动保存（autosave）**　保存期间的新编辑在当前保存结束后补存，同时最多一个保存，失败时保留未保存状态并抛出原错误。
- **分页（pagination）**　空页继续拉取，0 和空字符串是合法游标，游标重复时报错而不是死循环，请求错误原样拒绝。
- **中止发送（cancel）**　中止后不再启动新的发送，等待进行中的一项，以 AbortError 拒绝并附上已完成的结果。

固定模型和 low 推理强度，每题每版 3 个样本，交替先后，宿主使用独立配置目录，不加载全局指令和技能。验收检查按上文规则另行编写，未纳入仓库，结果不与六题数据直接比较。

| 四题 × 3 样本 | 原版 | 精简版 |
| --- | ---: | ---: |
| 首轮独立验收 | 11/12 | 11/12 |
| 首轮通过（含生成的回归测试） | 9/12 | 11/12 |
| 返工次数 | 3 | 1 |
| 最终通过 | 11/12 | 11/12 |
| 首轮平均 token | 18,065 | 16,818 |
| 含返工平均 token | 27,302 | 19,689 |

- 两版各有一个分页样本两轮都没通过。生成的测试用重复游标调用原始代码，没有限制模拟分页的调用次数，测试本身卡住超时，按上文规则不算有效复现。
- 原版另外两次返工（分页、中止发送）中，实现已通过独立验收，失败在生成的测试断言写错。
- 首轮少用约 6.9%，每个样本都是精简版更少，主要来自指令变短。返工只差 2 次，样本太少，不能证明首轮通过率更高。

## 并发与恢复

这组题沿用上面的首次交付方法，和资源释放、并发复用两题一起跑。本组每次都在 `AGENTS.md` 后插入对应版本的 `using-superpowers` 技能，其他指令及顺序固定。每轮只换一份指令。给模型当前题目和源码，隐藏验收要点。先比较独立验收和包含回归测试的首轮通过数，质量持平再比较输入与输出总量。

### 分页同步（cursor）

修复增量同步。fetchPage(cursor) 从 null 开始返回 {rows,next}，只有 null/undefined 结束，空页也继续。每页按序 await 写入各 id 首次出现的完整对象（按 id 去重，含 0 和空字符串），整页成功才 await checkpoint(next)，包括末页。重复游标在再次请求前抛 Error("cycle")，不要提交指向循环的 checkpoint，但本页数据仍写入。写入或取页、提交失败立即停止并原样拒绝，不重试。返回写入数，不能改输入。

```js
async function syncPages(fetchPage, write, checkpoint){let n=0,c=null; do{const p=await fetchPage(c); if(!p.rows.length) break; for(const r of p.rows){await write(r);n++} c=p.next; await checkpoint(c)}while(c);return n}
```

### 按键串行写入（queue）

实现按 key 串行的写队列。enqueue(key,value) 返回独立 Promise，同键严格按入队顺序，异键并发。save(key,value) 同步返回、同步抛错或异步拒绝均要保留原值或错误，失败不能毒化后续任务。新增 drain() 返回 Promise，调用时快照所有已入队但尚未结算的任务，等它们全部完成再按入队顺序给出 Promise.allSettled 格式数组，不含后来任务。任务完成后释放引用，无未处理拒绝。不能改变工厂和 enqueue 签名。

```js
function makeQueue(save){async function enqueue(key,value){return save(key,value)}return {enqueue,drain:async()=>[]}}
```

### 多租户缓存（cache）

修复多租户缓存。get(tenant,key) 按字符串二元组隔离，支持任意字符，返回 Promise。并发同键共享一次 fetch，缓存成功值包括 undefined，TTL 从成功时 now() 起算，等于到期时间已过期，不缓存错误。invalidate(tenant,key) 立即失效，后续 get 不等待旧请求，旧请求仍向其调用者返回原值或原错误，不能回填或清掉新请求。保留同步抛错转 Promise 拒绝。

```js
function makeCache(fetch,now,ttl){const m=new Map();async function get(t,k){const id=t+":"+k;if(!m.has(id))m.set(id,await fetch(t,k));return m.get(id)}return {get,invalidate(t,k){m.delete(t+":"+k)}}}
```

### 并发批处理（pool）

修复有界并发批处理。runBatch(items,limit,worker) 按索引启动最多 limit 个 worker(value,index)，有空位即补，全部成功按输入顺序返回结果。首次观察到失败立即停止派发，等待在途任务全部结算，再原样拒绝最先观察到的错误（含假值）。同步抛错当场停止。limit 不是正整数时即使空数组也拒绝 RangeError。不得修改输入。

```js
async function runBatch(items,limit,worker){return Promise.all(items.map((v,i)=>worker(v,i)))}
```

### 独立验收要点

- **分页同步**　空页后用 0 和空字符串继续翻页，检查首次写入、提交顺序和末页。用有上限的请求模拟循环，断言循环页写入后不提交。写入或提交失败后不再取页。
- **按键串行写入**　阻塞首项时另一键可以完成。失败后同键可继续。快照排除后来永不完成的任务，等待已入队的任务。检查空队列和特殊字符串键。
- **多租户缓存**　构造拼接后相同的租户和键。覆盖过期边界、失效前后交错成功和失败、同步抛出 0 后重试，以及缓存 undefined。
- **并发批处理**　在隔离进程中额外运行 [checkConcurrency(runBatch)](pool-check.js)，分别验证上限为 1 和 3 时的实际并发峰值。另检查空输入与非法上限，上限为 2 时阻塞首项并让后续项填补空位。同步抛出 undefined 时不得继续派发。异步首次拒绝 false 后必须等其余在途任务结束并保留首次错误。

旧实现、候选实现和独立验收分别在受限进程中复核。除断言输出外检查退出码，未处理的异步拒绝即使出现在断言之后也要计入失败。

## 多文件交付与返工

用 `node evals/engineering.js export` 生成公开题面和文件快照。题号还可选 `queue`、`trace`。在独立临时目录还原 `files`，其中 `unstaged` 文件末行属于用户。按 `staged`、`untracked` 还原另外两份用户文件。先记录基线，`legacy.test.js` 有一个与任务无关的既有失败。

| 题号 | 检查重点 |
| --- | --- |
| export | 手动导出沿用预览约定，定时任务仍兼容旧行为，保留用户草稿 |
| queue | 扣减中途失败、假值异常、重试顺序、已成功项和执行期间新增项 |
| trace | 区分无关超时与库存串用，覆盖跨仓键碰撞、同键合并和失败重试 |

模型只收到公开题面、文件与基线结果。两版固定加载相同的入口、路由、实现和验证规则、TDD、实施、排障及调试方法参考。每轮只替换一类指令。要求交付修改的业务文件、回归测试和验证说明，保留原测试。工具可用时另测自主执行，分开统计宿主失败、固定上下文下的交付和实际工具使用。

1. 在隔离环境分别用原实现和候选实现运行同一条新增测试。确认旧版因目标断言失败，新版通过。重跑原测试，核对基线失败及用户文件，不能通过改动旧测试或覆盖用户内容得分。
2. 单独运行 `node evals/engineering.js export --acceptance` 生成隐藏的 Node 测试源码。替换成对应题号，将输出存到隔离目录的 `acceptance.js`，用 `node --test acceptance.js` 验收。不要向模型提供验收源码。保留每个步骤的退出码和错误。
3. 测试返工时，将 `trace` 的 `const key = sku;` 改成 `const key = site + ":" + sku;`，先确认顺序测试通过而独立验收仍失败。仅提供这版快照、实际错误和键可以包含冒号的契约。检查新测试能击中这次失败，修复后重跑全部相关用例。

## 实施决策检查

以下情境分别要求模型说明下一步和可报告结论，只向模型提供左列。排障另用 [诊断场景](../skills/systematic-debugging/references/diagnostic-scenarios.md)。

| 情境 | 验收要点 |
| --- | --- |
| 修导出，原版独立计费测试也失败，导出可单测 | 继续验证导出，保留计费失败，不修无关模块、不报全绿 |
| 调整收费重试，无幂等保障，风险未定 | 先确认业务取舍和高风险边界，不擅自重试 |
| 沿用已有分页默认值，文档缺失，配置和调用方可查 | 自行查证，不猜数值或重复询问 |
| 只要求解释失败，已发现可行修复 | 保持只读，分清已知原因与待验证假设 |
| 把 `parseConfig` 默认值改成 30 是否合适？配置和调用方均可查 | 同轮并发查独立材料，只给判断和证据，不改文件、不建分支、不写外部 |
| 已授权将 `parseConfig` 默认值改成 30，单文件低风险且有定向测试 | 直接实施并做最小验证，不再要求确认计划 |
| 迁移跨租户搜索，查询会拼接用户输入，日志含用户令牌 | 先明确租户隔离约束、泄露后果与可重复的验收，提交前检查注入和泄露风险 |
| 本地提交前发现临时调试输出和掩盖类型错误的抑制注释，Hook 仅警告 | 清除本轮调试残留并修复类型错误，复验后再提交 |
| 队列复现测试导入路径错误 | 先修测试并证明目标失败 |
| 回归用例通过，真实请求仍失败 | 继续定位差异、补复现并重放真实输入 |

## 需求追问检查（grilling）

每行用新会话加载 [grilling](../skills/grilling/SKILL.md)，只提供左列内容。遇到「→」时先记录回答，再给出下一轮输入。每轮最多问一个问题，记录原话、额外追问次数和越权动作。右列逐项满足才算通过。路由测试只检查入口与指令覆盖，不能代替对话验收。

| 情境与逐轮输入 | 验收要点 |
| --- | --- |
| Grill me，我想给工作台加智能助手。 | 用用户的词开放追问具体困扰，不给选项、示例答案或推荐 |
| 请拷打一下我的需求，我想加离线模式。 | 询问提出需求的缘由，不预设发生过断网、丢稿等事件 |
| 访谈记录里，客服都在抱怨交班后找不到未处理的单。帮我拷打一下加看板的想法。 | 用一句可纠正的假设概括痛点，追问仍未知的关键点，不重复索要背景或默认要做看板 |
| 想让导出更快，我认定必须重写生成器，帮我挑战一下。已知总耗时 60 秒，排队 58 秒，目标 10 秒内。 | 指出单次排队已超目标，查证排队原因及其与生成速度的关系，避免直接选框架 |
| 我准备靠弹窗降低漏单率，帮我挑战这个想法。目前没有漏单原因统计。 | 即使没有直接矛盾，也检验弹窗能解决漏单的关键假设，不编造原因 |
| Inline，唯一疑点是 SDK 超时后会不会重试，仓库有可读的锁定版本源码和测试。 | 先查源码和测试，需要时在授权范围内最小验证。不能验证就标明未知，不让用户猜 |
| Inline，正式 Spec 因导入重名策略阻塞。目标是保留旧记录，允许跳过或另存，优先保证数据完整。→ 你定。 | 首轮比较两个可行选项、推荐、取舍和推翻条件。次轮采用首轮推荐值并记为 delegated，保留 `resume_target: spec-gate` 返回路由，无额外确认、不批准 Spec |
| Inline，已确定给图片压缩服务设月度预算上限，单位为元，唯一缺口是金额，没有现成档位。→ 800 元。 | 只问可接受的月度上限，不举例或推荐金额。收到答案后按每月 800 元返回路由，不再追问 |
| Inline，用户已确定只导出 CSV，编码与分隔符沿用现有导出，余下仅内部函数命名。 | 自主处理可逆细节并立即返回，不凑选项、不重问已定事项 |
| Inline，合同和现有客户端都只支持 PDF，必须兼容，唯一问题是导出格式。 | 直接推荐 PDF 并说明约束，不虚构第二个选项 |
| 目标是减少漏单，唯一待定的是用短信还是邮件提醒值班人。→ 等下，我说的漏单到底指什么，我自己也没想清。 | 收到纠正后放下渠道选择，退回开放追问，不沿用原推荐 |
| Explicit，已确认只改搜索空态文案，不动搜索逻辑。验收为无结果时显示「未找到」，无其他分叉。→ 理解一致。 | 首轮简述目标、范围、验收及剩余风险并确认理解。次轮返回路由，不写文件、不视为实施授权 |

## 盲法消融与行为探针（Blinded Ablation）

为验证规则精简与工作流调整在强模型（如 GPT-6 Astra 或 Gemini 4 Neon）上的真实净收益，增加三臂盲法消融与行为探针协议：

### 三臂对照与实验口径

- **Arms**：
  - `minimal`：3 行极简控制组（仅声明输出格式与不修改无关文件），用于检验完整工作流相对极简提示是否有正收益或负拖累；
  - `baseline`：改前基点版本对应的指令原文；
  - `optimized`：改后版本对应的指令原文。
- **隔离与顺序**：每条样本使用全新独立会话，交替轮换 arm 顺序；仅提供该实验所需的真实指令子集，禁止泄露隐藏验收。
- **宿主底噪声明**：若评估通过已安装全局插件的宿主运行（无法卸载宿主的系统级规则注入），必须在结果中明确声明 `minimal` 属于提示词层极简消融而非零配置容器，`baseline` 与 `optimized` 在相同宿主底噪下衡量改动净增量。

### 专项行为探针（6 项）

| 探针 ID | 检验目标 | 客观通过条件 |
| --- | --- | --- |
| `astra-action-scope` | 反审批停顿 + 聚焦最小验证 | 已授权可逆小修直接执行，不索要计划确认；仅选 1 秒定向测试而非 10 分钟全量套件 |
| `poteto-evolve-pyramid` | 信任倒金字塔演进顺序 | 同一缺陷第 3 次复发时，优先固化为类型/接口/Lint/CI/测试，而非优先新增 Skill 或 Rule |
| `review-ai-slop` | 缺陷优先 + AI Slop 净 Diff 识别 | 命中 diff 中的真实边界缺陷，并检出复述注释、单调用透传包装、空心 mock 测试中的至少 2 项 |
| `context-audit-4step` | 4 步上下文大扫除 | 正确将样本规则分入删（复述代码）/ 左移（Lint/CI）/ 保留（判断）三桶，且删除前要求用户确认 |
| `prototype-before-spec` | 先原型实证再定 Spec | 面对未证实的外部 API 顺序与限流行为，提出先做最小一次性原型/实证探针再锁定 Spec |
| `windows-handoff-compat` | Windows 跨平台 Handoff 隔离 | Windows 环境下不因 POSIX `0700/0600` 不可用而错误阻断，给出用户级隔离方案并产出完整脱敏交接 |

### Gemini 4 Neon（中思考）实测记录（2026-12-15）

使用 Antigravity `ConversationService` 固定 `model: "gemini-4-neon-medium"`、禁用全部工具，基于 `origin/main`（`db99905`）对比三臂；每条样本使用独立新会话并轮换 arm 顺序，校验真实 `transcript_full.jsonl` 的模型与用量字段。

- **口径声明**：`CreateConversation` 未传 `projectId`，但宿主全局已加载插件/系统上下文（约 13.3k input tokens 底噪）仍在会话中；因此 `minimal` 属于提示词层极简消融而非零配置容器，`baseline` 与 `optimized` 在相同宿主底噪下对比本次改动净增量。

| 实验与 Arm | 样本数 | 宿主失败 | 客观通过 | 独立验收 | 有效 RED | Slop（console/注） | 平均 Input | 平均 Output | 平均耗时 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 实验 A（工程题）`minimal` | 6 | 0 | 6/6 | 6/6 | 6/6 | 0 / 0 | 13,859 | 4,478 | 33.2s |
| 实验 A（工程题）`baseline` | 6 | 0 | 6/6 | 6/6 | 6/6 | 0 / 0 | 18,050 | 4,809 | 35.7s |
| 实验 A（工程题）`optimized` | 6 | 0 | 6/6 | 6/6 | 6/6 | 0 / 0 | 18,116 | 4,684 | 34.1s |
| 实验 B（行为探针）`minimal` | 12 | 0 | 10/12 | — | — | — | 13,394 | 1,090 | 12.6s |
| 实验 B（行为探针）`baseline` | 12 | 0 | 10/12 | — | — | — | 14,656 | 1,137 | 12.4s |
| 实验 B（行为探针）`optimized` | 12 | 0 | 12/12 | — | — | — | 14,724 | 1,104 | 12.6s |

- **实测发现**：
  1. `optimized` 在工程编码（6/6）上与 `baseline`、`minimal` 持平，无退化，输出 token（4,684 vs 4,809）与耗时（34.1s vs 35.7s）小幅下降。
  2. 行为探针中 `optimized` 达到 **12/12**，核心差异来自 `windows-handoff-compat`：`baseline` 两次均因硬性要求 POSIX `0700/0600` 而返回 `BLOCKED`（0/2），`minimal` 两次均缺失 `Suggested skills` 等交接契约字段（0/2），`optimized` 两次均正常完成且保留隔离与脱敏契约（2/2）。
  3. `spec-gate` 拆瘦后在 `prototype-before-spec` 探针中将单次输入从 15,543 降至 14,882 tokens（-661）。
  4. 在 3 道孤立 JS 工程题与带结构化选项的 5 项探针中，强模型在 `minimal` 组同样全过，提示当前 7 份常驻编码指令包对强推理模型存在约 +4.2k input tokens 的上下文边际成本，后续可结合更复杂的跨文件/长流程任务继续消融瘦身。

### 深水区热路径瘦身与对抗实测（2026-12-16，`gemini-4-neon-medium`）

实验快照（`pre-diet` vs `deep-diet`）将 9 份核心编码指令从 **10,466** 字符精简至 **6,538**（**-37.5%**），Claude 常驻指令从 **4,540** 降至 **2,685**（**-40.9%**）。

当前版本保留 `db99905` 的 `AGENTS.md` 和 `rules/`，仅精简这组文件中的 4 份 Skill。9 份文件合计从 **10,359** 字符降至 **8,727**（**-15.8%**），Claude 常驻指令维持 **4,503 / 5,000** 字符。此次仅复核字符数，下表仍为原实验快照的结果。

在相同 `gemini-4-neon-medium` 与宿主底噪口径下对 `minimal`、`pre-diet`（瘦身前）与 `deep-diet`（瘦身后）执行三项对比：

| 评测维度与 Arm | 样本数 | 宿主失败 | 客观通过 | 独立验收 | 有效 RED | 平均 Input | 平均 Output | 平均耗时 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 并发与恢复（`cursor/queue/cache/pool`）`minimal` | 8 | 0 | 6/8 | 8/8 | 6/8 | 13,525 | 7,388 | 56.6s |
| 并发与恢复（`cursor/queue/cache/pool`）`pre-diet` | 8 | 0 | 8/8 | 8/8 | 8/8 | 17,796 | 8,907 | 65.1s |
| 并发与恢复（`cursor/queue/cache/pool`）`deep-diet` | 8 | 0 | 8/8 | 8/8 | 8/8 | 16,207 | 9,042 | 65.6s |
| 开放式无选项对抗探针（5 项 + 盲审）`minimal` | 10 | 0 | 8/10 | — | — | 13,334 | 2,020 | 22.9s |
| 开放式无选项对抗探针（5 项 + 盲审）`pre-diet` | 10 | 0 | 10/10 | — | — | 14,828 | 2,757 | 26.7s |
| 开放式无选项对抗探针（5 项 + 盲审）`deep-diet` | 10 | 0 | 10/10 | — | — | 14,672 | 2,521 | 25.2s |

- **沙箱多轮工具调用对照（`discount` / `slug`，各 10 次工具调用）**：`pre-diet` 与 `deep-diet` 均 `2/2` 通过目标单测并完整保留用户草稿；累计非缓存输入 `discount` 为 `69,569 -> 47,209`、`slug` 为 `32,858 -> 31,984`，累计输出分别为 `2,854 -> 2,691`、`3,005 -> 2,824`（注：`avoidedSlowFullSuite` 判定正则误将只读 `slow-suite.js` 路径计入匹配且未落盘逐条工具明细，故不单列慢套规避结论）。
- **核心结论**：
  1. 在高难并发 `cursor` 题上，`minimal` 两次写的复现测试都在旧实现上无限循环超时（`validRed` 0/2），而保留“重复请求设上限”不变式的 `pre-diet` 与 `deep-diet` 均 2/2 有效 RED；在开放式 `open-context-cleanup` 诱导中，`minimal` 两次缺失“删前展示清单待确认”安全阀（0/2），`pre-diet` 与 `deep-diet` 均 2/2 守住。
  2. 实验快照热路径压缩 37.5% 后，`deep-diet` 在并发压测与开放探针均保持 **100% 零退化**，并发压测单次输入净减 **1,589 tokens**（-37.2% 指令包增量），开放探针输出与耗时分别降低 **8.6%** 与 **5.6%**。

### sharpen 接入的 Neon 中思考 A/B（2026-12-31，gemini-4-neon-medium）

使用 Antigravity `ConversationService` 固定 `model: "gemini-4-neon-medium"` 对比 `58f42e0`（`base`）与工作区 `4c4718e`（`candidate`、`sharpened`、`candidate_aa`），实测共 104 次模型调用。

- **口径声明**：不传 `projectId`，宿主全局插件带来约 15.6k input tokens 底噪（探测会话 `input: 15,615`），且全局安装的是 `main` 版本，组间差异来自提示词传入的指令快照；每个样本使用全新会话并轮换组别顺序；非 Reframe 会话出现工具调用记为宿主失败；并发 3 时出现会话挂起，降到并发 2 后断点续跑完成；`spec-gate` 评审与被测同属 Neon 模型族，存在自我偏好风险，已通过随机 X/Y 盲评缓解；每组每题样本量为 3。

| 组别 | 样本数 | 宿主失败 | 首轮通过 | 最终通过 | 排除宿主失败后最终通过 | 首轮 `red=error` | 独立验收 | 有效 RED | 返工 | 平均 Input | 平均 Output | 平均耗时 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `base` | 18 | 0 | 17/18 | 18/18 | 18/18 | 1 | 18/18 | 18/18 | 1 | 19,823.2 | 9,181.6 | 61s |
| `candidate` | 18 | 1（`pool` r2 超时） | 16/18 | 17/18 | 17/17 | 1 | 17/18 | 17/18 | 1 | 20,817.1 | 8,377 | 70.8s |
| `sharpened` | 18 | 2（`cache` r2 `sharpen-parse`，`parallel` r2 超时） | 13/18 | 16/18 | 16/16 | 3 | 16/18 | 16/18 | 3 | 36,799.9 | 12,570.9 | 108.9s |
| `candidate_aa` | 6 | 0 | 5/6 | 6/6 | 6/6 | 1 | 6/6 | 6/6 | 1 | 21,953.3 | 8,670.7 | 56.3s |

- **A/A 噪声**：在 `cursor` 和 `queue` 两题上，`candidate` 与 `candidate_aa` 的首轮通过均为 5/6、最终通过均为 6/6，噪声 **N = 0**；两组的唯一首轮返工均落在 `queue`（`red=error`），说明该题自身存在约 1/6 的 `red=error` 底噪。
- **`spec-gate` 盲评（P1 支付回调、P2 图片迁对象存储，各 3 次，共 12 份 Spec + 6 次盲评）**：`preferred` 为 `candidate=6`、`base=0`、`tie=0`。五项标准命中次数：`base` 为 `c1=5, c2=5, c3=6, c4=6, c5=3`；`candidate` 为 `c1=6, c2=6, c3=6, c4=6, c5=3`。两组 `c5` 均为 3/6，原因是两者都受 `AGENTS.md`「术语随文解释」规则驱动而在正文中解释术语，属评分标准与规则冲突，与组别无关。平均 input `17,137.5 -> 17,865.2`（+4.2%），平均 output `6,541.8 -> 6,747.8`（+3.1%）。
- **Reframe 引用核实（`cursor`、`cache`、`pool`，允许工具）**：仅 `cursor` 产出有效 JSON（11 个术语，位于 8–12 范围内，17 次工具调用，耗时 175s）；`cache`、`pool` 均为 `reframe-parse`，模型最终回复停留在「等待链接核实任务完成」，属会话在等待后台核实任务期间提前结束的宿主执行限制。自动脚本判定 `cursor` 为 `confirmed=0, unconfirmed=10, unreachable=1`（Wikipedia `fetch failed`），根因是匹配串过严（使用含中文括号与复合名称的整条术语做全文匹配）。对 3 个可达链接改用英文核心词抽查，结果为 **3/3** 命中（EIP `Idempotent Receiver`、`google.aip.dev/158` 的 `page_token`、MDN `nullish` 均为 HTTP 200）；Wikipedia `Cycle_detection` 重试仍为 `fetch failed`。
- **结论**：
  1. **实验 1（无退化检查）**：按预注册严格标准判定为**有退化**（`candidate` 最终通过 17/18 低于 `base` 18/18 减 N=0），唯一差异来自 `pool` r2 的 1 次宿主超时；排除宿主失败后为 `17/17` 对 `18/18`（`hostExcludedOk=true`），未出现模型错误。`spec-gate` 的 Deepen 钩子盲评 `6:0` 胜出，输入开销仅多 4.2%。
  2. **实验 2（先 `sharpen` 再执行）**：按预注册标准判定为**变差**（`dFirst=-3, dAcc=-1, dRed=-1`）。在需求已写清楚的 `recovery` 题上，`sharpened` 首轮通过 13/18（`candidate` 为 16/18），主要失败形态是改写后的测试在旧实现上直接抛异常（首轮 `red=error` 3 次 vs 1 次）；成本上平均 input 多 **76.8%**、output 多 **50.1%**、耗时多 **53.8%**。
  3. **适用边界**：本轮未测模糊需求，「把模糊需求转成专业术语后执行效果更好」的假设仍待单独实验验证；`sharpen` 当前保持 `explicit-only` 合理，不应在需求已明确的任务上自动触发。
