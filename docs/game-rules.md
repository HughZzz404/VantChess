# 对弈、复盘与棋谱管理规则

首版面向两名注册棋手之间的标准国际象棋邀请局。断线与悔棋参考 Lichess 公开的普通真人邀请局规则，其余行棋和终局规则采用下文列出的范围。文末列出本平台对离线等待和悔棋计时的处理。

## 用户能做什么

| 身份 | 权限 |
| --- | --- |
| 游客 | 限次临时导入 PGN 并体验分析，不保存个人历史 |
| 注册用户 | 参加对弈、管理棋谱、复盘、查看个人统计与训练建议 |
| 管理员 | 管理用户、查看系统运行情况和分析任务状态 |

## 单页练习与回放（第 3 周）

游客和登录棋手均可在 `/board` 轮流操作白黑双方。每次新增着法时，服务端从起点重放并校验整条主线。前端只在校验通过后更新着法列表。失败保留原局面。回放使用已验证的逐步局面，翻转只改变观察方向。

练习支持将死、逼和、子力不足、实际第三次重复、实际达到 100 个半回合的判定。子力不足采用 python-chess 的 `is_insufficient_material()`，复杂封锁死局尚未覆盖。练习时可直接回到旧局面试走。替换本人已输入的后续着法时需确认，离开页面或刷新后清空。练习不写入账号历史和统计。

## 从邀请到终局

1. 创建者设置执棋颜色和时限，获得房间号与邀请链接。另一个注册用户可任选一种方式加入，同一账号不能占据两个席位。
2. 两人都准备好后开局。首版不开放观战、聊天和好友关系管理。
3. 服务器判定着法是否合法，维护棋钟与棋局结果。客户端显示并校准时间。刷新或重连后从服务器恢复局面、行棋方、剩余时间和着法记录。
4. 对局结束后保存最终棋谱，双方可进入复盘。进行中的平台对局禁止请求引擎评估及推荐着法，服务端检查对局状态。首版不检测站外引擎使用。

创建者可选 3+0、5+0、10+0、10+5、15+10，默认 10+0。首版不开放自定义时限或无时限对局。

