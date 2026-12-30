# 按改动验收和有限返工

将 [verifyChange](../scripts/change-loop.cjs) 接到项目已授权的 Node 验收入口。它负责选路、重跑和阻断。项目负责运行真实测试、保存脱敏证据、提供隔离环境和已获授权的修复工具。普通测试无需配置。没有可信入口时沿用已有验收流程，明确未运行的检查。

## 自动选择

在 Git 项目根目录运行 `cew accept` 查看 JSON 计划（`NOT RUN` 不是通过）。在已授权、隔离且无敏感凭据的工作区加 `--run` 执行本地测试。也可直接运行技能目录下的 `node scripts/accept.cjs`。默认比较 HEAD，已提交改动用 `--base <合并基点>`。小改动涉及关键行为时加 `--high-risk`。仅接受最终 `PASS`，不能只看预览退出码。

- 自动模式从固定基点识别根项目的 node:test、AVA、Jest、Vitest 或 pytest。优先 `scripts.test`，没有脚本时仅接受唯一可识别的 Node 测试依赖。支持直接命令和简单目标，AVA 的常见 xo/c8/tsd 组合只运行运行时套件（`runtimeOnly`）。不替代完整构建、类型、覆盖率或发布门禁。只用本地依赖，不安装、不解释命令串。框架配置及测试本身会执行项目代码，不可在特权环境运行不可信补丁。
- 仅测试改动，或单个已有源码文件新增和删除合计不超过 10 行，复用常规测试。多源码文件、新增源码、删除、大改动、敏感路径、显式风险进入复杂流程，返工后重新评估且不降级。行数是启发式规则。多项目仓库、未知脚本、入口配置变化或判定不可靠时改用下方显式检查。
- 复杂改动先跑项目测试。通过后依次选宿主独立检查、已有 `test:acceptance` / `acceptance` / `test:e2e`、独立生成。本地双入口必须分别指向基线中不同的文件，候选不能改写独立验收目标。整套测试的子集不能作为第二份证据。自定义命令只交由已授权的宿主执行。仅有普通测试时阻断。纯 CLI 不连接模型，无隐式写权限。

宿主调用打包模块的 `verifyProject` 即可自动选路。无需按题填写路径或选择测试框架。以下示例的回调均由项目授权，参数与证据格式见下文。

```js
const result = await verifyProject({
  root: project.root, base: project.baseCommit, riskPaths: ["src/core"],
  runLocal: true, cases: project.cases,
  repair: project.repair, regression: project.replayRegression,
});
```

- 可用 `execute(entry, context)` 替代 `runLocal`，接收入口名称、框架、可选文件和当前版本信息，返回有证据的判定。当 `entry.exact` 为真，须核实仅执行了指定文件。自定义验收按入口名映射到可信命令，不能执行候选提供的脚本字符串。可传 `independent(context)` 复用外部检查。两者都不提供且未启用本地执行时仅预览。
- 仅接入独立生成时提供下方 `cases`。参考结果须符合当前需求，有冲突的输入应由宿主阻断。生成失败不得回退为测试通过。详细日志与失败版本由宿主保存。

## 显式接入

下面的 CommonJS 片段由项目入口调用。传入随技能分发的模块和项目自己的适配器。路径相对 Git 工作区根目录，使用正斜杠，按完整文件名或目录边界匹配。共享依赖列在所有相关检查中。

```js
async function accept({ verifyChange }, project) {
  const result = await verifyChange({
    root: project.root,
    base: project.baseCommit,
    checks: [
      { id: "labels", paths: ["src/labels"], run: project.checkLabels,
        testPaths: ["test/labels"] },
      { id: "orders", paths: ["src/orders", "src/shared"], run: project.checkOrders,
        testPaths: ["test/orders"], highRisk: true, independent: project.checkOrderHistory },
    ],
    repair: project.repair,
    regression: project.replayRegression,
    maxRepairs: 1,
  });
  await project.saveEvidence(result);
  if (result.status !== "PASS") process.exitCode = 1;
}
```

