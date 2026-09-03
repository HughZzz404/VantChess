# 05 — 服务端权威的标准国际象棋对局

**What to build:** 匹配成功的双方可以在同一盘服务端权威棋局中进行标准国际象棋落子。用户能以点击或拖拽操作棋盘、从己方视角观察局面并查看棋谱；服务端确保走法、轮次和棋盘状态不能被客户端伪造。

**Blocked by:** 04 — 自动匹配与对手就绪界面.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 双方看到一致的棋盘状态，白方先走；合法走子会同步给双方，非法、过期、非本方回合和重复走子会被服务端拒绝。
- [x] 用户可以通过点击起点/终点或拖拽走子，默认从己方一侧看棋盘，并能手动翻转棋盘。
- [x] 客户端显示合法目标格、上一步棋、将军状态、当前回合和标准代数记谱法，同时服务端仍是最终合法性判断者。
- [x] 棋局支持标准走法、王车易位、吃过路兵与由用户明确选择后/车/象/马的升变。

