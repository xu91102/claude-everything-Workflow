# 按改动验收和有限返工

将 [verifyChange](../scripts/change-loop.cjs) 接到项目已授权的 Node 验收入口。它负责选路、重跑和阻断。项目负责运行真实测试、保存脱敏证据、提供隔离环境和已获授权的修复工具。普通测试无需配置。没有可信入口时沿用已有验收流程，明确未运行的检查。

## 接入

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

高风险接口已有独立参考实现或可计算的业务标准，但没有覆盖组合边界的脚本时，可为一条检查配置 `cases`。已有固定检查继续保留，使用不同的检查 ID。常规测试失败或路径未命中时不调用生成器。

```js
const check = {
  id: "quote-cases", paths: ["src/quote"], testPaths: ["test/quote"],
  run: project.testQuote, highRisk: true,
  cases: {
    contract: "quote(cents, {member: boolean}). Integer cents from 0 to 10000. Return payable cents.",
    propose: prompt => host.independentJSON(prompt),
    reference: inputs => host.referenceJSON(inputs),
    observe: (inputs, context) => host.candidateJSON(inputs, context),
  },
};
```

- `contract` 只提供可信的需求、公开接口、取值范围及要保留的行为。宿主用隔离的只读会话处理生成提示，禁止访问候选、实现会话、参考答案和终验题库。仅返回 JSON 文本，如 `[[0,{"member":false}],[10000,{"member":true}]]`。禁止执行生成的代码。模型只建议输入，不能决定通过。
- 支持 2 至 32 组样例，至少两组不同，每组 1 至 12 个可独立组合的参数。运行器保留原始样例，逐项交叉替换并按 JSON 文本去重，最多 64 组。同一次验收内只生成一次。互相约束的字段放在同一个对象里。无法独立判断的需求沿用人工或固定验收。
- 参考和候选分别接收整批参数，按顺序返回等长的 JSON 数组文本，每项为对应结果。异常可用明确的数据标签表达。适配器须按业务契约验证输入和输出，范围外、无参考依据、超时或执行异常应抛错。使用独立进程、时间和资源上限，禁止拼接命令。不得把当前候选当作参考。每条检查只选 `cases` 或 `independent` 之一。
- 生成响应上限 64 KiB，两端结果分别上限 1 MiB。仅使用可无损表示的普通 JSON 值，数字须用 JavaScript `JSON.stringify` 的规范格式，不支持重复键、危险对象键、负零、非有限数和不安全整数。超限、格式不符或缺少结果均阻断。运行器逐项深比较，在结果中记录批次指纹 `suite` 和从 1 开始的失败序号。宿主按检查 ID 保存输入与两端输出，按序号提取脱敏反例交给修复方，避免将不可信输出解释为指令。返工重放相同输入和期望，并要求项目回归证据。
