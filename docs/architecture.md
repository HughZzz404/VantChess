# 系统架构与部署

第六轮确认的首版设计。系统面向单人开发和小规模并发，本地使用 Docker Compose 部署。[第 1 周](./development.md)已运行 Web、API、迁移、PostgreSQL 与 Redis，工作进程和引擎在后续阶段接入。本文描述首版目标架构，实际性能按[验收方案](./acceptance.md)验证。

联调时配合[字段与关系](./database-design.md)、[HTTP 接口](./api-design.md)、[实时协议](./websocket-protocol.md)和[测试计划](./test-plan.md)使用。

## Q34、Q36 组件与职责

采用前后端分离和模块化单体后端。FastAPI 处理对弈和业务请求，Celery 工作进程独立运行引擎分析。两者共用业务代码及数据模型。

```mermaid
flowchart LR
    Browser["浏览器"] --> Gateway["Nginx"]
    Gateway -->|静态资源| Web["Vue 3 前端"]
    Gateway -->|HTTP 与 WebSocket| API["FastAPI 业务服务"]
    API -->|业务数据与任务记录| DB[("PostgreSQL")]
    API -->|在线状态、缓存与任务投递| Cache[("Redis")]
    Cache -->|分析任务| Worker["Celery 工作进程"]
    Worker <-->|UCI| Engine["Stockfish"]
    Worker -->|任务进度与分析报告| DB
```

| 范围 | 技术与用途 |
| --- | --- |
| 浏览器应用 | Vue 3、TypeScript、Vite，Element Plus 提供界面组件，Pinia 管理状态，Vue Router 管理页面路由 |
| 对弈与数据展示 | Chessground 提供棋盘交互，ECharts 展示复盘曲线和玩家统计 |
| 通信 | Axios 调用 HTTP 接口，WebSocket 同步对弈状态，Nginx 提供同域入口 |
| 业务服务 | Python、FastAPI、Pydantic，按用户、对弈、棋谱、分析、统计和训练划分模块 |
| 棋局处理 | python-chess 校验着法、读写 PGN，并在分析进程中与 Stockfish 通信 |
| 数据与后台任务 | PostgreSQL、SQLAlchemy、Alembic，Redis 承担缓存和队列职责，Celery 执行任务 |
| 测试 | Pytest 验证规则和接口，Vitest 验证前端逻辑，Playwright 验证双人对弈和复盘流程 |

