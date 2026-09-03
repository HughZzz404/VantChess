<?php

namespace App\Http\Controllers\Api;

use App\Models\Game;
use App\Services\GameService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class GameController
{
    public function __construct(private readonly GameService $games)
    {
    }

    public function show(Request $request, string $game): JsonResponse
    {
        $model = Game::find($game);
        if (! $model || ! $this->isPlayer($model, $request)) {
            return $this->error('game_not_found', '找不到这盘棋', 404);
        }

        return response()->json($this->games->view($model, $request->user()));
    }

    public function connect(Request $request, string $game): JsonResponse
    {
        return $this->connectionAction($request, $game, fn (Game $model) => $this->games->connect($model, $request->user()));
    }

    public function disconnect(Request $request, string $game): JsonResponse
    {
        return $this->connectionAction($request, $game, fn (Game $model) => $this->games->disconnect($model, $request->user()));
    }

    public function disconnectClaim(Request $request, string $game): JsonResponse
    {
        $data = $request->validate(['decision' => ['required', 'in:win,draw']]);
        return $this->connectionAction($request, $game, fn (Game $model) => $this->games->disconnectClaim($model, $request->user(), $data['decision']));
    }

    public function legalMoves(Request $request, string $game): JsonResponse
    {
        $model = Game::find($game);
        if (! $model || ! $this->isPlayer($model, $request)) {
            return $this->error('game_not_found', '找不到这盘棋', 404);
        }
        $data = $request->validate(['from' => ['required', 'string', 'regex:/^[a-h][1-8]$/']]);

        return response()->json(['targets' => $this->games->legalTargets($model, $data['from'])]);
    }

    public function move(Request $request, string $game): JsonResponse
    {
        $model = Game::find($game);
        if (! $model || ! $this->isPlayer($model, $request)) {
            return $this->error('game_not_found', '找不到这盘棋', 404);
        }
        $data = $request->validate([
            'from' => ['required', 'string', 'regex:/^[a-h][1-8]$/'],
            'to' => ['required', 'string', 'regex:/^[a-h][1-8]$/'],
            'promotion' => ['nullable', 'string', 'in:q,r,b,n'],
            'version' => ['required', 'integer', 'min:0'],
        ]);
        $result = $this->games->makeMove($model, $request->user(), $data);
        if (! ($result['ok'] ?? false)) {
            return $this->error($result['error'] ?? 'move_rejected', $this->message($result['error'] ?? ''), 409, $result);
        }

        return response()->json(['ok' => true, 'game' => $this->games->view($model->fresh(), $request->user())['game']]);
    }

    public function openingCancel(Request $request, string $game): JsonResponse
    {
        $model = Game::find($game);
        if (! $model || ! $this->isPlayer($model, $request)) {
            return $this->error('game_not_found', '找不到这盘棋', 404);
        }
        $result = $this->games->openingCancel($model, $request->user());
        if (! ($result['ok'] ?? false)) {
            return $this->error($result['error'] ?? 'opening_cancel_rejected', $this->message($result['error'] ?? ''), 409, $result);
        }

        return response()->json($result);
    }

    public function resign(Request $request, string $game): JsonResponse
    {
        return $this->action($request, $game, fn (Game $model) => $this->games->resign($model, $request->user()));
    }

    public function drawOffer(Request $request, string $game): JsonResponse
    {
        return $this->action($request, $game, fn (Game $model) => $this->games->drawOffer($model, $request->user()));
    }

    public function drawAccept(Request $request, string $game): JsonResponse
    {
        return $this->action($request, $game, fn (Game $model) => $this->games->drawAccept($model, $request->user()));
    }

    public function drawClaim(Request $request, string $game): JsonResponse
    {
        return $this->action($request, $game, fn (Game $model) => $this->games->drawClaim($model, $request->user()));
    }

    private function connectionAction(Request $request, string $game, callable $callback): JsonResponse
    {
        $model = Game::find($game);
        if (! $model || ! $this->isPlayer($model, $request)) {
            return $this->error('game_not_found', '找不到这盘棋', 404);
        }
        $result = $callback($model);
        if (! ($result['ok'] ?? false)) {
            return $this->error($result['error'] ?? 'connection_action_rejected', $this->message($result['error'] ?? ''), 409, $result);
        }
        return response()->json($result);
    }

    private function action(Request $request, string $game, callable $callback): JsonResponse
    {
        $model = Game::find($game);
        if (! $model || ! $this->isPlayer($model, $request)) {
            return $this->error('game_not_found', '找不到这盘棋', 404);
        }
        $result = $callback($model);
        if (! ($result['ok'] ?? false)) {
            return $this->error($result['error'] ?? 'action_rejected', $this->message($result['error'] ?? ''), 409, $result);
        }

        return response()->json($result);
    }

    private function isPlayer(Game $game, Request $request): bool
    {
        $user = $request->user();
        return $user && ($game->white_user_id === $user->id || $game->black_user_id === $user->id);
    }

    private function error(string $code, string $message, int $status, array $extra = []): JsonResponse
    {
        return response()->json(['error' => $code, 'message' => $message, ...$extra], $status);
    }

    private function message(string $code): string
    {
        return [
            'game_finished' => '棋局已经结束',
            'not_your_turn' => '还没轮到你走棋',
            'stale_game_state' => '棋盘状态已更新，请重试',
            'illegal_move' => '这步棋不合法',
            'promotion_required' => '升变时必须选择棋子',
            'clock_expired' => '棋钟已耗尽',
            'player_disconnected' => '你已断线，请重新连接后再走棋。',
            'game_not_formal' => '正式棋局尚未开始',
            'draw_offer_pending' => '已有一个待处理的和棋请求',
            'draw_offer_missing' => '没有待处理的和棋请求',
            'draw_claim_not_available' => '当前还不能申请和棋',
            'opening_move_already_made' => '你已经完成开局第一步',
            'opening_preparation_complete' => '开局准备阶段已经结束',
            'disconnect_claim_not_available' => '当前还不能裁决断线对手',
            'invalid_disconnect_decision' => '无效的断线裁决',
        ][$code] ?? '操作被服务器拒绝';
    }
}
