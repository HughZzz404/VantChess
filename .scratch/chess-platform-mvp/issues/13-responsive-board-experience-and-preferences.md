# 13 — 棋盘体验设置与响应式浏览器适配

**What to build:** PC 与手机浏览器用户都能顺畅完成匹配、走棋、查看结果和历史；用户可以使用不影响竞技裁决的视觉与听觉偏好设置。

**Blocked by:** 05 — 服务端权威的标准国际象棋对局; 07 — 时间控制、服务器棋钟与超时; 08 — 标准终局、和棋与结果页; 12 — 个人主页、完整历史与隐私展示.

**Status:** ready-for-agent

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [ ] PC 与手机浏览器均能完成登录、选择时间控制、匹配、点击/拖拽走子、升变、结果查看、PGN 复制、历史和个人主页访问。
- [ ] 用户可以开关棋局提示、音效和短落子动画，并选择默认主题或少量内置棋盘配色。
- [ ] 用户偏好会在重新登录后保留，且不会改变服务端棋钟、走法、结果或对手视图。
- [ ] 断线、等待对手和开局准备状态在不同屏幕尺寸下仍清楚展示连接状态、剩余时间与棋钟信息。

