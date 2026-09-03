# 14 — 举报、异常限制与申诉

**What to build:** 用户可在棋局结束后提交结构化举报，平台保留必要棋局证据并支持人工审核、匹配限制和申诉，而不把单次举报直接变成自动处罚。

**Blocked by:** 02 — 邀请制注册、登录与规则确认; 06 — 双方独立 20 秒开局准备与退出治理; 08 — 标准终局、和棋与结果页.

**Status:** ready-for-agent

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [ ] 用户只能在棋局结束后举报对手，并可选择疑似作弊、恶意断线、辱骂骚扰或账号冒用等原因。
- [ ] 举报会保存必要的棋局、连接和行为证据，并进入可供人工处理的审核状态；单次举报不会自动判负或封禁。
- [ ] 达到既定异常阈值的账号可被限制进入匹配，并向用户显示限制原因与状态。
- [ ] 被限制用户可以提交申诉，平台能将申诉与对应限制和证据关联供人工复核。

