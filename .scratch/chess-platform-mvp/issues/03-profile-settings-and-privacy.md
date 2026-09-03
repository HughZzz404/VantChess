# 03 — 账号设置、头像与个人主页隐私

**What to build:** 已登录用户可以选择系统预设头像、查看自己的基础个人主页并在公开与私密之间切换；隐私规则能为未来的对局对手展示预留最小必要资料。

**Blocked by:** 02 — 邀请制注册、登录与规则确认.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 用户可以从系统预设集合选择头像，且不能上传自定义图片。
- [x] 用户可以查看自己的用户名、头像、主页可见性和当前等级分占位信息。
- [x] 用户可以将个人主页设为公开或私密，设置在重新登录后仍保持。
- [x] 私密资料访问会被拒绝，同时支持在对局中向对手提供用户名、头像和等级分所需的最小资料。

