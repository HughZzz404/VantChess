# XCHESS

XCHESS 是一个服务端权威的实时国际象棋平台，现已采用 Vue SPA、Laravel API 与 Laravel Reverb 分离运行。

## 架构与端口

| 层 | 目录 | 默认端口 | 职责 |
| --- | --- | ---: | --- |
| Vue 前端 | `frontend/` | 5173 | 页面、交互、路由与本地状态。 |
| Laravel API | `backend/` | 8000 | 鉴权、匹配、对局规则、数据持久化与广播鉴权。 |
| Laravel Reverb | `backend/` | 8080 | 实时 WebSocket 事件。 |
| Laravel 调度器 | `backend/` | — | 匹配与对局等定时任务。 |

前端可通过 `VITE_API_BASE_URL` 和 `VITE_WS_URL` 指向独立的 API / WebSocket 域名；Laravel 使用 `FRONTEND_URLS` 和 `REVERB_ALLOWED_ORIGINS` 限制跨域来源。

## 快速启动

详细的四服务启动、环境变量、生产构建及 Nginx 配置见：[`docs/deployment/separated-stack.md`](docs/deployment/separated-stack.md)。

最小本地启动顺序：

```powershell
# 终端 1：Laravel API
cd backend
$env:PHPRC = (Resolve-Path 'php-cli.ini').Path
php artisan serve --no-reload --host=127.0.0.1 --port=8000

# 终端 2：Reverb
php artisan reverb:start --host=127.0.0.1 --port=8080

# 终端 3：调度器
php artisan schedule:work

# 终端 4：Vue 前端
cd ..\frontend
npm run dev
```

浏览器访问 `http://127.0.0.1:5173`。

## 验证

```powershell
cd backend
$env:PHPRC = (Resolve-Path 'php-cli.ini').Path
php artisan test

cd ..\frontend
npm run typecheck
npm run build
```

> 不要运行 `php artisan migrate:fresh`，它会清空已有的数据库表和数据。

## 保留的 Node 参考实现

根目录的 `src/`、根 `package.json` 与相关 Node 文件仍保留为历史/回归参考。当前 Vue + Laravel + Reverb 的产品运行链不依赖它；除非获得明确授权，不应删除这些文件。