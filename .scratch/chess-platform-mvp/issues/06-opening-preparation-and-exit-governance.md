# 06 — 双方独立 20 秒开局准备与退出治理

**What to build:** 将匹配成功与正式棋局明确分开：白黑双方各自拥有独立的 20 秒第一步窗口，双方首着完成后才成为正式棋局；系统同时治理开局退出与超时的滥用行为。

**Blocked by:** 05 — 服务端权威的标准国际象棋对局.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 白方和黑方分别拥有独立的 20 秒第一步窗口；白方首着后黑方仍拥有完整准备窗口，双方首着完成后才启动正式棋局。
- [x] 第一手棋不消耗正式时间；用户在自己尚未走出第一步时可以退出，未走首着而超时会取消本次匹配。
- [x] 开局准备取消或超时不写入普通棋局历史、不影响等级分；已经走出第一步的一方不能走普通取消路径，离开时进入断线处理。
- [x] 用户在 10 分钟内达到 3 次主动开局退出或准备超时会收到警告，并在之后 20 分钟内不能进入匹配。