- 在可信宿主中固定检查清单与回调，不从待验补丁自动加载脚本。使用隔离工作区、受限凭据、超时和清理措施。尤其不要让不可信 PR 代码接触密钥或有写权限的 CI 令牌。校验失败信息仅作数据，不拼进命令。
- 每个回调都可以是异步函数。输入含 `root`、`revision`、`files`、`attempt`（首次为 0）。检查另收 `id`，返回 `{ status, evidence }`，证据应为脱敏的断言摘要或可复核的日志路径。真实断言失败用 `FAIL`，无断言、执行错误、未运行或缺环境用 `BLOCKED`。核对退出码和断言后才能给 `PASS`。
- `run` 运行受影响的项目回归，包括以后新增的用例。高风险的 `independent` 在项目检查通过后运行，由未参与实现的一方维护，可以是独立行为脚本或只读验收 Agent。必须验证相同版本、真实入口与可观察的结果。宿主负责保证独立性，函数引用不同只是一项基本检查。
- 默认仅检查。只有显式传入 `repair` 才允许返工。它接收当轮 `failures`（用例、阶段、状态、证据），在授权范围内修改实现、补永久回归并等待结束。工具调用失败要抛错。同时有失败和阻塞时优先报告失败并保留阻塞证据。返工只针对行为失败，默认最多一次，可设为 0 到 2。禁止弱化断言、修改独立检查或写入生产系统。
- 返工后，各轮的每个失败都须分别通过 `regression`。它收到对应的 `failure` 和 `failedRevision`，应将新增的具体回归分别应用到宿主留存的失败副本和当前版本，核对前者命中目标错误、后者通过，并在结果中附 `file`。该文件必须在此用例的 `testPaths` 内且内容较失败时有变化。把用例连同实现一起交付。运行器核对文件变化，行为与用例的对应性由项目适配器验证。
- 未识别的路径触发全套检查。多轮保留已选用例，返工后重新扫描。缺独立证据、异常、验证中途内容变化或空改动均阻断。无进展或重试耗尽停止。发布方只接受最终 `status`，保留各轮结果和 `repairs`，代码再变就重新验收。

## 版本范围

使用独立的普通 Git 工作区和 Node 18+。未传入基点时固定入口启动时的 HEAD，验收已提交的补丁时显式传入合并基点。版本记录包括基点、HEAD、相对基点发生变化的文件内容和模式、删除及未忽略的新文件。忽略的构建产物、环境变量和外部服务不在指纹内，须由宿主固定或清理。变动的符号链接、子模块和无法读取的路径应阻断并人工核查。不要在并发写入的目录中复用证据。

## 自动生成独立验收用例

高风险接口已有独立参考实现或可计算的业务标准，但没有覆盖组合边界的脚本时，可为一条检查配置 `cases`。已有固定检查继续保留，使用不同的检查 ID。路径未命中时不调用生成器。常规测试失败时跳过候选观测，仅在已配置契约规则且准备返工时预检参考结果。

```js
const check = {
  id: "quote-cases", paths: ["src/quote"], testPaths: ["test/quote"],
  run: project.testQuote, highRisk: true,
  cases: {
    contract: "quote(cents, {member: boolean}). Integer cents from 0 to 10000. Return payable cents.",
    interpret: prompt => host.independentJSON(prompt),
    valid: args => {
      const [n, o] = args;
      return args.length === 2 && Number.isInteger(n) && n >= 0 && n <= 10000 &&
        o !== null && typeof o === "object" && !Array.isArray(o) &&
        Object.keys(o).every(k => k === "member" && typeof o[k] === "boolean");
    },
    reference: inputs => host.referenceJSON(inputs),
    observe: (inputs, context) => host.candidateJSON(inputs, context),
  },
};
```

