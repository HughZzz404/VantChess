# 08 — 标准终局、和棋与结果页

**What to build:** 正式棋局支持标准终局与和棋行为，并在结束时为双方提供清晰的结果页、完整棋谱、可复制 PGN 和再次匹配入口。

**Blocked by:** 05 — 服务端权威的标准国际象棋对局; 07 — 时间控制、服务器棋钟与超时.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 服务端能按标准规则处理将死、逼和、子力不足、重复局面、五十回合及适用的自动和棋和可申诉和棋条件。
- [x] 用户可以认输、提出和棋并接受对方提议；同一用户每次和棋提议后必须先完成一步棋才能再次提议。
- [x] 终局后双方看到终局原因、完整标准代数记谱法、可复制 PGN 和重新进入相同时间控制匹配池的入口。
- [x] 终局后的走子、重复终局事件和不满足条件的和棋申诉都会被服务端安全拒绝。

