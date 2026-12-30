# WebSocket 协议 v1

## 会话状态（第 2 周已实现）

`/ws/v1/session` 使用与 HTTP 相同的 Cookie、有效期和账号状态校验，同时检查同源。无效身份或来源在升级前拒绝。握手成功发送 `{"type":"session.active"}`。连接只接收服务端通知，客户端发送业务消息会被关闭。服务端每 3 秒复核一次会话，退出、改密、停用或过期后关闭连接，关闭码 4401。个人接口每次请求都独立鉴权，无需等待连接关闭。

## 对弈入口（后续阶段）

入口为 `/ws/v1/games/{game_id}`。房间创建、加入、准备和报告查询走 [HTTP](./api-design.md)。连接升级时校验来源、同域会话及棋手席位，行棋方身份由服务端确定。只有本局两名棋手可接收对局数据。

## 消息与版本

首版使用 UTF-8 JSON 文本。客户端修改状态的命令携带唯一 `id`、`type`、`expected_version` 和 `data`。服务端发送 `type`、当前 `version`、服务器时间 `server_ms`、`data`，直接应答以 `reply_to` 关联原消息。时间均用毫秒，`server_ms` 为 Unix 时间。

下例展示 10+5 对局中白方第一步耗时 1.8 秒。示例版本表示服务端状态版本，与落子数分开。

```json
{"id":"27fefebb-a69b-427a-8b37-3c4f98b51c88","type":"move","expected_version":4,"data":{"uci":"e2e4"}}
```

```json
{"type":"move.accepted","version":5,"reply_to":"27fefebb-a69b-427a-8b37-3c4f98b51c88","server_ms":1800000001800,"data":{"ply":1,"san":"e4","uci":"e2e4","turn":"black","white_ms":603200,"black_ms":600000,"status":"playing"}}
```

```json
{"type":"error","version":5,"reply_to":"6c8c9afb-ebed-4edb-8d13-935fe7f81e01","server_ms":1800000002000,"data":{"code":"STALE_VERSION","sync_required":true}}
```

## 状态交互

| 客户端命令 | 关键输入 | 服务端事件及处理 |
| --- | --- | --- |
| `sync` | last_version，可省略 | `snapshot` 全量状态；刚连入、重连和版本跳跃时均可请求 |
| `ping` | client_ms | `pong` 回送客户端时间并附服务器时间，无需推进版本 |
| `move` | uci，升变如 e7e8q | `move.accepted` 广播单步、轮到哪方、校准后的双钟和版本 |
| `draw.offer`、`draw.accept`、`draw.decline` | 接受或拒绝要带 offer_id | `draw.changed` 或 `game.ended`，校验申请仍然有效 |
| `takeback.offer` | 当前版本 | `takeback.changed` 返回 offer_id、回退目标和将撤着法 |
| `takeback.accept`、`takeback.decline`、`takeback.cancel` | offer_id | 同意后广播 `snapshot`，包含恢复后的主线和棋钟；拒绝或取消返回冷却信息 |
| `abort`、`resign` | 空对象 | 依开局条件选择中止或认输，成功后 `game.ended` |
| `leave` | 明确离开信号 | 断开后记录离线状态，保持棋钟运行；切换标签页本身不构成离开 |
| `disconnect.claim` | result 取 win 或 draw | 重新核验在线状态、等待期、行棋方与结果条件；满足才发送 `game.ended` |

服务器主动发出 `presence.changed` 通知在线状态和可裁决时间。继续等待无需发命令。`game.ended` 包含最终版本、赛果、终局原因和双方余时，其后重连只读。终局着法与结果作为一次提交，客户端按同版本的事件类型去重。

## 状态恢复

快照包含棋局标识、状态、版本、起始 FEN、当前 FEN、完整有效主线、行棋方、双钟与计时基准、席位在线状态、待答复申请、裁决资格以及可空的终局结果。服务端不向进行中的对局发送评估或推荐着法。

1. 同一棋局串行处理命令。先校验会话及席位，再核对重复编号。重复的已处理命令返回原确认或最新快照，不能再次加秒。相同编号但不同载荷返回 `ID_CONFLICT`。
2. 新命令检查预期版本、终局、服务器时间、操作权限与棋规。失败返回 `STALE_VERSION`、`GAME_ENDED`、`NOT_YOUR_TURN`、`ILLEGAL_MOVE`、`OFFER_EXPIRED` 或 `CLAIM_UNAVAILABLE`。版本冲突触发同步。
3. 事务提交后广播，连接失败不回滚已提交着法。客户端仅在确认后把着法加入正式主线。若缺版本，先同步再允许新操作。
4. 重连时清理客户端临时拖动和推测局面。已发未确认的命令先查快照，禁止换新编号自动再走一次。心跳间隔、失联判定和重试间隔在网络实验中调整，与离线裁决的 10、60、120 秒计时分别处理。
5. 悔棋始终按提出时的目标回退。撤销后的局面步数可以变小，版本必须增大。已终局的迟到申请一律不改变结果。

竞态用例以[对弈规则](./game-rules.md)和[验收方案](./acceptance.md)为准。
