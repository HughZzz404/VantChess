# 数据库详细设计

PostgreSQL 首版逻辑设计，落实[核心业务表与报告规则](./data-model.md)。第 1 周的[初始迁移](../backend/migrations/versions/0001_accounts.py)已创建 `users` 和 `user_preferences`，其余业务表随模块新增迁移。主键统一为 `id uuid`，每表带 `created_at timestamptz`，可更改记录带 `updated_at timestamptz`。`?` 表示可空，关联 ID 使用 UUID。

第 1 周使用 `lower(btrim(username))` 唯一索引，去掉首尾空格后用户名不得为空。账号默认角色为 user、状态为 active。偏好默认为深色、棋盘未翻转、允许接收悔棋申请。ORM 更新时刷新 `updated_at`。迁移不预置账号或示例棋谱。

第 2 周的[会话迁移](../backend/migrations/versions/0002_sessions.py)增加 `login_sessions` 和用户表可空唯一列 `registration_digest bytea`。注册时用 Argon2id 保存密码哈希。注册重试仅保存游客 Cookie 与幂等键组合的摘要，首次登录后清空。登录会话固定过期时间，撤销时直接删除，登录时清理过期行。降级到 `0001_accounts` 会结束登录，原账号和偏好保留。

## 关系图

```mermaid
erDiagram
  users ||--o| user_preferences : configures
  users ||--o{ login_sessions : signs_in
  users ||--o{ rooms : hosts
  rooms o|--o| games : starts
  games ||--|{ game_players : seats
  users o|--o{ game_players : plays
  users ||--o{ game_imports : imports
  games ||--o{ game_imports : records
  games ||--o{ moves : contains
  games ||--o{ analysis_tasks : requests
  games ||--o{ game_analyses : versions
  game_analyses o|--o{ analysis_tasks : resolves
  game_analyses ||--o{ move_analyses : includes
  moves ||--o{ move_analyses : evaluates
  move_analyses ||--o{ move_tags : describes
  users ||--o{ mistake_book : saves
  moves ||--o{ mistake_book : locates
  users ||--o{ training_suggestions : receives
  game_analyses o|--o{ training_suggestions : exemplifies
```

每份平台棋局只保存一组主线，双方便可各自查看。导入副本独立授权，相同走法可复用客观计算。若为另一份棋谱复用结果，按单步序号映射到目标棋局的着法，个人记录保持隔离。

## 账号与房间

| 表 | 主要字段 | 约束及索引 |
| --- | --- | --- |
| `users` | `username text`、`display_name text`、`password_hash text`、`role text`、`status text`、`last_login_at timestamptz?` | 规范化用户名唯一，角色为 user 或 admin，状态为 active 或 disabled |
| `user_preferences` | `user_id`、`allow_takeback bool`、`theme text`、`board_flipped bool` | 用户唯一，深浅主题取 dark 或 light |
| `login_sessions` | `user_id`、`token_digest bytea`、`expires_at timestamptz` | 摘要唯一，用户与到期时间各有索引，删除用户时级联删除会话 |
| `rooms` | `host_id`、`guest_id?`、`code text`、`invite_digest bytea`、`key_digest bytea`、`host_color text`、`initial_sec int`、`increment_sec int`、`host_ready bool`、`guest_ready bool`、`state text` | 房间号、邀请摘要、含创建者标识的请求键摘要各自唯一。两席不能同账号，时限只取五档，状态为 waiting、started 或 closed |

## 对局与导入

第 4 周的[棋谱迁移](../backend/migrations/versions/0003_imports.py)创建下表中的导入相关列。导入时 `source=import`，`status` 按赛果为 finished 或 unknown。完整 Date 按 UTC 当天零点记录，缺失或不完整时留空。棋手姓名按原标签保存，只绑定明确声明参赛的导入者。

第 5 周的[对弈迁移](../backend/migrations/versions/0004_play.py)增加房间、版本、棋钟、终局和消息去重字段。平台对局使用 `source=platform`，状态从 playing 变为 finished 或 aborted。行棋方由当前 FEN 给出，双钟存储计时基准时刻的毫秒数。降级仅在临时库复验，存在平台棋局时脚本拒绝回退。第 6 周的[裁决迁移](../backend/migrations/versions/0006_adjudication.py)新增以下字段和回执表。若已有协商或裁决回执，迁移拒绝降级。

- `games.takeback_offer` 和 `draw_offer` 保存申请编号与发起颜色，悔棋另存目标步数。无待处理申请时为空。
- `game_players` 按席位记录离线时间、是否明确离开、拒绝或取消次数（上限 10）和冷却截止时刻。重连清除离线标记，接受悔棋后双方冷却归零。
- `game_actions` 以 `(game_id, message_id)` 为主键，`(game_id, expected_version)` 唯一。保存成功的协商、中止、认输和裁决命令，记录颜色、类型及 JSON 参数。落子仍用 `moves` 回执，两个表在同一棋局行锁下交叉检查编号。

[再战迁移](../backend/migrations/versions/0005_rematch.py)新增 `rematches`。原局外键 `game_id` 为主键，`offered_by` 限白方或黑方，`revision` 随邀请状态递增，`expires_at` 存到期时刻。仅 `status=accepted` 时新局外键 `next_game_id` 非空且唯一。接受时在同一事务中创建新房间、棋局和参赛席位。回退会移除邀请记录及再战关联。

