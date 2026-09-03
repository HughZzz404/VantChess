# 12 — 个人主页、完整历史与隐私展示

**What to build:** 用户可以通过个人主页查看长期竞技档案与最近棋局，平台按公开/私密规则控制访问，同时不影响当前对局所需的最小身份透明性。

**Blocked by:** 03 — 账号设置、头像与个人主页隐私; 09 — Elo 定级、等级分结算与棋局历史.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 用户可浏览自己的完整棋局历史，包含可复盘棋谱与每盘已结算的竞技信息。
- [x] 公开主页展示头像、用户名、当前等级分、胜负和棋局数量与最近棋局。
- [x] 私密主页拒绝完整档案访问，但当前对手仍可看到对局必需的用户名、头像和等级分。
- [x] 主页和历史展示在用户的等级分结算后及时反映一致的数据。


