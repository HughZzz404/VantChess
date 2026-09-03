# XCHESS 前后端分离部署与联调

XCHESS 的运行链由 Vue 单页前端、Laravel HTTP API、Laravel Reverb WebSocket 和 Laravel 调度器组成。根目录的 Node 服务仍保留为历史/回归参考，当前 Vue + Laravel + Reverb 运行链不依赖它；未经明确授权不要删除。

## 本地开发：启动四项服务

请使用四个独立的 PowerShell 终端，并保持它们持续运行。

### 1. Laravel API（8000）

```powershell
cd F:\Codex-projects\chess-web-platform\backend
$env:PHPRC = (Resolve-Path 'php-cli.ini').Path
php artisan serve --no-reload --host=127.0.0.1 --port=8000
```

### 2. Reverb WebSocket（8080）

```powershell
cd F:\Codex-projects\chess-web-platform\backend
$env:PHPRC = (Resolve-Path 'php-cli.ini').Path
php artisan reverb:start --host=127.0.0.1 --port=8080
```

### 3. Laravel 调度器

```powershell
cd F:\Codex-projects\chess-web-platform\backend
$env:PHPRC = (Resolve-Path 'php-cli.ini').Path
php artisan schedule:work
```

### 4. Vue 开发服务器（5173）

```powershell
cd F:\Codex-projects\chess-web-platform\frontend
npm run dev
```

然后在浏览器打开 `http://127.0.0.1:5173`。本地开发时前端将 `/api` 和 `/broadcasting` 代理到 `http://127.0.0.1:8000`，因此 `frontend/.env` 中的 `VITE_API_BASE_URL` 应保持为空。

## 环境变量

从各自的样例文件创建本地环境文件：

```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

### 前端

| 变量 | 本地开发 | 分离域名部署示例 |
| --- | --- | --- |
| `VITE_API_BASE_URL` | 留空 | `https://api.example.com` |
| `VITE_WS_URL` | `ws://127.0.0.1:8080` | `wss://ws.example.com` |
| `VITE_REVERB_APP_KEY` | 与后端 `REVERB_APP_KEY` 一致 | 与后端一致 |

Vite 环境变量会在构建时写入静态资源；修改后需要重新运行 `npm run build`。

### 后端

| 变量 | 用途 |
| --- | --- |
| `FRONTEND_URLS` | 允许访问 API 与广播鉴权接口的前端来源，多个来源用英文逗号分隔。 |
| `REVERB_ALLOWED_ORIGINS` | 允许建立 Reverb 连接的前端来源，生产环境必须限制为实际站点来源。 |
| `SESSION_SECURE_COOKIE` | HTTPS 部署时设为 `true`。 |
| `REVERB_SERVER_HOST` / `REVERB_SERVER_PORT` | Reverb 服务的监听地址与端口。 |

生产示例：

```dotenv
FRONTEND_URLS=https://chess.example.com
REVERB_ALLOWED_ORIGINS=https://chess.example.com
SESSION_SECURE_COOKIE=true
REVERB_SCHEME=https
```

## 生产构建和 Laravel 优化

构建 Vue 静态资源：

```powershell
cd F:\Codex-projects\chess-web-platform\frontend
npm ci
npm run typecheck
npm run build
```

将 `frontend/dist` 部署为静态站点文件。部署 Laravel 后执行：

```powershell
cd F:\Codex-projects\chess-web-platform\backend
$env:PHPRC = (Resolve-Path 'php-cli.ini').Path
php artisan migrate --force
php artisan config:cache
php artisan route:cache
php artisan view:cache
```

> **不要运行 `php artisan migrate:fresh`。** 它会删除现有数据库表和数据。

## Nginx 反向代理示例

以下仅展示关键结构；域名、证书和 PHP-FPM 地址需按实际环境替换。

```nginx
server {
    listen 443 ssl;
    server_name chess.example.com;
    root /var/www/xchess/frontend/dist;

    location / {
        try_files $uri $uri/ /index.html;
    }
}

server {
    listen 443 ssl;
    server_name api.example.com;
    root /var/www/xchess/backend/public;

    location / {
        try_files $uri $uri/ /index.php?$query_string;
    }

    location ~ \.php$ {
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME $document_root$fastcgi_script_name;
        fastcgi_pass unix:/run/php/php8.3-fpm.sock;
    }
}

server {
    listen 443 ssl;
    server_name ws.example.com;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "Upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Reverb、调度器应交由 systemd、Supervisor 或容器编排持续守护，而不是只依赖一个临时终端。

## 联调检查清单

1. 打开前端，注册或登录两个账号。
2. 两个账号进入匹配队列，确认双方进入同一对局并显示开局倒计时。
3. 双方分别落子，确认己方棋盘、对手棋盘及棋谱同步更新。
4. 浏览器开发者工具中确认 API 请求和 `/broadcasting/auth` 没有 CORS 错误，WebSocket 已连接。
5. 断开并重新进入对局，确认对局状态能从 Laravel API 恢复。