`game_imports` 另存 `headers jsonb`，保留原 PGN 的标签和原文。外部单独传入的 FEN 作为 `games.initial_fen` 保存。每份导入有独立的 game_id。按 owner_id、created_at 和 id 索引最近导入，按 owner_id 和 fingerprint 唯一约束去重。确认时锁定当前用户并重查指纹。幂等回执表 `import_receipts` 以 owner_id、key_digest 联合唯一，保存批次与参数的摘要 request_digest 和结果 response。降级会移除五张新表及所存棋谱，仅在临时库测试。

| 表 | 主要字段 | 约束及索引 |
| --- | --- | --- |
| `games` | `room_id?`、`source text`、`initial_fen text`、`current_fen text`、`version bigint`、`status text`、`result text`、`reason text?`、`white_ms bigint?`、`black_ms bigint?`、`running_since timestamptz?`、`played_at timestamptz?`、`ended_at timestamptz?`、`time_control text?`、`takeback_offer jsonb?`、`draw_offer jsonb?` | 非空房间唯一，来源与状态组合索引。赛果限 1-0、0-1、1/2-1/2 或星号。导入棋局的用时可未知 |
| `game_players` | `game_id`、`color text`、`user_id?`、`name_in_record text?`、`offline_since timestamptz?`、`left_explicitly bool`、`takeback_refusals int`、`retry_at timestamptz?` | 棋局与颜色唯一，同局同一非空账号只占一个席位。按用户、棋局索引 |
| `moves` | `game_id`、`ply int`、`uci text`、`san text`、`fen_after text`、`clock_before jsonb?`、`clock_after jsonb?`、`message_id uuid?`、`expected_version bigint?`、`active bool` | 有效主线上棋局与 ply 唯一。非空消息编号按棋局去重，记录提交时的预期版本。撤销的记录保留且不再参与主线 |
| `game_imports` | `owner_id`、`game_id`、`raw_pgn text`、`side text`、`fingerprint text`、`batch_id uuid` | 归属可选 white、black、study。导入者与指纹联合唯一，同一批次按盘选择 |

`ply` 对实际主线从 1 递增，0 代表起始位置。自定义 FEN 的全回合号、行棋色从 FEN 读取。恢复局面须保留历史，单个 FEN 无法说明此前重复次数。悔棋用最早撤回那步的 `clock_before`，记录已消耗本步思考时间、尚未加秒的双方余时。`version` 每次提交状态变化递增，即使主线缩短亦然。

## 分析与训练

| 表 | 主要字段 | 约束及索引 |
| --- | --- | --- |
| `analysis_tasks` | `game_id`、`requester_id?`、`mode text`、`request_key text`、`status text`、`done int`、`total int`、`analysis_id?`、`failure_code text?`、`started_at timestamptz?`、`finished_at timestamptz?` | 任务状态与创建时间索引；同局同配置活动任务合并，0 ≤ done ≤ total |
| `game_analyses` | `game_id`、`mode text`、`config_key text`、`engine_version text`、`network_id text`、`settings jsonb`、`scoring_version text`、`summary jsonb`、`completed_at timestamptz` | 按棋局、分析档位和完成时间查询。计算配置与评分版本独立记录 |
| `move_analyses` | `analysis_id`、`move_id`、`phase text`、`score_cp int?`、`mate_in int?`、`wdl_before jsonb`、`wdl_after jsonb`、`best_uci text?`、`lines jsonb`、`loss numeric?`、`grade char(1)?`、`forced bool`、`needs_review bool` | 报告与着法唯一，两者所属棋局必须一致。强制着法等级为空，分数保留视角，杀棋与厘兵分开 |
| `move_tags` | `move_analysis_id`、`tag text`、`evidence jsonb` | 同一单步分析与标签组合唯一，按标签索引 |
| `mistake_book` | `user_id`、`move_id`、`manual bool`、`automatic bool`、`source_analysis_id?` | 用户与着法唯一。两个来源至少保留一个，均为假时移除条目 |
| `training_suggestions` | `user_id`、`rule_key text`、`window jsonb`、`example_analysis_id?`、`evidence jsonb`、`body text` | 按用户和生成时间倒序。证据含样本数、符合数、报告及关键 ply，读取时核对权限 |

用户外键指向 `users`，房间、棋局、着法、报告和单步分析外键分别指向对应主表。游客临时分析使用会话隔离的临时输入与结果，不向个人表写入影子账号或永久收藏。

## 事务与查询约束

1. 加入或准备时锁定房间。重复准备只能产生一个平台棋局及两个席位。
2. 落子、悔棋和裁决按棋局串行校验版本。落子和棋钟同事务提交，旧请求按消息编号或过期版本处理。终局只写一次。自动分析任务留待后续阶段。
3. 计算进度写任务记录。完成时提交整局报告、单步分析、标签和任务关联，成功后才允许读取报告。重试按任务编号核对已有结果。
4. 先按棋局选有效报告，再按本方着法聚合。深度优先，同档取最近完成版本。关联标签前先按着法去重，避免一手棋多次计分。画像最后按对弈日期取统计窗口。
5. 初始迁移按账号 → 房间和对局 → 分析 → 训练的依赖顺序创建。空库升级、回退、再升级使用隔离测试库验证，保留一局含悔棋、一局含多个报告及一盘学习棋谱作为回归样例。
