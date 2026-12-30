# Mission: 在毕业答辩中讲清 VantChess 的登录与权限

## Why
能自己读懂第 2 周的 Vue 与 FastAPI 代码，在答辩现场沿一条真实请求讲清登录状态如何恢复、谁决定后台访问权限，并指向相应测试。

## Success looks like
- 合上讲义，用一分钟解释注册、登录、刷新、退出时浏览器和 PostgreSQL 各保留什么。
- 从 signIn、restore 找到对应接口，指出服务端检查会话、撤销会话和核验角色的代码。
- 针对同一个后台接口，预测三种身份的返回结果，并用仓库里的测试断言解释。

## Constraints
- 已了解 GET、POST。先补齐 Cookie 与 Session 的区别，使用中文讲解和本项目函数名。

## Out of scope
- 本轮聚焦第 2 周现有账号代码的阅读和口头解释。
