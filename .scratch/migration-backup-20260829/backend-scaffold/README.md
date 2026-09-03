# Laravel API migration target

The Laravel target is intentionally pinned to PHP 8.2+ because the selected Laravel/Reverb stack is not compatible with the machine's installed PHP 7.3.9 runtime.

After upgrading PHP or using a PHP 8.2+ container:

```powershell
cd backend
composer install
php artisan key:generate
php artisan migrate
php artisan serve --host=127.0.0.1 --port=8000
php artisan reverb:start
```

The first vertical slice exposes `/api/v1` contracts for authentication, profile, history, matchmaking, and game access. The Node service remains available on port 3000 until parity and migration tests are complete.