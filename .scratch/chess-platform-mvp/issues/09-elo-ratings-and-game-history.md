# 09 — Elo 定级、等级分结算与棋局历史

**What to build:** 正式棋局终局后立即进行可解释的 Elo 结算，并为用户保存可复盘的长期棋局历史；开局准备取消和系统作废不会污染竞技数据。

**Blocked by:** 08 — 标准终局、和棋与结果页.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 新用户从 1200 临时等级分开始，前 10 盘正式棋局使用 K=40，第 11 盘起使用 K=32，且第 10 盘结束后的分数连续转为稳定等级分。
- [x] 胜、和、负以 1、0.5、0 的标准 Elo 结果分值结算，服务端确认正式终局后立即一致地更新双方等级分。
- [x] 每盘正式棋局保存棋谱、结果、时间控制、对手、结束原因、每步剩余时间和双方等级分变化，用户可查看自己的历史。
- [x] 非正式开局取消、准备超时和不可靠的系统中断不会创建普通棋局历史或改变等级分。

