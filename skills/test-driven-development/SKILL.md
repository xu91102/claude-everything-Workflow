---
name: test-driven-development
description: "TDD cycle for testable behavior changes: RED, GREEN, REFACTOR."
---

# Test-Driven Development

参考 [Superpowers](https://github.com/obra/superpowers/tree/main/skills/test-driven-development) 和 [Engineering TDD](https://github.com/mattpocock/skills/tree/main/skills/engineering/tdd)。

## Red Test Gate

新增功能、修复、重构、公共 API 或用户流程等可测试行为及明确要求 TDD 时执行。
无可测试行为的文档、格式或配置整理说明原因并运行对应校验，无需申请豁免。生成代码验证生成入口，原型验证约定的行为。

## Public Seam

测试与调用方走同一个稳定公共接口（seam），优先最高层，避免新增测试专用接口、读私有状态或绕过接口查库。
正式 Spec、计划或可实施 ticket 预先记录关键接口。小任务沿用已有接口和测试先例，简述后推进。
选择会改变公共契约、架构或测试成本时返回路由处理用户决策。

## 一次验证一个行为

1. **RED**：先写并运行一个最小失败测试，再写实现。修复要能重现原问题。优先验证风险最高或最能定义接口的行为，选择能区分正确与错误实现的输入。检查调用方看到的状态、结果和已发生的副作用。
2. 测试名描述行为。断言依据需求、已知样例或固定事实，不复刻实现算法。只在第三方、时钟、随机源等外部边界模拟，优先真实测试库或本地替代物。异步测试控制完成顺序，等待可观察的信号或结果再断言。除契约明确要求外，不假定同步启动、内部调用次数或顺序。
3. **GREEN**：确认旧行为因目标断言失败，再做最小实现，原样重跑该测试和相关回归。预期 RED 无需调试。加载、语法、依赖等无关错误先排除，不能算 RED。
4. **REFACTOR**：通过后再整理命名和重复逻辑，复跑保持通过。重构保留原行为，任何新行为或边界另起一轮 RED，不横铺测试矩阵或预做未来需求。

每轮可独立验证和回退。收尾核对每个新增行为都有对应的失败与通过证据，相关边界和错误路径已覆盖，测试无错误、无新增警告，记录已有警告。