支持将军、王车易位、吃过路兵和兵升变。将死、认输、超时可结束棋局，支持协议和棋。逼和、死局、同一局面第三次出现，以及双方各连续走满 50 步且期间无人动兵或吃子，均自动判和。超时方通常判负，若另一方无论如何走合法着法都无法将死对手，则判和。上述自动判和条件参考 [FIDE 在线规则第 4.3、5.4 条](https://handbook.fide.com/chapter/OnlineChessRegulations)。首版只支持标准国际象棋。

## 断线、重连与离线裁决

双方尚未各走一步时可中止邀请局，不可利用对手离线申请获胜。中止不计战绩。Lichess 将[好友邀请](https://github.com/lichess-org/lila/blob/master/modules/challenge/src/main/ChallengeJoiner.scala#L45)与[受首着自动超时约束的配对来源](https://github.com/lichess-org/lila/blob/master/modules/core/src/main/game/misc.scala#L69-L74)分开处理，参见[开局判定](https://github.com/lichess-org/lila/blob/master/modules/core/src/main/game/Game.scala#L145-L154)。

双方各走过一步后，服务器从检测到棋手离线时计算等待期。断线期间，轮到行棋的一方继续耗时。等待期和棋钟独立运行。

| 情形 | 注册棋手的参考等待基准 |
| --- | --- |
| 3+0、5+0 普通掉线 | 60 秒 |
| 10+0、10+5、15+10 普通掉线 | 120 秒 |
| 服务器收到明确的离开信号且已离线 | 10 秒 |

Lichess 按[时限](https://lichess.org/faq#time-controls)确定快慢棋类别。普通掉线时，若离线方按子力差落后至少 4 分，基准减半。此处的子力差与引擎评估无关。Lichess 还会考虑以往消极离局记录，最低等待 10 秒。服务器检测和通知存在间隔，实际显示的倒计时可能更短。参见[基准计算](https://github.com/lichess-org/lila/blob/master/modules/round/src/main/RoundSocket.scala#L274-L295)、[历史行为权重](https://github.com/lichess-org/lila/blob/master/modules/round/src/main/Env.scala#L58-L74)和[离线状态](https://github.com/lichess-org/lila/blob/master/modules/round/src/main/RoundAsyncActor.scala#L41-L76)。

- 等待期已满、对手仍离线且轮到对手行棋时，在线方可以申请胜利、申请和棋或继续等。无人申请时不因等待期届满而终局。
- 服务器处理申请时重新检查棋局状态、行棋方和离线状态。若对手先重连，申请失效。若申请胜利的一方子力不足以将死，则判和。参见[申请资格](https://github.com/lichess-org/lila/blob/master/modules/core/src/main/game/Pov.scala#L45)和[离线裁决](https://github.com/lichess-org/lila/blob/master/modules/round/src/main/RoundAsyncActor.scala#L210-L225)。
- 若棋钟先耗尽，立即按超时规则处理。已经终局的棋局不会因重连或迟到的申请再次结算。

## 协商悔棋

双方均已走过棋、对局仍在进行、双方偏好均允许且没有待处理的悔棋申请时，任一方可以申请。发起方可取消，对手可同意或拒绝。等待期间棋钟照常运行。收到申请的一方直接走棋视为拒绝，断线不代表同意，终局后不再接受申请。

同意后回到**提出申请时，申请人最近一次落子之前**。确认时应显示将撤回的着法，避免误解回退范围。

| 白方提出申请时的主线 | 黑方的操作 | 结果 |
| --- | --- | --- |
| 1. e4 e5 2. Nf3 | 同意 | 撤回 Nf3，轮到白方 |
| 1. e4 e5 2. Nf3 Nc6 | 同意 | 撤回 Nf3 和 Nc6，轮到白方 |
| 1. e4 e5 2. Nf3 | 直接走 Nc6 | 申请被拒绝，两步均保留 |

若申请人自己在等待中又走了一步，尚有效的申请仍指向原目标局面。悔棋后同步双方的棋盘、行棋权、王车易位权、吃过路兵状态、重复局面历史、五十回合计数和棋钟。导出与分析均以最终保留的主线为准。

申请被拒绝或自行取消后，该申请人的再次申请间隔依次为 10、40、90 秒等，按 10 × min(累计次数, 10)² 秒计算。一次成功悔棋后，双方的计数清零。参见 [Lichess 悔棋处理](https://github.com/lichess-org/lila/blob/master/modules/round/src/main/Takebacker.scala#L12-L171)和[落子时处理申请](https://github.com/lichess-org/lila/blob/master/modules/round/src/main/MovePlayer.scala#L72-L79)。

## 棋谱导入、导出与统计

支持上传 PGN 文件或粘贴文本，单个文件可包含多盘棋。导入时检查合法性、提示错误并检测重复棋谱。支持以 FEN 指定起始局面。首版围绕主线进行复盘并支持标准 PGN 导出，多层变化分支编辑和完整引擎注释导出留作扩展。

| 来源或导入声明 | 分析范围 | 个人统计与训练建议 |
| --- | --- | --- |
| 平台对局 | 双方均可赛后复盘 | 各归自己实际执棋的一方 |
| 本人执白或本人执黑 | 可分析双方 | 只归入本人声明的一方，可按来源筛选 |
| 仅供学习 | 可分析双方 | 排除，不生成针对导入者的个人建议 |

按 [PGN 规范第 8.1.1.7 节](https://www.saremba.de/chessgml/standards/pgn/pgn-complete.htm)，结果标记 `*` 可表示未完赛、中止或结果未知。允许分析已有着法，历史胜率仅计算本人已知胜、和、负结果的棋局。游客的临时分析不写入个人历史。

## 本平台的离线等待与悔棋计时

- **离线时间**。首版使用上表的基准、明确离开信号和子力差修正，暂不建立跨局的消极离局记录。
- **悔棋后的用时**。Lichess [逐步回退历史](https://github.com/lichess-org/lila/blob/master/modules/game/src/main/Rewind.scala#L12-L26)并[切换计时方](https://github.com/lichess-org/scalachess/blob/master/core/src/main/scala/Clock.scala#L95-L99)，不能保证每次都扣回已发放的加秒。本平台在同意时恢复到首个被撤着法落子前、尚未发放该步加秒的双方剩余时间，再启动申请方棋钟。这项调整便于核对加秒，也可避免反复悔棋累积加秒。
