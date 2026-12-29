# HTTP 接口设计

统一前缀 `/api/v1`。以下是首版约定。身份来自同域 Session，用户资源由服务端按会话限定可见范围。标识符为 UUID，时间为带时区的 ISO 8601，着法坐标为 UCI，展示用 SAN。除文件上传和 PGN 导出外均为 JSON。

## 第 1 周已实现

| 公开 GET 请求 | 响应 |
| --- | --- |
| `/api/v1/health/live` | 200 和 `{"status":"ok"}`，只检查进程能否响应 |
| `/api/v1/health` | 数据库版本等于 Alembic 当前 head 且 Redis PING 成功时返回 200。任一失败返回 503，分别标记两项状态 |
| `/api/v1/openapi.json`、`/api/v1/docs` | 实际已注册路由的 OpenAPI 规范和 Swagger UI |

API 为每次请求生成 UUID，写入 `X-Request-ID` 响应头。错误体的 `request_id` 与之相同。参数校验失败只返回字段路径，不回传输入值。未知路由、方法不允许、参数错误和服务内部异常分别使用 404、405、422 和 500。

就绪检查成功示例

```json
{"status":"ok","checks":{"postgres":"ok","redis":"ok"}}
```

Redis 故障时的 503 示例

```json
{"code":"SERVICE_UNAVAILABLE","message":"部分服务暂不可用","request_id":"a7cd1438-f36b-4940-a9dd-e52fd63c4aae","details":{"checks":{"postgres":"ok","redis":"error"}}}
```

下列业务接口按[开发计划](./development-plan.md)逐周开放。

## 请求约定

- 资源查询返回 200，创建返回 201，接受异步任务返回 202，无内容成功返回 204。列表返回 `items` 和可空 `next_cursor`，请求携带 `cursor` 和 `limit`。
- 未登录 401，无权限 403，不存在或不可见的私人资源 404，版本或状态冲突 409，输入错误 422，额度耗尽 429。错误统一含 `code`、中文 `message`、`request_id` 和可选 `details`。
- 写请求校验会话与来源，使用防跨站请求令牌。重复提交创建、导入确认和分析时使用 `Idempotency-Key`，仅在同一调用方和操作内复用；同键不同参数返回 409。
- 列表和图表共用 `side`、`time_control`、`source`、`from`、`to`。画像 `window` 取 10、20、50 或 all，默认 20。筛选后再取窗口。

## 账号与房间

| 方法与路径 | 输入及权限 | 成功结果 |
| --- | --- | --- |
| POST `/users` | 游客，用户名和密码 | 用户资料，不回传密码字段 |
| POST `/session`、DELETE `/session` | 登录凭据或当前会话 | 登录设置 HttpOnly Cookie，退出撤销会话并结束相关实时连接 |
| GET / PATCH `/me` | 本人，可修改显示名 | 当前个人资料及角色 |
| PUT `/me/password` | 旧密码、新密码 | 204 |
| GET / PATCH `/me/preferences` | 主题、悔棋偏好、棋盘方向 | 保存后的偏好 |
| POST `/rooms` | 登录，颜色和时限 | 房间标识、房间号和邀请链接 |
| POST `/rooms/join` | 登录，房间号或邀请码二选一 | 房间及所在席位，满员或试图同时执双方返回 409 |
| GET `/rooms/{id}` | 房间成员 | 席位、准备状态、时限和已生成的棋局标识 |
| PUT `/rooms/{id}/ready` | 本人准备标记 | 双方准备后返回同一 game_id，等待方再次查询即可进入 |
| DELETE `/rooms/{id}/seat` | 开局前的成员 | 释放席位或结束空房间，开局后按对局规则处理 |

## 棋谱与分析

| 方法与路径 | 输入及权限 | 成功结果 |
| --- | --- | --- |
| POST `/imports/preview` | PGN 文本或 multipart 文件，允许游客 | 临时 batch_id，逐盘返回序号、双方、结果、重复提示和出错位置 |
| POST `/imports/{batch_id}/confirm` | 登录，选择有效序号及各盘 white、black、study 归属 | 每盘的 game_id 或跳过原因，不静默覆盖既有记录 |
| GET `/games`、GET `/games/{id}` | 本人可见棋谱 | 列表或起始局面、双方、主线、结果及有效报告入口 |
| GET `/games/{id}/pgn` | 可见的已结束或导入棋局 | 标准主线 PGN 文件，保留结果未知标记 |
| POST `/games/{id}/analyses` | 有权限且非平台进行中棋局，mode 为 quick 或 deep | 202 返回 task_id，已有同配置结果时 200 返回 analysis_id |
| POST `/guest/analyses` | 临时批次及盘序号，游客限次 | 只绑定当前临时会话的任务 |
| GET `/tasks/{id}`、POST `/tasks/{id}/cancel` | 有访问权限的请求者 | 状态、已处理步数、总步数、失败原因或结果入口；终态不可重复取消 |
| GET `/games/{id}/analyses` | 棋谱可见者 | 报告版本列表及 effective_analysis_id |
| GET `/analyses/{id}` | 有权限的棋手或对应临时会话 | 双方汇总、逐步评估、WDL、候选线、质量等级、标签和冲突标记 |

批量分析按选中棋局逐盘提交并显示独立进度。用户取消操作只作用于自己有权取消的任务，不能删除已供他人使用的完整报告。

## 数据、训练与后台

| 方法与路径 | 权限与行为 |
| --- | --- |
| GET `/me/statistics` | 返回战绩、画像、趋势、各项分母及样本不足状态。战绩与画像使用不同纳入规则 |
| GET `/me/suggestions` | 返回证据、练习建议及可跳转的 game_id 和 ply |
| GET `/me/mistakes` | 支持按 tag、收录来源及游标筛选 |
| PUT / DELETE `/me/mistakes/{move_id}/bookmark` | 设定或取消手动收藏，保留独立的自动收录状态 |
| GET `/admin/users`、PATCH `/admin/users/{id}` | 管理员查询和调整账号状态 |
| GET `/admin/tasks`、GET `/admin/status` | 管理员查看队列、失败码、服务运行与最近更新时间 |

## 快速分析示例

`POST /api/v1/games/{id}/analyses` 的请求体如下。

```json
{"mode":"quick"}
```

返回 202 时可以离开页面，重新打开后查询任务。

```json
{"task_id":"2d76c8e1-04cb-4527-9b08-400f94504dd6","status":"queued","done":0,"total":80}
```

平台实时对局请求分析时返回 409，不能通过复用结果绕开对局状态校验。

```json
{"code":"GAME_IN_PROGRESS","message":"对局结束后可进行分析","request_id":"req-example-01"}
```

行棋、断线与裁决使用[实时协议](./websocket-protocol.md)。任务状态取 queued、running、completed、failed 或 cancelled。
