# VantChess 本地开发

第 6 周从[在线对弈](http://127.0.0.1:8080/play)创建或加入邀请房间。用普通窗口和无痕窗口分别登录两个账号即可在同机演示。仍可[导入棋谱](http://127.0.0.1:8080/import)、查看[我的棋局](http://127.0.0.1:8080/games)或[练习与回放](http://127.0.0.1:8080/board)。游客可临时校验或回放，保存和导出需登录。

## 一次启动全部服务

在仓库根目录执行。使用能运行 Linux 容器的 Docker Compose。首次构建需要访问 Docker Hub、PyPI 和 npm。以下命令按 PowerShell 编写。

```powershell
python scripts/init_env.py
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps --all
```

脚本只在根目录缺少 `.env` 时创建文件，并为本地数据库生成随机密码。没有本机 Python 时也可手动复制 [`.env.example`](../.env.example) 为 `.env`，在第一次启动前填写唯一的 `POSTGRES_PASSWORD`。请保管好这个文件。PostgreSQL 在首次初始化数据卷时设置密码，之后单改配置文件不会修改库内密码。

打开[登录页](http://127.0.0.1:8080/)或[注册账号](http://127.0.0.1:8080/register)。注册默认创建普通用户，迁移不预置任何账号。可在[状态页](http://127.0.0.1:8080/status)点击“重新检查”。也可以直接访问[就绪状态](http://127.0.0.1:8080/api/v1/health)、[Swagger UI](http://127.0.0.1:8080/api/v1/docs)和 [OpenAPI JSON](http://127.0.0.1:8080/api/v1/openapi.json)。Swagger UI 的脚本和样式使用 FastAPI 默认的外部资源，离线时可直接读取 JSON。

| 服务 | 预期状态 | 职责 |
| --- | --- | --- |
| `postgres` | healthy | PostgreSQL 15，持久数据保存在项目卷 `pgdata` |
| `redis` | healthy | Redis 7.4，提供缓存 |
| `migrate` | Exited (0) | 两个依赖就绪后执行 `alembic upgrade head`，完成后正常退出 |
| `api` | healthy | 迁移成功后启动 FastAPI，检查数据库版本及 Redis |
| `web` | healthy | Nginx 提供 Vue 构建产物与同域代理，默认只开放 `127.0.0.1:8080` |

端口冲突时调整 `.env` 中的 `WEB_PORT`，重新执行启动命令。检查异常可用 `docker compose logs --tail 60 migrate api web`。使用 `docker compose stop` 暂停项目，重新启动时再执行 `docker compose up -d --wait`。请保留数据卷。

## 热更新开发

安装项目依赖使用本机 Python 3.11、uv、Node.js 22.12 以上的 22.x 和 npm。后端依赖锁定在 [uv.lock](../backend/uv.lock)，前端依赖锁定在 [package-lock.json](../frontend/package-lock.json)。命令中的 `npm.cmd` 在 macOS 和 Linux 上写成 `npm`。

先在根目录完成环境初始化，再启动数据库和缓存。若已在运行整套服务，先执行 `docker compose stop web api`，避免使用不同版本的 API 同时访问开发库。两种模式复用本项目的数据卷。

```powershell
python scripts/init_env.py
docker compose -f compose.yaml -f compose.dev.yaml up -d --wait postgres redis
```

开发覆盖文件只在本机回环地址开放 PostgreSQL 和 Redis，默认端口分别为 15432 和 16379。可在 `.env` 修改 `POSTGRES_PORT`、`REDIS_PORT`。容器内仍按服务名和标准端口寻址。

在后端终端从仓库根目录执行以下命令。

```powershell
Set-Location backend
uv sync --locked --python 3.11 --no-python-downloads
uv run --locked alembic upgrade head
uv run --locked uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

在前端终端从仓库根目录执行以下命令。

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

浏览器访问 [Vite 本地入口](http://127.0.0.1:5173/)。Axios 使用相对路径 `/api/v1`，由 Vite 代理到 `127.0.0.1:8000`。Nginx 和 Vite 都支持 `/ws/v1/session` 及 `/ws/v1/games/{game_id}`。使用单个 API 进程，双方用同一个入口地址。切回整套服务前，用 Ctrl+C 停止两个热更新进程，再运行根目录的 Compose 启动命令。

## 迁移与测试

后端命令在 `backend` 下运行。单元测试不需要启动数据服务。

```powershell
uv run --locked pytest -q -m "not integration"
uv run --locked ruff check .
uv run --locked ruff format --check .
```

启动开发模式的数据服务后运行集成测试。测试账号需有建库权限。用例创建随机命名的 `vantchess_test_*` 库，升级、回退和清理都只在本次新建的库上执行。Redis 只检查 PING。不要把测试环境指向生产实例。

```powershell
$env:VANTCHESS_INTEGRATION = "1"
uv run --locked pytest -q
Remove-Item Env:VANTCHESS_INTEGRATION
uv run --locked alembic current
uv run --locked alembic check
```

修改 [SQLAlchemy 模型](../backend/app/models.py)后可执行 `uv run --locked alembic revision --autogenerate -m "describe change"`。检查生成脚本中的约束、升级和回退路径，再执行 `alembic upgrade head` 并复跑集成测试。已应用的版本应保留，后续变更新增迁移。

前端命令在 `frontend` 下运行。Playwright 默认使用本机 Chrome 和运行中的 Compose 入口，若使用 Edge 可设置 `$env:E2E_CHANNEL = "msedge"`。热更新联调时设置 `$env:E2E_BASE_URL = "http://127.0.0.1:5173"`。

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run test:e2e
```

默认浏览器测试检查服务状态、练习棋盘和游客导入预览。账号和保存测试会写入数据，仅在隔离环境启用。接口字段见[HTTP 约定](./api-design.md)。

## 第 6 周隔离验收

启动下方第 2 周的独立 Compose 项目，当前迁移为 `0006_adjudication`。用相同的全量命令运行后端、前端、构建和浏览器测试。单独复测第 6 周可在隔离环境健康后从根目录执行以下命令。

```powershell
Set-Location backend
$env:VANTCHESS_INTEGRATION = "1"
uv run --locked pytest -q tests/test_play.py tests/test_adjudication.py tests/test_board.py tests/test_api.py tests/test_migrations.py
Remove-Item Env:VANTCHESS_INTEGRATION
Set-Location ../frontend
npm.cmd test -- src/play.test.ts
$env:E2E_BASE_URL = "http://127.0.0.1:18080"
$env:E2E_ACCOUNTS = "1"
npm.cmd run test:e2e -- play.spec.ts --output=test-results/week6-18080
Remove-Item Env:E2E_ACCOUNTS, Env:E2E_BASE_URL
Set-Location ..
```

用下方第 5 周的 Vite 步骤另测 18173。跨会话测试会生成 `recovery.json` 和截图。重启复验时应保留隔离数据库，先走 1. e4 e5 2. Nf3 Nc6，白方申请悔棋，关闭两个页面，再按下方第 5 周命令重启隔离 API 和 Redis。原地址应恢复申请和四步主线，黑方同意后两端均只剩 e4 e5。实测见[第 6 周记录](./week-6.md)。

### 实体手机与电脑联调

常规部署保持回环地址。仅在可信测试网络内，用临时账号和隔离项目联调。以下命令只将测试 Web 端口绑定到手动指定的电脑局域网 IPv4，数据库和 Redis 仍只绑定本机。服务使用 HTTP，无需使用真实密码或个人棋谱。

```powershell
$env:VANTCHESS_TEST_WEB_HOST = Read-Host "输入电脑在测试网络中的 IPv4 地址"
docker compose -p vantchess-test -f compose.yaml -f compose.test.yaml up --build -d --wait
"http://$($env:VANTCHESS_TEST_WEB_HOST):18080/play"
```

两台设备均打开输出的同一地址。电脑建房后手机用房间号加入，按[真机复验步骤](./week-6.md#真机复验步骤)记录结果。测试结束可停止隔离项目，临时数据库会清空。清除变量后，下次隔离启动恢复默认本机入口。

```powershell
docker compose -p vantchess-test -f compose.yaml -f compose.test.yaml stop
Remove-Item Env:VANTCHESS_TEST_WEB_HOST
```

## 第 5 周隔离验收

按下方第 2 周步骤启动临时服务，迁移至 `0005_rematch`。依赖与第 4 周相同。后端全量测试设置 `VANTCHESS_INTEGRATION=1`，仅对新建的随机测试库执行迁移回退。单独复验本周可在 backend 下运行 `uv run --locked pytest -q tests/test_play.py tests/test_migrations.py`。前端在 frontend 下执行 `npm.cmd test` 和 `npm.cmd run build`。双入口验收时先保持隔离网关运行，并在另一个前端终端启动 Vite。

```powershell
$env:VANTCHESS_TEST_PROXY = "1"
npm.cmd run dev -- --port 18173
```

在 frontend 下另开终端执行以下命令。仅复验对弈时在隔离测试命令的 `--output` 前加 `play.spec.ts`。常规部署始终明确选择游客用例。截图保存在对应端口目录，验收结果见[第 5 周记录](./week-5.md)。

```powershell
$env:E2E_ACCOUNTS = "1"
foreach ($port in 18080, 18173) {
  $env:E2E_BASE_URL = "http://127.0.0.1:$port"
  npm.cmd run test:e2e -- --output=test-results/$port
}
$env:E2E_ACCOUNTS = "0"
$env:E2E_BASE_URL = "http://127.0.0.1:8080"
npm.cmd run test:e2e -- board.spec.ts health.spec.ts imports.spec.ts:15 imports.spec.ts:30 --output=test-results/8080-guests
Remove-Item Env:E2E_ACCOUNTS, Env:E2E_BASE_URL
```

复验服务重启时，在 18080 开一盘 10+5，白方走 e4。记录两端余时并关闭两个对局页面。从仓库根目录运行 `docker compose -p vantchess-test -f compose.yaml -f compose.test.yaml restart redis api`。就绪后重新进入同一对局，核对主线、白方余时、黑方继续耗时及下一步 e5。最后停止 Vite，按第 2 周说明关闭隔离项目。常规项目保留数据卷。

## 第 4 周隔离验收

按下方第 2 周流程启动独立 Compose 项目并运行全量测试。更新后端环境需要先在 `backend` 执行 `uv sync --locked --python 3.11 --no-python-downloads`，以加载上传依赖。迁移版本为 `0003_imports`。不在常规数据库执行降级。游客预览限额由 `GUEST_PREVIEW_LIMIT` 设置，默认每会话每小时 10 次。Redis 批次有效期为 30 分钟。

网关健康后，如仅复验第 4 周功能，从仓库根目录执行以下命令。双入口回归在下方 Vite 启动步骤中说明，截图位于各自的 `--output` 目录。预期结果和手工步骤见[验收记录](./week-4.md)。

```powershell
Set-Location backend
$env:VANTCHESS_INTEGRATION = "1"
uv run --locked pytest -q tests/test_imports.py tests/test_notation.py tests/test_migrations.py
Remove-Item Env:VANTCHESS_INTEGRATION
Set-Location ../frontend
npm.cmd test -- src/api/games.test.ts
$env:E2E_BASE_URL = "http://127.0.0.1:18080"
$env:E2E_ACCOUNTS = "1"
npm.cmd run test:e2e -- imports.spec.ts --output=test-results/18080
Remove-Item Env:E2E_ACCOUNTS, Env:E2E_BASE_URL
Set-Location ..
```

## 第 3 周隔离验收

使用下方第 2 周隔离流程及完整命令，先在 `backend` 运行 `uv sync --locked --python 3.11 --no-python-downloads`，在 `frontend` 运行 `npm.cmd ci` 更新依赖。网关健康后再开始测试，Vite 验收代理也需要这个网关。分别运行两个入口时，可在测试命令后追加 `-- --output=test-results/18080` 或 `-- --output=test-results/18173` 留存各自截图。只复验棋盘可使用以下命令。

```powershell
# backend
uv run --locked pytest -q tests/test_board.py
# frontend，隔离网关已启动
npm.cmd test -- src/replay.test.ts
$env:E2E_BASE_URL = "http://127.0.0.1:18080"
npm.cmd run test:e2e -- board.spec.ts
Remove-Item Env:E2E_BASE_URL
```

## 第 2 周隔离验收

从仓库根目录执行。测试覆盖文件使用 Compose 的 `!override`，单独项目名为 `vantchess-test`，PostgreSQL 和 Redis 使用临时内存盘。停止后测试数据消失。先确认热更新开发模式未占用本机数据库与 Redis 端口，常规 8080 部署可以同时运行。

```powershell
docker compose -p vantchess-test -f compose.yaml -f compose.test.yaml up --build -d --wait
Set-Location backend
$env:VANTCHESS_INTEGRATION = "1"
uv run --locked pytest -q
Remove-Item Env:VANTCHESS_INTEGRATION
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked alembic check
Set-Location ../frontend
npm.cmd test
npm.cmd run build
$env:E2E_BASE_URL = "http://127.0.0.1:18080"
$env:E2E_ACCOUNTS = "1"
npm.cmd run test:e2e
Remove-Item Env:E2E_ACCOUNTS, Env:E2E_BASE_URL
Set-Location ..
docker compose -p vantchess-test -f compose.yaml -f compose.test.yaml down
```

若要同时验证 Vite，在关闭测试环境前另开前端终端，设置 `$env:VANTCHESS_TEST_PROXY = "1"` 后执行 `npm.cmd run dev -- --port 18173`。此时代理指向隔离网关。把浏览器测试的 `E2E_BASE_URL` 改为 `http://127.0.0.1:18173`，保持 `E2E_ACCOUNTS=1` 再运行。测试生成的屏幕截图位于 `frontend/test-results/`，下次运行时会刷新。
