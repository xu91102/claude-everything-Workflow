---
name: test-driven-development
description: "TDD cycle for testable behavior changes: RED, GREEN, REFACTOR."
---

# Test-Driven Development

## Red Test Gate

有可测试行为变化或明确要求 TDD 时使用；无行为变化的文档、格式与配置说明原因并做对应校验。

## Public Seam

沿调用方公开接口断言结果、错误与副作用；测试名描述行为，优先真实替代物，仅模拟外部边界。

## 循环规则

1. **RED**：先跑命中目标行为的最小失败复现（优先最高风险反例），用固定事实断言，不复刻实现或私有状态；语法、加载错误或挂起不算 RED。
2. **GREEN**：做最小实现，原样重跑该测试及受影响回归。
3. **REFACTOR**：通过后整理并复测，保持行为不变，新边界另起一轮。

异步测试用可控信号控制交错顺序，等待可观察结果，不假设同步启动或内部次数；重复请求设上限确保旧实现可结束；检查失败后在途任务与重试状态。收尾核对各新增行为的失败/通过证据且无新增警告。