- `contract` 只提供可信的需求、公开接口、取值范围及要保留的行为。需要独立设计输入时用 `interpret` 隔离只读会话，禁止访问候选、实现会话、参考答案和终验题库。也可复用当前会话（见下）。模型只提取取值与边界，禁止执行模型生成的代码或用模型判定通过。
- 每个位置用锚点数组表示。选项对象可以按字段拆开，如 `[[0,10000],{"member":[true]}]`。程序补齐省略、布尔反值、安全整数及十进制整数字符串（最多 64 位，可带 n）的相邻值。须整体联动的对象用数组包裹。最多 12 个参数、12 个维度、每维 16 个锚点，响应上限 16 KiB。
- 先按值去重（对象键排序，数组保序）。小集合全组合，超过 4096 组时保留基准与单项变化，再按固定种子抽样，总共最多尝试 4096 组。宿主必须提供同步 `valid(tuple)` 校验完整类型、字段和跨字段约束，false 排除范围外输入，异常或非布尔结果阻断。过滤后不足两组阻断。优先覆盖未出现的值和两两组合，最多选 64 组。抽样不保证穷尽，关键行为仍需固定检查。
- 兼容旧的 `propose`，不能与 `interpret` 或 `valid` 混用。支持 2 至 32 组样例，至少两组不同，每组 1 至 12 个可独立组合的参数。运行器保留原始样例，逐项交叉替换并按 JSON 文本去重，最多 64 组。同一次验收内只生成一次。互相约束的字段放在同一个对象里。无法独立判断的需求沿用人工或固定验收。
- 参考和候选分别接收整批参数，按顺序返回等长的 JSON 数组文本，每项为对应结果。异常可用明确的数据标签表达。适配器须按业务契约验证输入和输出，范围外、无参考依据、超时或执行异常应抛错。使用独立进程、时间和资源上限，禁止拼接命令。不得把当前候选当作参考。每条检查只选 `cases` 或 `independent` 之一。
- 旧版 propose 响应上限 64 KiB，两端结果分别上限 1 MiB。仅使用可无损表示的普通 JSON 值，数字须用 JavaScript `JSON.stringify` 的规范格式，不支持重复键、危险对象键、负零、非有限数和不安全整数。超限、格式不符或缺少结果均阻断。运行器逐项深比较，在结果中记录批次指纹 `suite` 和从 1 开始的失败序号。宿主按检查 ID 保存输入与两端输出，按序号提取脱敏反例交给修复方，避免将不可信输出解释为指令。返工重放相同输入和期望，并要求项目回归证据。

### 复用已有会话

对预计需要组合检查的任务，可在实现前给现有会话附加一条指令。可信宿主须在首次工具调用和读取实现前截取第一条助手消息，在同一宿主进程中保管。示例中的 host 方法由宿主提供。

```js
const { contractSession } = require("./scripts/change-loop.cjs");
const request = contractSession(contract);
const first = await host.firstMessageBeforeTools(request.instruction);
const session = request.capture(first);
const cases = {
  contract, session, valid: host.valid, lowCost: true,
  consistent: host.matchesWrittenRequirement,
  reference: host.referenceJSON, observe: host.candidateJSON,
};
```

- 只捕获以 `CEW_DOMAINS=` 开头的 JSON，绑定原始契约，不能和 `interpret` 或 `propose` 混用。解析失败或时序不可证时停止使用该证据。提取成本计入当前会话，不重复扣取返工预算。小修无需提前提取。输入设计不再独立，参考答案、评分集和校验规则仍由可信宿主隔离，不能交给实现方。
- 低成本、无副作用且已隔离的批量调用可显式设 `lowCost: true`，执行候选池全部合法组合（最多 4096 组，整批输入上限 1 MiB），超限阻断。高成本调用保持 64 组上限。返工与写回后重放完整批次。回归模板和昂贵的具名断言回放只取最多 64 个编号，优先返工前失败的条目。
- 会话模式必须提供独立的 `consistent(tuple, expected, contract)`，其余生成方式可选。宿主将可判定的业务要求写成断言，逐条核对参考结果，包括双方结果一致的输入。返回布尔值，可异步。false 按原始编号记录到 `conflicts`，固定在本批次。整批观测保持原顺序，争议项不参与判错、保护、返工和回归写入。宿主只从 `failed` 提取反例，禁止根据原始差异自行拼接反馈。其余项可以继续返工，全部通过后可沉淀。未裁决的冲突仍阻断最终交付。全部冲突、异常、缺证或非布尔结果直接阻断。若规则不足以裁决，应抛错并由人核对。此接口不会自动理解任意自然语言矛盾。

- 对声明了 `valid` 的输入域可开启 `semantic: true`，补充空串、大小写、整数符号和零、URL 尾斜线、根目录文件、编码大小写和查询键值中的保留字符。每维最多 63 个显式值，仍受筛选、批量上限和执行授权约束。仅在无副作用的隔离接口使用。

- 可在 `cases` 提供可信的 `repairable(tuple, expected, actual, contract)`。只对无冲突差异调用。以业务断言确认候选确实违反要求时返回 true，证据不足时返回 false。异常或非布尔值阻断本轮全部返工，包括其他并行失败的检查。完整失败编号仍记入 `failed`，待裁决项另记 `deferred`，不会作为修复目标或保护样例。修复回调只收到可处理的失败编号，全部待裁决时不调用模型，验收仍失败。未配置时沿用原有处置。

