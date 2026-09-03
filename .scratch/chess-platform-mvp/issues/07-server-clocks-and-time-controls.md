# 07 — 时间控制、服务器棋钟与超时

**What to build:** 正式棋局启动后，双方可在服务端权威棋钟下进行 `3+2`、`5+0` 或 `10+0` 对局；用户能看到平滑、可信的时间显示，服务端可靠判定超时。

**Blocked by:** 06 — 双方独立 20 秒开局准备与退出治理.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 双方首着完成后，正式棋钟从白方回合开始；第一手棋不会消耗所选时间控制的正式时间。
- [x] 服务端以权威时间源处理每次落子、回合切换和棋钟剩余时间，`3+2` 的合法走子会立即增加 2 秒。
- [x] 双方客户端能持续显示与服务端结果接近的棋钟，并在重连或状态同步后校准。
- [x] 某方正式棋钟耗尽时，服务端以标准规则结束棋局，客户端不能通过本地时间或延迟伪造结果。

