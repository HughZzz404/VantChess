# ♟️ VantChess

**在线国际象棋对弈与智能复盘平台**

基于 Web 的在线国际象棋平台与智能棋局分析系统的设计与实现

Design and Implementation of a Web-Based Online Chess Platform and Intelligent Game Analysis System

> 🚧 开发中 · 第 6 周断线重连、悔棋、离线裁决与终局已实现，实体手机与电脑联调待验。从[在线对弈](http://127.0.0.1:8080/play)创建房间，在无痕窗口用另一个账号通过链接或房间号加入。双方准备后白方先行，赛后可从[我的棋局](http://127.0.0.1:8080/games)回放。

[快速启动](#快速启动) · [功能规划](#功能规划) · [技术架构](#技术架构) · [开发进度](#开发进度) · [项目文档](#项目文档)

## 项目简介

VantChess 面向初中级国际象棋爱好者，也兼顾初学者。项目以网络工程本科毕业设计为背景，将实时在线对弈、棋谱管理、引擎分析和个性化训练整合在一个 Web 平台中。

目标是让玩家不仅能完成一场对局，还能在赛后沿评估曲线回到关键局面，理解失误发生的原因，并获得可追溯到原局的训练建议。

## 功能规划

| 模块 | 首版交付目标 |
| --- | --- |
| 用户与权限 | 注册登录、个人资料、主题偏好、游客限次体验、轻量管理后台 |
| 在线对弈 | 房间邀请、实时落子、五档棋钟、断线重连、协商悔棋与终局裁决 |
| 棋谱管理 | 多盘 PGN 导入、FEN、合法性校验、去重、主线回放与标准 PGN 导出 |
| 智能棋局分析 | 服务端异步 Stockfish 分析，快慢两档、进度查询与最多三条候选变化 |
| 交互式复盘 | 棋盘、着法列表、评估曲线联动；胜、和、负概率、棋局准确度及六级着法质量 |
| 个性化训练 | 六维玩家画像、七项核心图表、可追溯训练建议与错题本 |

上表列出首版目标，已交付范围见[开发进度](#开发进度)。自动匹配、等级分排行榜和错题重新作答等列为扩展，不纳入首版验收。

## 界面设计

![VantChess 实战悔棋范围与双钟](docs/week-6/takeback-dark-1440.png)

[手机悔棋确认](docs/week-6/takeback-light-360.png) · [离线倒计时](docs/week-6/offline.png) · [手机申请裁决](docs/week-6/claim-light-360.png) · [裁决结果](docs/week-6/verdict.png) · [实时对弈与双钟](docs/week-5/game-dark-1440.png)

[创建房间](docs/week-5/play-dark-1440.png) · [手机准备](docs/week-5/room-light-390.png) · [手机实战](docs/week-5/game-light-360.png) · [将死与回放入口](docs/week-5/mate-dark-1280.png)

![VantChess 多盘棋谱逐盘校验](docs/week-4/import-dark-1440.png)

[游客预览 · 手机浅色](docs/week-4/guest-light-390.png) · [我的棋局](docs/week-4/games-light-360.png) · [自定义 FEN 回放](docs/week-4/review-light-1280.png)

![VantChess 王车易位回放实测](docs/week-3/board-dark-1440.png)

[翻转棋盘 · 手机浅色](docs/week-3/board-light-360.png) · [升变选择](docs/week-3/promotion-390.png) · [登录页](docs/week-2/login-1440.png)

[个人中心 · 桌面深色](docs/week-2/account-dark-1440.png) · [个人中心 · 手机浅色](docs/week-2/account-light-360.png)

复盘界面以桌面浏览器为主，兼容平板和手机，默认深色，可切换浅色。以下为设计预览，不代表已实现的业务页面；图表使用示意数据。

![VantChess 棋盘及配色设计示意](docs/palette-example.png)

[交互配色与棋盘预览（下载后在浏览器打开 HTML）](docs/palette-preview.html) · [UI 设计规范](docs/ui-design.md)

## 技术架构

**当前已实现的部署架构（由 Archify 生成）**

![VantChess 部署架构：Vue 3、Nginx、FastAPI、PostgreSQL 与 Redis](docs/architecture-preview.png)

[下载交互式架构图 HTML](docs/architecture-preview.html) · [架构图源规格 JSON](docs/architecture-preview.json)

实时对弈通过 WebSocket 同步，PostgreSQL 保存主线、版本与双钟。后续计划使用 Celery 异步调用 Stockfish，并将分析结果存入 PostgreSQL。

| 层级 | 技术选型 |
| --- | --- |
| 前端 | Vue 3、TypeScript、Vite、Element Plus、Pinia、Axios、Chessground |
| 后端 | Python 3.11、FastAPI、WebSocket、SQLAlchemy、Alembic、python-chess |
| 数据与缓存 | PostgreSQL 15、Redis 7.4 |
| 容器与网关 | Docker Compose、Nginx |
| 规划中的分析 | Celery、Stockfish、ECharts |
| 测试 | Pytest、Vitest、Playwright、Ruff |

当前架构与未来规划分别列出。详见[系统架构](docs/architecture.md)与[数据库设计](docs/database-design.md)。

## 快速启动

需要 Git、Python 3，以及已启动并支持 Linux 容器的 Docker 和 Docker Compose。首次构建需要下载镜像与依赖。

```bash
git clone https://github.com/HughZzz404/XChess.git
cd XChess
python scripts/init_env.py
docker compose up --build -d --wait
docker compose ps --all
```

| 本地入口 | 地址 |
| --- | --- |
| 邀请房间与实时对弈 | [http://127.0.0.1:8080/play](http://127.0.0.1:8080/play) |
| PGN/FEN 导入与示例 | [http://127.0.0.1:8080/import](http://127.0.0.1:8080/import) |
| 我的棋局 | [http://127.0.0.1:8080/games](http://127.0.0.1:8080/games) |
| 棋盘练习与回放 | [http://127.0.0.1:8080/board](http://127.0.0.1:8080/board) |
| 登录与个人中心 | [http://127.0.0.1:8080/](http://127.0.0.1:8080/) |
| 注册 | [http://127.0.0.1:8080/register](http://127.0.0.1:8080/register) |
| VantChess 服务状态 | [http://127.0.0.1:8080/status](http://127.0.0.1:8080/status) |
| Swagger UI | [http://127.0.0.1:8080/api/v1/docs](http://127.0.0.1:8080/api/v1/docs) |
| 就绪检查 | [http://127.0.0.1:8080/api/v1/health](http://127.0.0.1:8080/api/v1/health) |
| OpenAPI JSON | [http://127.0.0.1:8080/api/v1/openapi.json](http://127.0.0.1:8080/api/v1/openapi.json) |

初始化脚本仅在缺少 `.env` 时生成本地配置和随机数据库密码。默认只在本机回环地址开放 Web 入口；请勿提交 `.env` 或个人棋谱。结束运行可执行 `docker compose stop`，保留数据库卷。

热更新开发、端口配置、数据库迁移和故障排查详见[本地开发指南](docs/development.md)。

## 仓库结构

```text
XChess/
├── frontend/           Vue 前端、Nginx 配置与浏览器测试
├── backend/            FastAPI、数据库模型、迁移与后端测试
├── docs/               需求、设计、协议、实验与验收记录
├── scripts/            本地环境初始化脚本
├── compose.yaml        完整容器部署
├── compose.dev.yaml    本地热更新开发覆盖配置
├── compose.test.yaml   独立验收环境与临时数据服务
├── .env.example        环境变量模板
└── LICENSE             GPL-3.0 许可证
```

## 开发进度

采用 [14 周开发计划](docs/development-plan.md)，按可重复验证的里程碑逐步交付。

- [x] 第 1 周：前后端骨架、容器部署、数据库迁移、健康检查与测试框架
- [x] 第 2 周：用户与权限、服务端会话、个人资料、偏好和双主题
- [x] 第 3 周：交互棋盘、服务端棋规验证、着法列表与回放
- [x] 第 4 周：多盘 PGN、FEN、逐盘校验、归属、保存、回放与标准 PGN 导出
- [x] 第 5 周：邀请房间、双方准备、实时落子与五档棋钟
- [x] 第 6 周已实现断线重连、协商悔棋、离线裁决及终局，自动回归通过
- [ ] 第 6 周实体手机与电脑同局联调
- [ ] 第 7–10 周：Stockfish、异步分析、着法质量评价及可视化复盘
- [ ] 第 11–12 周：个人数据中心、训练建议、错题本及管理功能
- [ ] 第 13–14 周：集成回归、性能与算法实验、论文及答辩

### 第 6 周验收进度（2027-01-02）

双方各走一步前可以中止，之后可以申请悔棋、提和或认输。断线不暂停棋钟，满足条件后由在线方申请裁决。悔棋恢复加秒前的双钟，导出只保留最终主线。认输与接受和棋同时提交时只写入一个赛果。Pytest 106 项、Vitest 23 项通过，Playwright 同一组 23 项在 Nginx 和 Vite 入口均通过。已记录同机网络中断与恢复，尚需[实体手机与电脑复验](docs/week-6.md#真机复验步骤)。详见[第 6 周验收记录](docs/week-6.md)。

### 第 5 周验收结果（2027-01-01）

两个独立浏览器会话通过邀请链接或房间号加入，准备后可实时对弈。10+5 落子确认丢失后重发，主线、加秒和版本均只生效一次。重启隔离 API 与 Redis 后可恢复局面和棋钟。棋盘旁的扬声器可试听八种音效，支持切换音色、调节音量和静音。实战中，自己和对手的普通落子声不同。最后一步收尾后，先短后长的两声铃响提示对局结束。终局后可邀请对手换色再战、另开新对局或复盘。Pytest 80 项、Vitest 21 项通过，Playwright 同一组 20 项在 Vite 和 Nginx 入口均通过。详见[第 5 周验收记录](docs/week-5.md)。

### 第 4 周验收结果（2026-12-31）

混合示例中两盘可导入，一盘定位到非法步，一盘标为重复。导出后重新读取，起点、着法顺序和赛果一致。学习棋谱及结果未知的对局不计入战绩。Pytest 60 项、Vitest 11 项通过，Playwright 同一组 15 项在 Vite 和 Nginx 入口均通过。详见[第 4 周验收记录](docs/week-4.md)。

### 第 3 周验收结果（2026-12-31）

王车易位、吃过路兵、兵升变均可逐步回放，翻转后行棋方与当前步保持不变。支持点击、拖动、坐标输入与键盘导航。练习局仅在当前页面保留。Pytest 37 项、Vitest 9 项通过，Playwright 同一组 12 项在 Vite 和 Nginx 入口均通过。详见[第 3 周验收记录](docs/week-3.md)。

### 第 2 周验收结果（2026-12-30）

两个独立浏览器会话可分别登录和退出。普通用户访问管理列表返回 403。改密后该账号所有会话均失效。Pytest 17 项、Vitest 5 项通过，Playwright 同一组 5 项在 Vite 和 Nginx 入口均通过。详见[第 2 周验收记录](docs/week-2.md)。

### 第 1 周验收结果（2026-12-29）

| 验收项 | 实测结果 | 状态 |
| --- | --- | --- |
| 后端 Pytest | 7/7 | 通过 |
| 前端 Vitest | 3/3 | 通过 |
| 浏览器 Playwright | 2/2 | 通过 |
| 数据库迁移 | 升级、回退、再升级 | 通过 |
| Redis 故障恢复 | 200 → 503 → 200 | 通过 |
| 响应式状态页面 | 六种屏幕尺寸 | 通过 |
| 完整业务验收与性能压测 | 尚未执行 | 待验证 |

详见[第 1 周验收记录](docs/week-1.md)。

## 论文研究

研究重点是结合引擎预期得分损失与局面特征进行着法质量分类（S–E 六级），与固定厘兵损失阈值、仅预期得分损失两种基线比较。计划从 100–300 盘许可范围合适的公开棋谱中抽取 300–500 个局面，独立标注并按整盘棋划分校准集与测试集。

复盘中的胜、和、负概率采用 [Stockfish WDL 模型](https://github.com/official-stockfish/WDL_model#background)，个人历史胜率按实际完赛结果计算，两者不混用。初步压测目标为 50 人在线、20 盘同时对弈，尚未实测。

## 项目文档

| 分类 | 文档 |
| --- | --- |
| 需求与计划 | [PRD](docs/PRD.md) · [SRS](docs/SRS.md) · [14 周计划](docs/development-plan.md) |
| 开发与部署 | [本地开发指南](docs/development.md) · [系统架构](docs/architecture.md) · [数据库设计](docs/database-design.md) · [数据模型](docs/data-model.md) |
| 接口与对弈 | [HTTP API](docs/api-design.md) · [WebSocket 协议](docs/websocket-protocol.md) · [棋规](docs/game-rules.md) |
| 智能分析 | [分析设计](docs/analysis-design.md) · [算法实验](docs/algorithm-design.md) · [个人复盘](docs/player-review.md) |
| 界面 | [UI 规范](docs/ui-design.md) · [设计预览](docs/palette-preview.html) |
| 验收与论文 | [测试计划](docs/test-plan.md) · [验收方案](docs/acceptance.md) · [第 1 周验收](docs/week-1.md) · [第 2 周验收](docs/week-2.md) · [第 3 周验收](docs/week-3.md) · [第 4 周验收](docs/week-4.md) · [第 5 周验收](docs/week-5.md) · [第 6 周验收](docs/week-6.md) · [论文大纲](docs/thesis-outline.md) |
| 开发约定 | [领域术语](CONTEXT.md) · [架构决策 ADR](docs/adr/) · [仓库工作指引](AGENTS.md) |

## 许可

自主开发的程序采用 [GPL-3.0](LICENSE)。第三方组件及棋谱数据按各自许可使用，详见[许可决策](docs/adr/0005-gpl-distribution.md)。
