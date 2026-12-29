# 基于 Web 的在线国际象棋平台与智能棋局分析系统的设计与实现

Design and Implementation of a Web-Based Online Chess Platform and Intelligent Game Analysis System

**VantChess** 是面向初中级国际象棋爱好者的在线对弈与智能复盘平台，兼顾初学者。本项目为网络工程本科毕业设计，已完成第 1 周基础环境。下文的对弈和分析功能为后续交付目标。

## 本地启动

在仓库根目录使用 Python 3 和已启动的 Docker Compose 运行下列命令。初始化脚本只创建缺失的 `.env`。首次构建会下载镜像和项目依赖。

```powershell
python scripts/init_env.py
docker compose up --build -d --wait
```

打开 [VantChess 服务状态](http://127.0.0.1:8080/) 或[接口文档](http://127.0.0.1:8080/api/v1/docs)。代码分别位于 [frontend](./frontend/) 和 [backend](./backend/)。热更新、迁移与测试见[本地开发指南](./docs/development.md)和[第 1 周验收记录](./docs/week-1.md)。

## 界面预览

**[打开配色与棋盘预览](./docs/palette-preview.html)** · [界面规范](./docs/ui-design.md) · [14 周开发计划](./docs/development-plan.md)

复盘界面以电脑网页为主，兼容平板和手机浏览器，默认深色，可切换浅色。独立预览支持切换棋盘绿、翻转棋盘和示例回放，评估曲线采用示意数据。

## 答辩演示

两名棋手通过房间邀请完成一盘实时对弈。赛后，棋手能沿评估曲线回到关键局面，对照实战着法与引擎推荐着法，查看错误总结和训练建议。已有棋谱也可以通过 PGN 导入后复盘。

## 首版范围

| 模块 | 交付目标 |
| --- | --- |
| 用户与权限 | 游客限次体验分析，注册用户保存棋局、对弈和查看个人统计，管理员管理用户、查看系统与分析任务状态 |
| 在线对弈 | 房间号或链接邀请、双方准备、五档棋钟、断线重连与裁决、协商悔棋 |
| 棋谱管理 | 批量导入、合法性校验、重复检测、主线复盘、标准 PGN 导出 |
| 赛后分析 | 服务端异步运行 Stockfish，赛后自动快速分析，按需深度分析，关键局面展示最多三条候选变化 |
| 复盘页面 | 联动棋盘、着法与评估曲线，展示引擎胜和负概率变化、双方棋局准确度及六级着法质量分布 |
| 个人数据中心 | 展示六维玩家画像和七项核心图表，支持按执棋颜色、时限、来源和日期筛选，学习棋谱不计入个人战绩或画像 |
| 个性化复盘 | 根据实际对局生成有数据依据的训练建议，支持跳转至对应局面 |
| 错题本 | 自动收录本人严重失误，支持手动收藏关键局面、按错误类型筛选、查看原局和推荐着法 |

复盘页面中的胜、和、负概率来自 [Stockfish 的自我对弈模型](https://github.com/official-stockfish/WDL_model#background)。个人数据中心根据实际完赛结果计算历史胜率。例如，某棋手取得 4 胜、3 和、3 负，历史胜率为 40%。

错题本的重新作答、自动判题和间隔重复训练留作扩展。日历热力图、自动匹配、等级分和排行榜也不计入首版验收。

## 论文研究与验证

核心研究问题是如何根据引擎评估的变化判断一手棋的质量。历史表现分析和基于规则的训练建议是分类结果的两个应用方向。

以预期得分损失结合局面特征作为主要研究方法，与固定厘兵损失阈值、单用预期得分损失两种方法比较。计划从 100–300 盘许可范围合适的公开棋谱中抽取 300–500 个局面独立标注，按整盘棋划分校准集和测试集。着法质量采用 S、A、B、C、D、E 六级，分级阈值和棋局准确度公式由实验确定。

## 开发和部署

按一人开发、3–4 个月规划。首版采用 Vue 3、TypeScript 和模块化 FastAPI 后端，WebSocket 同步对弈，Celery 独立执行 Stockfish 分析。PostgreSQL 保存可恢复的业务数据，Redis 提供缓存与任务队列。使用 Nginx 和 Docker Compose 在本地部署，保留迁移到云服务器的能力。

自主开发的程序采用 [GPL-3.0](./LICENSE)。初步压测目标为 50 人在线、20 盘同时对弈，尚未实测。

## 开发文档导航

| 任务 | 读哪些文档 |
| --- | --- |
| 确定目标、角色、需求和验收编号 | [产品需求 PRD](./docs/PRD.md) · [软件需求 SRS](./docs/SRS.md) |
| 搭建项目与设计数据库 | [系统架构](./docs/architecture.md) · [字段、索引与 ER 图](./docs/database-design.md) |
| 对接登录、房间、棋局与分析任务 | [HTTP API](./docs/api-design.md) · [WebSocket 协议](./docs/websocket-protocol.md) |
| 实现和评估着法分类 | [算法设计与实验步骤](./docs/algorithm-design.md) |
| 设计页面与安排开发 | [界面设计](./docs/ui-design.md) · [开发任务清单](./docs/development-plan.md) |
| 执行回归、压测和答辩准备 | [测试计划](./docs/test-plan.md) · [论文大纲](./docs/thesis-outline.md) |
| 后续 AI 辅助开发 | [仓库工作指引](./AGENTS.md) |

## 业务规则与决策记录

- [领域术语](./CONTEXT.md)
- [对弈、复盘与棋谱管理规则](./docs/game-rules.md)
- [引擎分析、着法质量评估与实验方案](./docs/analysis-design.md)
- [玩家画像、训练建议与错题本](./docs/player-review.md)
- [数据模型与报告版本](./docs/data-model.md)
- [功能与性能验收方案](./docs/acceptance.md)
- [决策 0001 · 房间邀请式双人实时对弈](./docs/adr/0001-invited-realtime-games.md)
- [决策 0002 · 棋谱保存者与参赛者分开认定](./docs/adr/0002-game-attribution.md)
- [决策 0003 · 服务端异步分析与整盘结果复用](./docs/adr/0003-server-side-game-analysis.md)
- [决策 0004 · PostgreSQL 保存可恢复的对弈状态](./docs/adr/0004-authoritative-game-state.md)
- [决策 0005 · 保留 Chessground 与程序许可选择](./docs/adr/0005-gpl-distribution.md)