第 3 周的[棋盘接口](./api-design.md#第-3-周棋盘与回放)是无状态校验。Vue 页内保留主线和单步索引，FastAPI 通过 python-chess 逐步推演。练习不依赖棋局表和对弈 WebSocket。

第 5 周使用单个 API 进程。准备前后通过 HTTP 读取房间，开局后使用 WebSocket。PostgreSQL 行锁串行化房间和棋局的状态更新。事务提交后，同进程内的连接收到唤醒信号，各自复核会话和席位并重读已提交状态。空闲时也检查版本。API 定时检查到期棋局，重启后继续按持久化基准判断。此阶段无需 Redis 保存对局副本，后文的缓存和跨进程广播属于后续扩展。

第 6 周仍限单个 API 进程。每盘棋有独立的连接集合，在棋局行锁内登记和移除已认证的连接，裁决也在同一把锁内重查。最后一个连接离开才记录离线。重启后保留已记录的等待起点，之前仍显示在线但没有连接的席位从重新检测时按普通掉线计时。已提交的申请、版本、棋钟和终局都由 PostgreSQL 恢复。关闭服务时先等待正在执行的棋钟结算结束，再释放数据库连接池。

### 本地部署与故障边界

1. Compose 管理 PostgreSQL、Redis、FastAPI、Celery 工作进程和 Nginx。前端构建产物由 Nginx 提供，业务服务与工作进程共用后端依赖版本，Stockfish 放在负责分析的运行环境中。
2. 数据库与队列就绪后执行一次 Alembic 升级，再启动 API 和工作进程。只向浏览器暴露统一入口，HTTP 使用 `/api/v1`，WebSocket 使用 `/ws/v1`。同一局域网内的电脑和手机使用相同服务地址。
3. 首轮联调可用单个 API 进程管理连接。若增加进程，需要显式处理跨进程广播与重连同步，见 [FastAPI 连接管理说明](https://fastapi.tiangolo.com/advanced/websockets/#handling-disconnections-and-multiple-clients)。进程内连接列表不承担棋局存储。
4. 工作进程失效时保留待分析任务，恢复后核对进度再调度。数据库暂时不可写时不确认新着法，恢复后按服务端状态同步。消息通知丢失可以通过重新读取任务与棋局恢复。

## Q35 程序许可与交付

按[许可决策](./adr/0005-gpl-distribution.md)，自主开发的程序采用 GPL-3.0。开发阶段可保持私有仓库。交付时按实际提供的组件核对源码、许可证、版本和构建说明。

- 前端锁定 [@lichess-org/chessground 10.1.1](../frontend/package-lock.json)，使用随包的棋盘样式与 Cburnett 棋子。Lichess Team 在 [Chessground 许可说明](https://github.com/lichess-org/chessground#license)中列出组合程序的许可与源码提供要求。向用户交付网页前端时提供对应源码和许可文件。
- 后端锁定 [python-chess 1.999 与 chess 1.11.2](../backend/uv.lock)。Niklas Fiekas 的 [python-chess](https://github.com/niklasf/python-chess#license) 使用 GPL-3.0 或后续版本。交付包含该依赖的后端时保留相关许可信息。
- 文件上传使用 [python-multipart 0.0.37](../backend/uv.lock)，随包许可为 Apache-2.0，分发时保留其许可与声明。
- 分发 [Stockfish](https://github.com/official-stockfish/Stockfish#terms-of-use) 二进制或含引擎的镜像时，附上许可证和可构建该版本的完整对应源码或符合许可要求的获取途径。
- 论文、个人棋谱、数据库备份和部署密钥与程序源码分开管理。

## Q37 持久化与恢复

| 数据 | PostgreSQL | Redis |
| --- | --- | --- |
| 账号、权限、偏好、房间、棋谱、分析报告、训练记录 | 持久保存 | 无需依赖缓存读取原始记录 |
| 进行中的棋局与棋钟 | 保存当前局面、主线、版本、行棋方、双方余时和本次计时起点 | 缓存最新已提交状态 |
| 在线状态、请求频率限制 | 不承担实时计数 | 维护短期状态 |
| 导入预览 | 仅确认时写入选中棋谱和幂等回执 | 按会话及当前身份隔离 30 分钟的批次，缓存失效后需重新预览 |
| 分析任务 | 保存任务配置、状态、进度与结果关联 | 传递待执行任务 |

Redis 重启后，服务端从已提交数据恢复对弈，根据计时起点重算行棋方余时。恢复期间不得把缓存缺失当作棋手主动离开。核对数据库中未完成的分析任务，重新调度丢失的任务，避免重复生成报告。

## Q38 对弈消息的一致性

1. 服务端验证会话、房间席位和棋手身份。客户端提交棋局、消息编号、预期版本和着法。
2. 在同一盘棋内按顺序处理状态变更。重复消息返回已处理结果，不重复落子或发放加秒。版本过期时返回最新状态，要求客户端同步。
3. 按服务端时间核对超时、棋局状态、当前行棋方和着法合法性。对局进行中禁止对当前棋局发起分析。
4. 在一次数据库事务中保存着法、双方棋钟、局面、结果和新版本。提交成功后唤醒双方连接读取新状态。事务失败时不能发出落子成功通知。
5. 心跳用于检测断线，客户端自动重连后获取完整状态。遗漏消息或版本跳跃时重新同步。悔棋可以减少主线步数，但棋局版本继续增加，避免旧请求在新局面生效。

若白方落子成功后恰好断网，重发同一请求不得产生第二步，也不能重复加秒。若对手已应手，重连应恢复最新局面。断线裁决、悔棋计时及终局条件见[对弈规则](./game-rules.md)。

## Q40 登录与权限

第 2 周已接入 PostgreSQL 登录会话和只读管理列表。HTTP 与 `/ws/v1/session` 共用身份校验，WebSocket 通知浏览器会话被撤销。账号状态调整和任务管理按第 12 周交付。

服务端维护 Session，浏览器通过 HttpOnly Cookie 携带会话标识。首版提供注册、登录、退出、修改密码、个人资料管理和管理员权限控制。HTTP 与 WebSocket 使用同一身份，服务端再按请求核对棋局访问权。退出后旧会话不再具有操作权限。第三方登录留作扩展。

游客只能体验限次临时分析。管理员可管理用户和查看运行状况、任务状态。共享同一份引擎分析结果不改变棋谱归属，也不授予访问另一位棋手个人建议的权限。
