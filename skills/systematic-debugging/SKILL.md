---
name: systematic-debugging
description: Diagnose bugs, flaky failures, slowness, and performance regressions.
---

# Systematic Debugging

预期 TDD RED 回 GREEN，无关故障单列。首次普通失败且报错与调用链已证实原因，最小修复并重跑。保留脱敏症状和验证证据。

## 证据闭环

根因不明、修复无效、同类复发、偶发失败或性能回退时，按需用 [调试方法](references/debugging-methods.md)；只读 trace、日志、配额、性能或成本取证按需用 [只读取证与归因](references/evidence-investigation.md)。

1. 核对版本、环境、实际与预期、完整报错。最小复现或关联现场证据，记录偶发故障样本率和性能指标。沿调用链找首次偏差，区分报错点、原因和触发条件。
2. 写清依据和可推翻的预测，每次只变一个条件。报错名、猜测或重试成功不足以确认根因。
3. 交接保留前提、检查和次数。同一前提连续两次未过同一检查，先实跑能推翻前提的最小实验。证实后隔离剩余原因，证伪则换方案，无法判定报受阻。预期 RED 和无关故障不计。
4. 假设被否定、连续 3 轮无效、同类第 3 轮复发或引出跨组件异常，暂停打补丁，重查共同假设与共享状态。同一证据缺口最多查证 3 轮，用尽后报告尝试、缺口和阻塞。
5. 确认根因后最小修复并回归原场景。若返工更换了底层机制，必须重新核对原需求与受保护调用方回归。仅止损标为缓解。反复出现的缺陷优先用类型、Lint、CI 和回归测试预防。

改流程后用 [诊断场景](references/diagnostic-scenarios.md) 检查决策。