## 把独立反例写回项目

仅在隔离、独占、已授权写入的工作区向 `verifyProject` 传入 `retain`。默认要求生成模式的所有非冲突行为通过。允许部分写回时须显式开启下述 partial 选项。小修、预览、已有独立入口和未授权调用均不写入。原有返工回归证明仍然必需。纯 CLI 不自动写文件。

以下示例假设 AVA 项目的 `test.js` 已导入 `test` 和 `quote`，接口接收普通 JSON 参数。宿主只允许合成、无敏感信息的契约数据。用固定模板和安全字面量编码，绝不执行生成器给出的代码或将输入拼进命令。

```js
const retain = {
  file: "test.js", limit: 8,
  render: ({ id, input, expected }) =>
    `test('${id}', t => { t.deepEqual(quote(...${JSON.stringify(input)}), ${JSON.stringify(expected)}); });`,
  replay: project.replayNamedTests,
};
const result = await verifyProject({ ...options, retain });
```

- `file` 必须是基线中已识别的常规测试文件，不能是链接、配置、子项目或显式测试入口之外的文件。可信的同步 `render` 为每组参数和参考结果返回带稳定 ID 的自包含测试片段，单条上限 64 KiB。按完整片段跳过本机制已写入的用例，相同 ID 内容冲突时阻断。不会识别手写断言的语义等价性。
- `replay({phase, revision, file, tests, ...context})` 在临时副本运行指定片段。每条含 `id, code, number`。先测试返工前不匹配的用例（`failure`，宿主保存的失败版本），再测试剩余用例（`base`，固定 Git 提交），只保留命中目标断言的反例。按生成顺序选择，每批上限默认 8，可设 1–64，已有条目计入上限。最后在当前版本（`candidate`）确认选中用例全部通过。
- 每批返回 `{passed: [id], failed: [id], evidence: "脱敏日志路径"}`。所有测试 ID 必须恰好出现一次。宿主须核对真实断言、版本、退出码和发现的测试名，遇到加载错误、跳过、超时或非预期异常须抛错。不能将进程非零退出视作反例。
- 可给 `retain.faults` 传入最多 8 个不同的可信故障标识，如 `["drop-sign","truncate-fraction"]`。在基线回放前，`replay` 对每个 `phase: "mutation"` 在临时副本注入 `fault`，分别跑当前项目测试和具名片段。宿主可在副本里用 `require("./scripts/semantic.cjs").mutateValue(originalResult, fault)` 包装返回值，另支持 off-by-one、drop-query、lower-escapes 和 drop-fragment。不得执行模型提供的变换或改动原项目。
- 两类注入回放均须返回片段的完整证据和额外的 `project` 字段。原项目断言检出为 KILLED，项目通过为 SURVIVED，非断言错误抛错。对漏检故障优先选择能检出的具名片段，经无故障版本复验后，以 `phase: "confirm"` 在副本里将新增片段加入原测试并重新注入，要求项目和对应片段均检出。没找到反例、额度不足或缺少验证均阻断。未接入故障计划时无额外执行。开发时的注入与最终评分故障应隔离。
- 设 `retain.partial: true`，在项目通过、仅独立组合有差异且不再返工时，允许已经通过的无争议输入单独参与回归回放。失败项和冲突项一律排除。复验要求项目仍通过，独立验收的用例集、失败、冲突和待裁决编号保持不变，否则阻断。整题仍为 FAIL。默认关闭。
- 可用 `retain.faults: "adaptive"` 替代显式列表。根据通过行的原始值或 `{value}` 选最多四种能改变结果的变换，优先覆盖出现次数少的边界，预留对应断言名额。宿主须在隔离副本使用 `mutateValue`，同时支持 key-case、value-case、strip-slash、round-integer。每个故障都必须有具名断言检出，只有实际项目测试漏检的故障才占用补测名额。无适用变换时跳过注入，不声称检出。
- 通过后追加到指定测试文件，重新运行项目测试和同一批独立检查，无额外生成或自动提交。以顶层状态为准，`retention` 包含写入数量、ID、回放证据、最终版本和复验结果。写入后失败会阻断交付并留存差异供核查，不擅自回滚用户文件。
- 写入和命中重复时，项目复跑必须能确认这些测试 ID 均执行通过。本地 Node、AVA、Jest、Vitest 要求测试标题为完整 ID。自定义执行器须根据真实运行记录返回 `passedIds`，运行器对照 `context.requiredIds` 核查。pytest 写回需要提供这种执行器。

