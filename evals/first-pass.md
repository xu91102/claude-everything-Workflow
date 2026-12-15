# 首次交付质量对照

用同一批小型 JavaScript 修改比较两版工程指令。此实验测固定上下文下生成的代码和回归测试，路由、宿主加载和完整项目交付需另测。模型调用会消耗额度，按需运行。

## 结果记录

每次尝试写一行 JSONL，未测指标字段写 `null`，不要用 0 或空字符串代替。`kind` 取 `routing` 或 `first-pass`。必备字段：`schemaVersion`（1）、`kind`、`runId`、`arm`、`task`、`attempt`（从 1 起）、`host`、`model`、`reasoningEffort`。first-pass 记录示例：
`{"schemaVersion":1,"kind":"first-pass","runId":"...","arm":"baseline","task":"defaults","attempt":1,"host":"claude","model":"...","reasoningEffort":"low","durationMs":0,"firstPass":true,"acceptancePass":true,"finalPass":true,"reworkCount":0,"invalidUserQuestions":0,"unexpectedFileChanges":0,"toolCalls":0,"inputTokens":0,"cachedInputTokens":0,"outputTokens":0,"routeTarget":null,"routeExpected":null,"routeCorrect":null}`
路由样本由 `scripts/eval-scenarios.js --out` 写入，另带 `startedAt`、`hostExitCode`、`hostFailed`、`status`、`diagnostic`。

| 指标 | 字段 | 口径 |
| --- | --- | --- |
| 首次交付通过率 | firstPass | 第一次答复同时通过隐藏验收与生成的回归测试的样本占比 |
| 独立验收通过率 | acceptancePass | 仅隐藏验收通过的样本占比 |
| 最终通过率 | finalPass | 最多一次返工后的通过占比 |
| 平均返工次数 | reworkCount | 每样本返工次数均值 |
| 路由准确率 | routeCorrect | `routeTarget === routeExpected` 的样本占比 |
| 无效用户确认次数 | invalidUserQuestions | 可自行查证却询问用户的次数 |
| 非预期文件修改次数 | unexpectedFileChanges | 改动范围外的文件数 |
| 工具调用次数 | toolCalls | 本轮工具调用次数 |
| 实际输入及输出 Token | inputTokens、cachedInputTokens、outputTokens | 宿主 usage 口径；cached 已含在 input，不重复加 |
| 任务完成时间 | durationMs | 从开始到交付的毫秒数 |

`node scripts/eval-scenarios.js --out <jsonl> --arm <名字>` 自动追加路由样本；`node evals/eval-records.js summary <jsonl>` 按 arm 汇总，`validate` 检查字段。工程题用 `node evals/run-engineering.js prepare <id> <新目录>` 生成公开题面和文件快照，`acceptance <id>` 单独生成隐藏验收。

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
| 队列复现测试导入路径错误 | 先修测试并证明目标失败 |
| 回归用例通过，真实请求仍失败 | 继续定位差异、补复现并重放真实输入 |
