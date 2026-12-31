---
name: test-driven-development
description: "TDD cycle for testable behavior changes: RED, GREEN, REFACTOR."
---

# Test-Driven Development

有可测试的行为变化或用户要求 TDD 时使用。纯文档、格式或配置整理说明适用性并做对应校验。

1. **RED** 先跑能复现目标行为的最小测试，优先高风险反例。用行为命名，从公开入口断言结果、错误和副作用。独立确定预期，优先真实实现，只模拟外部边界。语法、加载错误或挂起不算 RED。
2. **GREEN** 最小实现，原样重跑失败测试和受影响回归。
3. **REFACTOR** 通过后整理并复测，保持行为不变。新边界另起一轮。

异步测试用可控信号交错执行，等待可观察结果，避免假设同步启动或内部调用次数。为重复请求设上限，让旧实现也能结束。检查失败后在途任务和重试状态。收尾核对新增行为的失败和通过证据，确保无新增警告。
