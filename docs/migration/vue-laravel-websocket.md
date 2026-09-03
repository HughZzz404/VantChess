# Frontend/backend migration status

## Completed in this slice

- Added `frontend/`: Vue 3 + Vite + Pinia + Vue Router + TypeScript.
- Installed frontend dependencies and generated a working production bundle.
- Added independent Vue routes and views for registration, login, profile, matchmaking, and game.
- Added typed `/api/v1` client, bearer-token storage seam, auth store, and route guards.
- Replaced the placeholder Vue game view with a typed board-first game shell: 8x8 board, square coordinates, player colors, move targets, drag/click move intents, clocks, opening preparation, notation, resignation/draw actions, result and PGN controls.
- Added `backend/`: Laravel Composer target for PHP 8.2+, Sanctum, and Reverb.
- Added Laravel API routes, private game channel authorization, user/invitation/game/history/matchmaking models and initial database migrations.
- Added first Laravel auth/profile/history/matchmaking/game controller implementations and explicit migration-pending responses for game endpoints.

## Verification

- `composer validate --no-check-publish --working-dir backend --no-check-all` passes.
- `frontend/npm run typecheck` passes.
- `frontend/npm run build` passes.
- Root `npm run check` passes: 23 Node reference tests and static build.

## Blocking environment fact

On August 29, 2026, the local PHP CLI is 7.3.9 and Docker Engine is not running. Composer installation for the Laravel target cannot proceed until PHP 8.2+ is installed or a PHP 8.2+ container/runner is available. The Node implementation is intentionally retained as the executable behavior reference during this gap.

## Next migration slice

After the PHP runtime is available: generate/complete the Laravel application shell, install Composer dependencies, run migrations, add feature tests for `/api/v1/auth/*`, wire Sanctum/CORS/CSRF, then point the Vue auth views at the running Laravel API. Matchmaking, chess authority, clocks, Elo, history, and reconnect behavior follow only after those parity tests are green.