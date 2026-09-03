# 02 — 邀请制注册、登录与规则确认

**What to build:** 受邀用户可以创建注册账号、确认服务条款和公平对战规则并登录；未登录或没有有效邀请资格的访问者不能进入自动匹配或实时对战。

**Blocked by:** 01 — 建立可运行的平台基础与测试闭环.

**Status:** completed

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [x] 持有有效邀请资格的用户可以使用全局唯一用户名和密码创建注册账号。
- [x] 注册流程要求用户确认服务条款和公平对战规则，并保存该确认结果。
- [x] 注册用户可以登录、在刷新后维持会话并主动退出；无效凭据会被安全拒绝。
- [x] 未登录、无效邀请或未完成规则确认的用户无法使用匹配和棋局实时能力。

