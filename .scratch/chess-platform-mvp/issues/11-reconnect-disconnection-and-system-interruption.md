# 11 — 断线重连、断线裁决与系统中断

**What to build:** 正式棋局中的短暂断线可恢复，长期断线有明确对手裁决和自动结束路径，服务端无法可靠继续时会作废棋局而不伤害等级分。

**Blocked by:** 06 — 双方独立 20 秒开局准备与退出治理; 07 — 时间控制、服务器棋钟与超时; 08 — 标准终局、和棋与结果页; 09 — Elo 定级、等级分结算与棋局历史.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 正式棋局用户在刷新或重新打开页面后可在 60 秒断线宽限期内恢复同一棋局、棋盘和权威棋钟。
- [x] 断线超过 60 秒后，在线方可选择判断线方负或宣布和棋；若暂不选择，额外 30 秒结束后系统自动判断线方负。
- [x] 已走第一步但尚未完成开局准备的一方断线也进入 60 秒断线处理，不能借此无成本取消匹配。
- [x] 服务端故障导致无法可靠继续时，棋局标记为系统中断并作废，不写入 Elo 变动；普通认输、超时和断线判负仍按正常结果处理。