## 有限返工与最佳版本

启用返工的宿主应同时接入版本快照和模型预算。两项均可用于 `verifyProject` 和 `verifyChange`。以下为隔离工作区接入示例，数值由调用方按任务成本设定。

```js
const result = await verifyProject({
  ...options,
  checkpoints: { save: project.capture, restore: project.restore },
  budget: { tokens: 26000, ms: 360000 },
  repair: async ({ failures, limits }) => {
    const pairs = project.resolveExamples(failures);
    return project.fix(pairs, limits);
  },
});
```

- 自动生成的独立检查把失败编号放在 `failure.failed`，把本轮已通过的近邻放在 `failure.protect`。对前 3 个失败输入，各选最多 2 个参数差异少、文本前缀相近的通过输入。宿主按 `suite` 和从 1 开始的编号取回脱敏参数与期望，向修复方明确哪些行为须保留。复验仍运行原来整批，不重新生成。近邻只提供提示，不能用作缩小检查范围的依据。
- 仅在独占、无并发写入的临时副本提供快照回调。`save(context)` 返回非空句柄，保存所有获准修改的文件、增删、模式和暂存状态。`restore(handle, {current, revision})` 应核对当前版本和写入范围，精确恢复目标，失败须抛错。宿主负责清理快照。禁止重置用户工作区。未提供快照时保留原来的就地返工行为。
- 通过的检查不得丢失。相同生成批次中，剩余失败必须是原失败的子集，且整体有进展。普通检查首次通过后才暴露的独立失败可作为中间进展。无法区分单条断言的普通检查只按检查阶段判定。退化、打平或证据不足时停止，并在可恢复时核验最佳快照。记录 `bestRevision` 和回退时的 `restored`。快照恢复不等于交付通过。快照模式同时校验暂存区条目。写回回归前先保存已通过版本，快照保存失败则停止，不回退到过期版本。工作区意外变化、恢复失败均阻断。
- 预算在一次调用的所有 `cases.interpret(prompt, limits)`（或旧版 `cases.propose`） 和 `repair({..., limits})` 间共享。启用后两者分别返回 `{value: JSON文本, tokens}` 和 `{tokens}`，用量须为非负安全整数，按宿主统一口径计费。仅在模型调用尚有额度时才启动，超额、缺报和超时阻断，已用量记录在 `usage`。未启用时回调格式不变。
- `limits` 提供剩余 `tokens`、剩余毫秒 `ms` 和 `signal`。宿主须向模型服务传递限制、为子进程设置超时、响应取消并在写入停止后再返回。运行器等待清理，不能强杀任意回调。只在整次调用结束后报量的服务可能单次超额，超额结果会被拒绝。初次实现、项目测试、参考实现及外部检查不计入这份模型预算，须由宿主另行限制。

## 验证返工依据与复用检查

- 既有风险信号优先。小范围 JS/TS 变更如修改可识别的导出声明，或基线中至少两个非测试文件通过相对路径直接引用它，也升级独立验收。静态启发式不推断别名、动态拼接、运行时分派，跨模块影响不确定时仍用 `riskPaths` 或 `highRisk`。
- 对低成本、纯函数、允许重复执行的组合启用 `cases.premise: true`。对可返工行重跑原输入，参考、观测或判断不稳定则阻断。可改传 `premise(tuple) => equivalentTuples`，每条最多 4 个等价输入。只有业务明确按解码后的参数名删除，且被删键拼写不影响输出时，才能选内置 `"removed-query-keys"`。它生成被删键的不同转义形式。等价行改变参考、实际值或判定时，原失败转待裁决，不能直接放行。每次最多复核 256 行含原输入，超出名额待裁决。参考和观测回调须识别第二参数的 `probe: true`，单独记录，不能覆盖原批。
- 宿主传 `cases.tool: { scope, save }` 自动生成可重跑的项目检查。scope 标识项目、入口及业务规则版本。每次观测用通过且无冲突的前 64 条合成数据生成 `{data,digest}`。在隔离区保存，按版本区分，勿放进候选项目。下次从可信存储取回，调用 `await replayVerification(tool, {scope, contract, observe})`（从 change-loop.cjs 导出），重新运行真实公开接口。摘要用于检测损坏，不能认证来源。结果仅作补充回归，不可替代新验收。
