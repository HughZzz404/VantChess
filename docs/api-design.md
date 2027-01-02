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

## 第 2 周账号与权限

浏览器先请求 `GET /session`，保留 Cookie，并将响应字段 `csrf_token` 写入后续写请求的 `X-CSRF-Token` 请求头。服务端要求 `Origin` 与入口的协议、主机和端口一致。令牌或来源错误返回 403 和 `CSRF_FAILED`。登录后使用新的令牌，退出和改密后重新初始化。账号响应使用 `Cache-Control: no-store`。

Cookie 名为 `vc_session`，设置 HttpOnly、SameSite=Lax、Path=/，HTTPS 下加 Secure。游客 Cookie 用于写请求校验、区分注册重试、隔离临时预览及计数。登录时生成新的随机值，服务端只保存摘要，固定有效期为 7 天。每次访问个人或管理资源时检查账号状态。资料字段为 `id`、`username`、`display_name`、`role`。

| 方法与路径 | 输入及权限 | 成功结果 |
| --- | --- | --- |
| GET `/session` | 公开 | 200，`user` 为个人资料或 null，另返回 `csrf_token` |
| POST `/users` | 游客，`username` 和 `password` | 201，返回资料，初始显示名与用户名相同。页面随后单独登录 |
| POST `/session` | `username`、`password` | 201，设置 Cookie，返回资料与新令牌。凭据错误或账号停用统一返回 401 |
| DELETE `/session` | 当前登录 | 204，仅撤销当前会话 |
| GET / PATCH `/me` | 本人，更新仅接受 `display_name` | 200，个人资料与角色 |
| PUT `/me/password` | `old_password`、`new_password` | 204，撤销该账号全部会话。原密码错误返回 403，新旧相同返回 422 |
| GET / PATCH `/me/preferences` | `theme` 为 dark 或 light，`allow_takeback`、`board_flipped` 为布尔值。更新至少一项 | 200，完整偏好 |
| GET `/admin/users` | 管理员，可选 UUID 游标和 1–100 的 `limit`，默认 20 | 200，按 ID 升序返回资料与 `status`。游客 401，普通账号 403 |

用户名去除首尾空白后为 2–32 个字母、数字、下划线或短横线，支持中文，登录和查重按数据库小写比较。显示名去除首尾空白后为 1–32 个字符，排除控制字符等 Unicode C 类字符。密码保留空格，长度 8–128 个字符。注册可附 `Idempotency-Key`（1–128 个字符），同一游客在账号首次登录前以相同键及相同参数重试返回原资料。键冲突、用户名被占用或已登录时注册均返回 409。

## 第 3 周棋盘与回放

`POST /board/replay` 向游客和登录用户开放。先通过 `GET /session` 取得 Cookie 和令牌，要求同源和 `X-CSRF-Token`。仅计算本次请求的练习主线，不创建房间、更新棋局或保存历史。相同输入可安全重试。

```json
{"moves":["e2e4","a7a6","e4e5","d7d5","e5d6"]}
```

- `moves` 必填，按顺序提交 0–512 个标准 UCI 着法。短易位用 `e1g1`，升变带 `q/r/b/n`。可选 `initial_fen` 为六字段标准 FEN，默认标准开局。服务端检查格式和局面有效性，无法从起始 FEN 推断更早的重复历史。
- 200 返回有序数组，长度为着法数加一。每个节点包含 `ply`、`fen`、`turn`（white 或 black）、`check`、`uci`、`san`、`legal_moves`、`result`、`termination`。第 0 项为起点，着法两字段为 null。后续节点为落子后局面，上例第 5 步为 `exd6`，轮黑方。FEN 保留兵走两格后的目标格，重复判定仅考虑合法的吃过路兵机会。
- 未结束时结果为 `*`、原因为 null。终局结果为 `1-0`、`0-1` 或 `1/2-1/2`，原因为 `checkmate`、`stalemate`、`insufficient_material`、`dead_position`、`threefold` 或 `fifty_moves`，可走列表为空。
- 403 表示来源或令牌错误。422 包括参数错误、起点错误 `INVALID_FEN`，以及 `NOT_YOUR_TURN`、`ILLEGAL_MOVE`、`GAME_ENDED`。后三者以 `details.ply` 标记第一步被拒的着法，从 1 起算。错误响应不回显整条主线。

## 第 5 周邀请房间

以下接口只向登录用户开放，写请求沿用同源、Cookie 和防跨站令牌校验。房间详情含 `id`、`code`、`invite_url`、本人的 `color`、`time_control`、`white`、`black` 和可空的 `game_id`。席位为空或含 `name` 和 `ready`。房间号、邀请和席位详情仅供成员使用。

