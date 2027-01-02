# WebSocket 协议 v1

## 会话状态（第 2 周已实现）

`/ws/v1/session` 使用与 HTTP 相同的 Cookie、有效期和账号状态校验，同时检查同源。无效身份或来源在升级前拒绝。握手成功发送 `{"type":"session.active"}`。连接只接收服务端通知，客户端发送业务消息会被关闭。服务端每 3 秒复核一次会话，退出、改密、停用或过期后关闭连接，关闭码 4401。个人接口每次请求都独立鉴权，无需等待连接关闭。

## 对弈入口（第 5–6 周）

入口为 `/ws/v1/games/{game_id}`。房间创建、加入、准备和报告查询走 [HTTP](./api-design.md)。连接升级时校验来源、同域会话及棋手席位，行棋方身份由服务端确定。只有本局两名棋手可接收对局数据。

支持落子、校时、重连、悔棋、提和、开局中止、认输、离线裁决、盘面终局、超时及再战。首个事件为 `snapshot`，起始版本 0。每次请求、收到更新及空闲约 3 秒后均复核会话。无效会话和无权访问在升级前拒绝。已连接会话被撤销后以 4401 关闭。仅接受最多 2048 字符的 JSON 文本，格式错误返回 `INVALID_MESSAGE`，二进制或超长消息关闭连接。

## 消息与版本

首版使用 UTF-8 JSON 文本。客户端修改状态的命令携带唯一 `id`、`type`、`expected_version` 和 `data`。服务端发送 `type`、当前 `version`、服务器时间 `server_ms`、`data`，直接应答以 `reply_to` 关联原消息。时间均用毫秒，`server_ms` 为 Unix 时间。

下例展示 10+5 对局中白方第一步耗时 1.8 秒，响应仅列关键字段。版本与落子数分开。

```json
{"id":"27fefebb-a69b-427a-8b37-3c4f98b51c88","type":"move","expected_version":0,"data":{"uci":"e2e4"}}
```

```json
{"type":"move.accepted","version":1,"reply_to":"27fefebb-a69b-427a-8b37-3c4f98b51c88","server_ms":1800000001800,"data":{"ply":1,"san":"e4","uci":"e2e4","turn":"black","white_ms":603200,"black_ms":600000,"status":"playing"}}
```

```json
{"type":"error","version":1,"reply_to":"6c8c9afb-ebed-4edb-8d13-935fe7f81e01","server_ms":1800000002000,"data":{"code":"STALE_VERSION","sync_required":true}}
```

## 状态交互

`snapshot`、`move.accepted`、`takeback.changed`、`draw.changed`、`presence.changed` 和 `game.ended` 均带完整状态。除上例字段，还含 `game_id`、本人 `color`、按颜色索引的姓名 `players`、`time_control`、`initial_fen`、`fen`、有序 `moves`（每步含 uci、san）、`check`、`legal_moves`、`running_since_ms`、`result` 和 `termination`。双钟已折算到本次 server_ms，客户端只扣除其后的本地流逝时间。客户端以约 3 秒一次的 ping 校准，pong 返回 client_ms 和双钟。收发时差会使两端运行中的余时略有不同。收到终局着法后同一版本另发 game.ended，超时单发 game.ended。

落子 id 必须为 UUID，预期版本为非负整数。已成功提交的同一编号、棋手、版本及 UCI 重发时返回最新快照，变更其中任一参数返回 ID_CONFLICT。sync 可直接发送 `{"type":"sync"}`。悔棋、提和、中止、认输及离线裁决同样校验 UUID、席位、版本、类型和载荷。成功的命令重发只返回最新快照。即使原着法已撤回，消息编号也不能复用。落子、协商变更和终局每次成功提交只推进一个版本，在线变化、校时和再战不改变原局版本。

| 客户端命令 | 关键输入 | 服务端事件及处理 |
| --- | --- | --- |
| `sync` | last_version，可省略 | `snapshot` 全量状态；刚连入、重连和版本跳跃时均可请求 |
| `ping` | client_ms | `pong` 回送客户端时间并附服务器时间，无需推进版本 |
| `move` | uci，升变如 e7e8q | `move.accepted` 广播单步、轮到哪方、校准后的双钟和版本 |
| `rematch.offer`、`rematch.accept`、`rematch.decline`、`rematch.cancel` | 原局版本和 data.revision | `rematch.changed` 只携带再战状态，原局版本保持不变 |
| `draw.offer`、`draw.accept`、`draw.decline`、`draw.cancel` | 发起用空对象，响应带 offer_id | `draw.changed` 或 `game.ended`，校验申请仍然有效 |
| `takeback.offer` | 当前版本 | `takeback.changed` 返回 offer_id、回退目标和将撤着法 |
| `takeback.accept`、`takeback.decline`、`takeback.cancel` | offer_id | 同意后广播 `snapshot`，包含恢复后的主线和棋钟；拒绝或取消返回冷却信息 |
| `abort`、`resign` | 空对象 | 依开局条件选择中止或认输，成功后 `game.ended` |
| `leave` | 空对象 | 直接应答 `leaving` 后关闭该连接。仅最后一个连接明确离开时用 10 秒等待期 |
| `disconnect.claim` | result 取 win 或 draw，网页另传 offline_since_ms 标识本次离线 | 重新核验在线状态、等待期、行棋方与结果条件；满足才发送 `game.ended` |

### 申请与在线状态

