# VantChess 本地开发

第 1 周提供服务状态页、HTTP 接口骨架、数据服务、账号与偏好迁移以及自动化测试。首页暂时显示实际联通状态。登录、对弈、棋谱导入、Celery 和 Stockfish 的排期见[开发计划](./development-plan.md)。

## 一次启动全部服务

在仓库根目录执行。使用能运行 Linux 容器的 Docker Compose。首次构建需要访问 Docker Hub、PyPI 和 npm。以下命令按 PowerShell 编写。

```powershell
python scripts/init_env.py
docker compose config --quiet
docker compose up --build -d --wait
docker compose ps --all
```

脚本只在根目录缺少 `.env` 时创建文件，并为本地数据库生成随机密码。没有本机 Python 时也可手动复制 [`.env.example`](../.env.example) 为 `.env`，在第一次启动前填写唯一的 `POSTGRES_PASSWORD`。请保管好这个文件。PostgreSQL 在首次初始化数据卷时设置密码，之后单改配置文件不会修改库内密码。

打开[状态页](http://127.0.0.1:8080/)，点击“重新检查”可发起一次新请求。也可以直接访问[就绪状态](http://127.0.0.1:8080/api/v1/health)、[Swagger UI](http://127.0.0.1:8080/api/v1/docs)和 [OpenAPI JSON](http://127.0.0.1:8080/api/v1/openapi.json)。Swagger UI 的脚本和样式使用 FastAPI 默认的外部资源，离线时可直接读取 JSON。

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

浏览器访问 [Vite 本地入口](http://127.0.0.1:5173/)。Axios 使用相对路径 `/api/v1`，由 Vite 代理到 `127.0.0.1:8000`。Nginx 和 Vite 都预留了 `/ws/` 升级转发，当前未开放对弈 WebSocket。切回整套服务前，用 Ctrl+C 停止两个热更新进程，再运行根目录的 Compose 启动命令。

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

接口字段见[HTTP 约定](./api-design.md)，本周测试结果与未覆盖范围见[第 1 周记录](./week-1.md)。
