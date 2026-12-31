---
name: continuous-learning-v2
description: "管理学习系统的观察 Hook、instinct 评估、迁移和演化；用于明确配置或管理该学习系统的请求。"
version: 2.1.0
---

# Continuous Learning v2.1

仅用于明确管理学习系统的请求，包括观察 Hook 排障、审查或迁移学习记录（instinct）、跨项目推广和评估复用方式。其他 Hook 配置和一般学习问题不触发。

## 数据与授权

- `config.json` 中 `observer.enabled` 和 `observation.enabled` 默认关闭。只有后者明确启用且对应 Hook 档位生效时，`hooks/observe-v2.js` 才记录工具调用。
- 数据根目录为 `${XDG_DATA_HOME:-~/.local/share}/ecc-homunculus/`。用 `projects` 查看注册表 `projects.json`，项目数据在 `projects/<project-id>/` 下。原始 `observations.jsonl` 仅作本地证据，禁止共享。
- 学习记录默认限当前项目，项目和全局目录各有 `instincts/{personal,inherited}/`。置信度为 0.3、0.5、0.7、0.9，久未观察只标为待审查，不自动降低或删除。
- 不自动导入、导出、推广或删除。跨项目先运行 `promote --dry-run`，经用户确认后才可 `--apply`。

## 操作

按 [操作参考](references/learn-operations.md) 选择评估、查询、推广、清理或复用操作。能用类型、测试或 CI 约束的行为优先在项目中验证。

从旧目录 `~/.claude/homunculus/instincts` 迁移时先运行
`node scripts/learning/migrate-homunculus.js --dry-run`。
项目迁移使用 `--scope project`，全局迁移先用 `--scope global --dry-run`，确认后才将预览改为 `--apply`。只复制，保留旧数据。
