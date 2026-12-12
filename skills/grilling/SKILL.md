---
name: grilling
description: Resolve consequential user decisions one question at a time.
---

# Grilling

只澄清用户才能决定、且答案会改变交付结果的问题。先查代码、文档、历史、日志和现有交接。能查明的事实直接采用。风险高本身不构成提问理由。

## 先判断何时停下

- 路由中途遇到阻塞，只问能决定下一步的那个问题。答案足够就交回路由，无需再做一轮确认。
- 用户明确要求挑战设计或逐项追问时，按影响顺序梳理关键分支。全部解决或获委托后，简述共同理解，请用户确认。用户要求结束就立即停下，列出未决项。
- 已确认的选择和已委托的默认值继续有效。只有约定的反证出现或原前提失效时才重开。新想法本身不足以推翻已有结论。

## 每轮只问一件事

1. 说明答案会改变哪项行为。给出两到三个互斥选项，推荐其中一个并说明依据，以及什么证据会改变建议。证据弱时明说。等用户回答再进入下一分支。
2. 例如批量导入遇到一行错误，先查现有约定。确无结论时，围绕“一处失败是否允许保留其他行”提问。若每行可独立提交，可建议保留成功行并返回失败位置。若整批必须保持账目平衡，则重新评估。
3. 记录用户的选择及其重新评估条件，剪掉不再相关的分支。用户委托决定时采用推荐值并标为委托。尊重被否决的建议。发现矛盾时只指出互相冲突的两项及影响。

## 交回路由

```text
Goal:
Route context:
- Risk classification:
- Resume target:
Resolved decisions:
- Decision:
  Reversal evidence:
Delegated defaults:
- Default:
  Reversal evidence:
Rejected alternatives:
Remaining risks:
```

保留原风险分类。仅当原任务已被判定为高风险或正式 Spec 时记录 `resume_target: spec-gate`。其余由 `skills/using-superpowers/SKILL.md` 选择适用路径。

收到 `BLOCKED_BY_UNRESOLVED_DECISION` 后，将新答案和更新的交接交回路由，由它重新发起 Spec 流程。澄清阶段不续写旧稿、不批准 Spec、不写文件或实施。
