# VantChess 开发指引

先用 [README](./README.md) 定位当前阶段。领域术语见 [CONTEXT](./CONTEXT.md)。网站统一使用英文品牌 VantChess，保留中文界面。展示名与论文题目、接口标识分别管理。

## 按任务查阅

- 范围、角色与验收编号查 [PRD](./docs/PRD.md) 和 [SRS](./docs/SRS.md)。阶段任务与证据查 [14 周计划](./docs/development-plan.md)。
- 模块边界、工作进程和部署查 [架构](./docs/architecture.md)。修改数据归属、数据库约束或报告版本前核对 [数据模型](./docs/data-model.md) 和 [字段与索引](./docs/database-design.md)。
- 身份、导入或任务请求查 [HTTP 接口](./docs/api-design.md)。修改行棋、计时、断线、悔棋或终局时同时对照 [棋规](./docs/game-rules.md) 与 [实时协议](./docs/websocket-protocol.md)。
- 评分、标签或搜索预算查 [评价口径](./docs/analysis-design.md) 和 [算法实验](./docs/algorithm-design.md)。统计与收藏查 [个人复盘](./docs/player-review.md)。
- 界面、配色和响应式行为查 [设计规范](./docs/ui-design.md)。[独立预览](./docs/palette-preview.html) 使用示意值，不可用作引擎输出或论文实验结果。
- 交付代码或打包镜像时核对 [许可决策](./docs/adr/0005-gpl-distribution.md)。个人棋谱、凭据与源码分开管理。

## 完成检查

按 [测试计划](./docs/test-plan.md) 选择关联用例，依据仓库现有配置运行可用测试。对弈改动核对两端状态、重复请求和重连；分析改动核对黑方视角、强制着法和重复报告。说明实测和未执行项，性能数字以 [验收方案](./docs/acceptance.md) 区分目标和实测。业务行为或协议变化时同步更新对应文档和回归用例。