| 方法与路径 | 输入及权限 | 成功结果 |
| --- | --- | --- |
| POST `/rooms` | 必传 1–128 字符的 `Idempotency-Key`。请求体可用 `{}`，默认 white 和 10+0。可指定 `color` 为 white 或 black，`time_control` 为 3+0、5+0、10+0、10+5、15+10 之一 | 201 返回房间详情。同账号同键同参数重试返回同一房间，参数变化或房间已关闭、已转交返回 409 |
| POST `/rooms/join` | `{"code":"ABCDEFGH"}` 或 `{"invite":"…"}` 二选一 | 200 返回详情。受邀者重复加入返回原席位。房主加入自己房间、第三人加入满员房间均返回 409 |
| GET `/rooms` | 当前用户 | 返回最近更新的 20 个待开局或进行中的本人房间数组，每项含 `id`、`code`、`time_control`、`game_id` |
| GET `/rooms/{id}` | 房间成员 | 详情。非成员和已关闭房间返回 404 |
| PUT `/rooms/{id}/ready` | `{"ready":true}` 准备，false 取消 | 满两席后可操作。最后一人准备即开局，重复准备返回相同 game_id。缺席位或开局后取消返回 409 |
| DELETE `/rooms/{id}/seat` | 开局前的成员 | 204。剩余棋手保留原色并成为房主，清空准备状态。空房关闭，开局后离席返回 409 |

房间号为 8 位字母数字，忽略大小写。邀请地址为相对路径 `/play#invite=…`，前端使用当前入口补全。片段中的 64 位十六进制字符串仅在确认加入时放入请求体。收到 game_id 后连接[对弈 WebSocket](./websocket-protocol.md)。

## 第 4 周棋谱管理

| 方法与路径 | 输入及权限 | 成功结果 |
| --- | --- | --- |
| POST `/imports/preview` | 游客或已登录。JSON 的 `pgn`、`initial_fen` 至少一项，或 multipart 的 `file` 及可选 `initial_fen` | 200，`batch_id` 和 `items`，可在 30 分钟内确认或临时回放 |
| GET `/imports/{batch_id}/{number}` | 当前预览会话，盘号从 1 开始 | 200，只读回放节点数组。过期、无效盘、跨会话或已撤销的登录预览返回 404 |
| POST `/imports/{batch_id}/confirm` | 登录，必传 1–128 字符的 `Idempotency-Key`，逐盘提交归属 | 201，`items` 逐项返回 `number`、`status` 和 `game_id`。新保存为 saved，重复为 duplicate 并指向已有记录，无效为 invalid 且 ID 为空 |
| GET `/games` | 本人，可传 `side`、`result`、`time_control`、`source`、`from`、`to`、`cursor`、`limit` | 200，按保存时间倒序。默认 20 盘，最多 100 盘。日期范围含首尾，按对弈日期过滤，日期未知时不进入限定日期的列表 |
| GET `/games/{id}` | 本人 | 200，棋手、赛事、赛果、归属、`counts_for_record`、`initial_fen` 和 `positions`。有效报告入口目前为空 |
| GET `/games/{id}/pgn` | 本人 | 200，UTF-8 的 `application/x-chess-pgn` 文件。详情、游标和导出对他人的棋局均返回 404 |

第 5 周起，列表、详情和导出同时覆盖个人导入和本人参加的已完赛平台对局。平台记录 `source=platform`，`side` 按本人席位确定，`imported_at` 字段用于表示完赛保存时间，时限使用 10+5 等分钟加秒写法。PGN 的 TimeControl 按秒输出，如 600+5。第 6 周起列表和详情均含 `termination`，平台完赛原因取值见[实时协议](./websocket-protocol.md#终局)，导入记录为空。平台仅返回最终保留的主线。进行中及已中止的对局不进此列表，详情和导出返回 404。

预览和确认都需要同源和 `X-CSRF-Token`。登录会切换会话，登录前的游客预览需要重新校验。自定义起点的预览请求如下。

```json
{"initial_fen":"4k3/8/8/8/8/8/4P3/4K3 b - - 0 17","pgn":"17... Kd7 18. e4 *"}
```

- 每盘返回 `number`、`event`、`white`、`black`、`result`、`initial_fen` 和主线 UCI 数组 `moves`。状态为 ready、duplicate 或 invalid。重复项含批内首盘号 `duplicate_of` 或本人的已有 `game_id`。无效项含 `error.line`（原文行号）、可空的 `error.ply`（单步）及 `error.message`，两种位置均从 1 开始。
- 文件和文本采用 UTF-8，棋谱上限 512 KiB，每次最多 50 盘，每盘最多 512 步。超出大小返回 413，空内容、编码或批量数量错误返回 422。游客每会话每小时默认可校验 10 次，超限返回 429。
- 回放节点沿用练习接口的位置字段，首项是起点，`legal_moves` 为空。只读回放保留外部主线，不套用练习自动判和。最终赛果读取棋谱顶层 `result`，未知为 `*`。

确认请求示例

```json
{"items":[{"number":1,"side":"black"},{"number":4,"side":"study"}]}
```

盘号不得重复或越界，归属为 white、black、study。同一用户使用相同幂等键和相同批次、参数重试，返回首次回执。同键不同参数返回 409。确认时重新查重，不会覆盖已有归属。

## 后续分析接口

| 方法与路径 | 输入及权限 | 成功结果 |
| --- | --- | --- |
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
| PATCH `/admin/users/{id}` | 管理员调整账号状态，查询接口见第 2 周 |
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
