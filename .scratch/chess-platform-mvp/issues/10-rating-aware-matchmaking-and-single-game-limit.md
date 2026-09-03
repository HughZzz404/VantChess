# 10 — 评分接近度匹配与单盘约束

**What to build:** 自动匹配根据双方等级分逐步扩大可接受范围，同时确保一个账号在任何设备上都不能并发参与多盘正式棋局。

**Blocked by:** 04 — 自动匹配与对手就绪界面; 09 — Elo 定级、等级分结算与棋局历史.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 匹配从等级分差 ±100 开始，每等待 10 秒扩大 50 分，最多扩大到 ±500 分。
- [x] 达到 ±500 分上限后，用户仍可继续等待或自行取消，系统不会改选其他时间控制或匹配模式。
- [x] 评分范围和等待时长按所选时间控制独立计算，且不会跨时间控制配对。
- [x] 同一账号多设备连接时，同时最多只能进入一盘正式棋局，重复尝试会得到明确拒绝或恢复既有棋局。

