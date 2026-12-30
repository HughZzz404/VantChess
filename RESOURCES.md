# VantChess 账号与权限 Resources

## Knowledge

- [第 2 周接口约定](docs/api-design.md#第-2-周账号与权限) · [服务端](backend/app/accounts.py) · [前端状态](frontend/src/stores/account.ts)
  确认注册和登录分别执行什么操作，以及浏览器刷新后请求哪个接口。项目中的路径、错误码与会话有效期以此为准。
- [账号接口测试](backend/tests/test_accounts.py) · [浏览器用例](frontend/e2e/accounts.spec.ts) · [已有验收记录](docs/week-2.md)
  区分页面展示的结果和后端实际允许的操作。找证据时从测试名和断言读起。
- [MDN 中文 · HTTP Cookie](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Guides/Cookies) · [IETF RFC 6265 §3.1](https://www.rfc-editor.org/rfc/rfc6265.html#section-3.1)
  用 MDN 入门，再对照规范中的一发一回，分辨 Set-Cookie、Cookie 与 HttpOnly。
- [OWASP · Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
  看登录时更新会话标识、退出时服务端撤销会话的原因。具体存储方式对照本项目的 LoginSession 模型。
- [FastAPI 中文文档 · 依赖项](https://fastapi.tiangolo.com/zh/tutorial/dependencies/) · [RFC 9110 §15.5](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.5)
  读懂 Depends 如何在处理请求前执行检查，区分 401 和 403 的 HTTP 语义。
- [OWASP · CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)
  理解写请求为何需要额外校验。对照前端 headers() 与后端 check_write()，区分会话 Cookie 和请求头。

## Wisdom (Communities)

- [FastAPI 官方讨论区](https://github.com/fastapi/fastapi/discussions)
  遇到依赖调用顺序或测试隔离的问题时，带最小示例和预期状态码查找类似讨论。示例只使用虚构账号，不贴密码、Cookie、令牌或个人数据。
