# 15 — 账号恢复、身份维护与删除匿名化

**What to build:** 用户可自愿绑定邮箱以恢复密码、在受限频率内维护用户名，并在删除账号时匿名化身份展示而保留棋局数据的一致性。

**Blocked by:** 02 — 邀请制注册、登录与规则确认; 03 — 账号设置、头像与个人主页隐私; 09 — Elo 定级、等级分结算与棋局历史; 12 — 个人主页、完整历史与隐私展示.

**Status:** ready-for-agent

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [ ] 用户可以绑定或更新用于密码恢复的邮箱；未绑定邮箱的用户会被明确提示恢复风险。
- [ ] 用户名每 30 天最多修改一次，重复修改会被拒绝且不改变既有棋局的账号归属。
- [ ] 用户可以请求删除账号，删除完成后公开展示和对手历史中的身份会匿名化。
- [ ] 匿名化不会破坏既有棋谱、对手历史、终局结果或等级分审计的一致性。

