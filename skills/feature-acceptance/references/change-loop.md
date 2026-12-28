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
