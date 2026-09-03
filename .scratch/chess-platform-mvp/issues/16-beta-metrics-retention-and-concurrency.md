# 16 — 公测运营指标、日志留存与并发验证

**What to build:** 为邀请制公测提供可用的产品指标、有限日志留存和约 100 个并发对局的验证，确保平台能衡量正式棋局完成率并在小范围真实使用中保持一致性。

**Blocked by:** 07 — 时间控制、服务器棋钟与超时; 09 — Elo 定级、等级分结算与棋局历史; 10 — 评分接近度匹配与单盘约束; 11 — 断线重连、断线裁决与系统中断; 14 — 举报、异常限制与申诉.

**Status:** ready-for-agent

**Visual direction:** Any user-facing interface delivered by this ticket must follow the Art Deco rules in `docs/design/art-direction.md` and ADR-0004; competitive information, accessible contrast, focus states, responsive behavior, and reduced-motion support take precedence over decoration.

- [ ] 平台记录并可查看匹配成功后的正式棋局完成率，以及匹配耗时、断线重连成功率和再次匹配比例。
- [ ] 与举报或申诉相关的设备、连接和风控日志在案件结束后额外保留 90 天；普通数据不会被无限期保留为风控日志。
- [ ] 自动化并发验证覆盖约 100 个并发对局，确认匹配、棋局隔离、权威棋钟和终局等级分结算保持一致。
- [ ] 公测运行中出现的系统中断、限制和关键实时错误可被运营者关联到必要审计信息，而不暴露用户私密主页数据。

