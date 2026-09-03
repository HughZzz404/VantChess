# 04 — 自动匹配与对手就绪界面

**What to build:** 两位已登录用户选择同一时间控制后，可以进入和取消自动匹配；成功配对时，双方进入同一待开局棋局并看到随机分配的白黑方、对手基本信息和等待开局界面。

**Blocked by:** 02 — 邀请制注册、登录与规则确认.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 用户可以选择 `3+2`、`5+0` 或 `10+0` 进入对应的自动匹配池，并可在尚未匹配时随时取消。
- [x] 两位选择同一时间控制的已登录用户会被配对到同一待开局棋局，且白黑方随机分配、白方先走。
- [x] 匹配成功时双方都能看到对手的必要资料、自己的颜色和等待开局的棋盘界面。
- [x] 取消、重复加入、过期连接或非登录用户不会造成重复配对或错误棋局归属。