进行中快照含 `presence.white` 和 `presence.black`，各含 `online`、`offline_since_ms`、`claim_at_ms`、`retry_at_ms`。后三项为可空的 Unix 毫秒时间，分别表示离线开始、等待期届满和再次申请悔棋的最早时刻。`takeback_allowed` 表示双方偏好均允许，偏好变化可通过 `pong` 或 `presence.changed` 更新。同版本的在线通知不确认待处理命令，也不打断拖动。

`draw`、`takeback` 无申请时为 null，存在时均有 `offer_id` 和 `offered_by`。申请悔棋时固定 `target_ply`，`withdraw` 列出从目标往后的所有 UCI 和 SAN。以下为白方走出 Nf3、黑方应 Nc6 后，白方申请悔棋的快照片段。

```json
{"takeback":{"offer_id":"61c876c7-f3e1-4327-8cee-f10f2363d489","offered_by":"white","target_ply":2,"withdraw":[{"uci":"g1f3","san":"Nf3"},{"uci":"b8c6","san":"Nc6"}]},"draw":null}
```

只有发起人可取消，只有另一方能同意或拒绝。对手成功落子会拒绝收到的申请，申请人落子仍保留原回退点。悔棋成功会清空两类申请。申请和处理都要使用最新版本。`OFFER_PENDING`、`OFFER_EXPIRED`、`NOT_AUTHORIZED`、`TAKEBACK_DISABLED`、`TAKEBACK_COOLDOWN` 分别表示已有申请、编号失效、角色错误、偏好禁用及冷却中。

服务器发出 `presence.changed` 通知在线状态和等待期限。仅双方各走过一步、已轮到离线方且等待期已满时才开放裁决。服务端重新检查最后一个连接、离线起点（如有传入）、等待期、行棋方、棋钟和子力，资格不符返回 `CLAIM_UNAVAILABLE`。继续等待无需发命令。

### 终局

双方各走一步前允许 `abort`，`status=aborted`、`result=*`、`termination=abort`，无复盘和再战。之后允许 `resign`、提和和悔棋。过早操作返回 `OPENING_INCOMPLETE`，过晚中止返回 `ABORT_UNAVAILABLE`。完赛状态为 `finished`。`termination` 取 `checkmate`、`stalemate`、`insufficient_material`、`dead_position`、`threefold`、`fifty_moves`、`timeout`、`resign`、`agreement` 或 `disconnect`。

`game.ended` 包含最终版本、赛果、终局原因和双方余时，其后原棋局只读。终局着法与结果作为一次提交。客户端收到新一步的 `move.accepted` 时播放着法声。如果状态变为 finished，紧接着安排一次终局铃声。同版本的 `game.ended` 不再发声。超时直接收到 `game.ended`，仅从 playing 首次进入 finished 时响铃，即使消息带有上一手 SAN 也不重播该步。重连快照不补响。

## 再战邀请

仅原局两位棋手可操作。发送 UUID 编号、原局最终 `expected_version` 和最新的 `data.revision`。未完赛返回 `GAME_NOT_FINISHED`，版本错误返回 `STALE_VERSION`。再战命令按邀请修订号去重，旧修订、重复接受和无权代对方操作均返回当前状态。所有改变都在原棋局行锁内完成。

完赛后各类事件的 `data.rematch` 都能恢复邀请状态，初始为 `{"status":"idle","revision":0}`。发起后含 `offered_by`（原局颜色）、递增的 `revision`、`status` 和可空的 `next_game_id`。状态从 pending 变为 cancelled、declined、expired 或 accepted。服务端每次读取和处理命令时检查 60 秒期限，空闲连接约每 3 秒检查。仅 accepted 指向新局。收到 `rematch.changed` 时保留原盘面和棋钟，双方在线时进入新对局，再次打开旧地址可查看原局并进入再战。

## 状态恢复

当前快照字段见上文。服务端不向进行中的对局发送评估或推荐着法。以下约束同时适用于协商和离线裁决。

1. 同一棋局串行处理命令。先校验会话及席位，再核对落子编号。重复的落子命令返回原确认或最新快照，不能再次加秒。相同落子编号但不同载荷返回 `ID_CONFLICT`。
2. 新命令检查预期版本、终局、服务器时间、操作权限与棋规。失败返回 `STALE_VERSION`、`GAME_ENDED`、`NOT_YOUR_TURN`、`ILLEGAL_MOVE`、`OFFER_EXPIRED` 或 `CLAIM_UNAVAILABLE`。版本冲突的 `data.current` 附最新主线、局面和双钟，客户端收到 `sync_required` 后请求完整快照。
3. 事务提交后广播，连接失败不回滚已提交着法。客户端仅在确认后把着法加入正式主线。若缺版本，先同步再允许新操作。
4. 重连时清理客户端临时拖动和推测局面。已发未确认的命令先查快照，禁止换新编号自动再走一次。每约 3 秒心跳，客户端连续 10 秒无响应时重连，服务端连续 12 秒未收到消息时关闭连接（4000）。客户端收到浏览器断网事件即锁盘，网络恢复事件触发立即重连，异常关闭后按 400、800、1500 毫秒重试，此后间隔上限 1500 毫秒。以上间隔与离线等待期分别计算。
5. 悔棋始终按提出时的目标回退。撤销后的局面步数可以变小，版本必须增大。已终局的迟到申请一律不改变结果。

竞态用例以[对弈规则](./game-rules.md)和[验收方案](./acceptance.md)为准。
