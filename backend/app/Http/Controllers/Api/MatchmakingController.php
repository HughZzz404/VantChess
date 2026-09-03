<?php

namespace App\Http\Controllers\Api;

use App\Models\MatchmakingEntry;
use App\Services\GameService;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MatchmakingController
{
    private const INITIAL_RANGE = 150;
    private const RANGE_STEP = 50;
    private const RANGE_STEP_SECONDS = 10;
    private const MAX_RANGE = 500;

    public function __construct(private readonly GameService $games)
    {
    }

    public function status(Request $request): JsonResponse
    {
        $userId = $request->user()->id;

        // A successful match removes both queue entries. Check for an active game first so
        // the player who entered the queue first is redirected to the room on their next poll.
        if ($activeGame = $this->activeGameFor($userId)) {
            return response()->json([
                'matchmaking' => $this->inGameStatus($activeGame),
                'timeControls' => array_keys(GameService::TIME_CONTROLS),
            ]);
        }

        // Rating ranges expand as time passes. Retrying here lets queued players match as
        // soon as the expanded range becomes eligible, without requiring another queue click.
        if ($matchedGame = $this->matchQueuedPlayer($userId)) {
            return response()->json([
                'matchmaking' => $this->inGameStatus($matchedGame),
                'timeControls' => array_keys(GameService::TIME_CONTROLS),
            ]);
        }

        // Another player's concurrent poll may have created the game just after our match check.
        if ($activeGame = $this->activeGameFor($userId)) {
            return response()->json([
                'matchmaking' => $this->inGameStatus($activeGame),
                'timeControls' => array_keys(GameService::TIME_CONTROLS),
            ]);
        }

        $entry = MatchmakingEntry::where('user_id', $userId)->first();

        return response()->json([
            'matchmaking' => $entry ? $this->queuedStatus($entry) : ['state' => 'idle'],
            'timeControls' => array_keys(GameService::TIME_CONTROLS),
        ]);
    }

    public function queue(Request $request): JsonResponse
    {
        $data = $request->validate(['timeControl' => ['required', 'in:3+2,5+0,10+0']]);
        $user = $request->user();
        if ($user->matchmaking_blocked_until && $user->matchmaking_blocked_until->isFuture()) {
            return response()->json([
                'error' => 'matchmaking_temporarily_blocked',
                'message' => '开局取消次数过多，请稍后再试',
                'blockedUntil' => $user->matchmaking_blocked_until->toISOString(),
            ], 429);
        }
        if ($activeGame = $this->activeGameFor($user->id)) {
            return response()->json(['matchmaking' => $this->inGameStatus($activeGame)]);
        }

        $entry = DB::transaction(function () use ($data, $user): MatchmakingEntry {
            $ownEntry = MatchmakingEntry::where('user_id', $user->id)->lockForUpdate()->first();
            if ($ownEntry && $ownEntry->time_control !== $data['timeControl']) {
                $ownEntry->delete();
                $ownEntry = null;
            }

            return $ownEntry ?? MatchmakingEntry::create([
                'user_id' => $user->id,
                'time_control' => $data['timeControl'],
                'rating' => $user->rating,
                'queued_at' => CarbonImmutable::now(),
            ]);
        });

        if ($game = $this->matchQueuedPlayer($user->id)) {
            return response()->json(['matchmaking' => [
                'state' => 'matched',
                'gameId' => $game->id,
                'readyRoom' => ['gameId' => $game->id],
            ]]);
        }

        if ($activeGame = $this->activeGameFor($user->id)) {
            return response()->json(['matchmaking' => $this->inGameStatus($activeGame)]);
        }

        $entry->refresh();
        return response()->json(['matchmaking' => $this->queuedStatus($entry)], 202);
    }
    public function cancel(Request $request): JsonResponse
    {
        MatchmakingEntry::where('user_id', $request->user()->id)->delete();
        return response()->json(['matchmaking' => ['state' => 'idle']]);
    }

    private function matchQueuedPlayer(int $userId): ?\App\Models\Game
    {
        return DB::transaction(function () use ($userId): ?\App\Models\Game {
            $ownEntry = MatchmakingEntry::where('user_id', $userId)->lockForUpdate()->first();
            if (! $ownEntry) {
                return null;
            }

            $now = CarbonImmutable::now();
            $candidates = MatchmakingEntry::where('time_control', $ownEntry->time_control)
                ->where('user_id', '!=', $userId)
                ->lockForUpdate()
                ->orderBy('queued_at')
                ->get();

            foreach ($candidates as $candidate) {
                $range = $this->ratingRangeAt($candidate, $now);
                if (abs($candidate->rating - $ownEntry->rating) > $range) {
                    continue;
                }

                $opponent = $candidate->user()->lockForUpdate()->first();
                if (! $opponent || ($opponent->matchmaking_blocked_until && $opponent->matchmaking_blocked_until->isFuture())) {
                    $candidate->delete();
                    continue;
                }

                $ownEntry->delete();
                $candidate->delete();
                $user = $ownEntry->user()->lockForUpdate()->first();
                if (! $user) {
                    return null;
                }

                [$white, $black] = random_int(0, 1) === 0 ? [$user, $opponent] : [$opponent, $user];
                return $this->games->createFromMatch($ownEntry->time_control, $white, $black);
            }

            return null;
        });
    }

    private function inGameStatus(\App\Models\Game $game): array
    {
        return [
            'state' => 'in-game',
            'gameId' => $game->id,
            'readyRoom' => ['gameId' => $game->id],
        ];
    }

    private function ratingRangeAt(MatchmakingEntry $entry, CarbonImmutable $now): int
    {
        $wait = max(0, $entry->queued_at->diffInSeconds($now));

        return min(self::MAX_RANGE, self::INITIAL_RANGE + intdiv($wait, self::RANGE_STEP_SECONDS) * self::RANGE_STEP);
    }
    private function queuedStatus(MatchmakingEntry $entry): array
    {
        $now = CarbonImmutable::now();
        $wait = max(0, $entry->queued_at->diffInSeconds($now));

        return [
            'state' => 'queued',
            'timeControl' => $entry->time_control,
            'timeControlLabel' => GameService::TIME_CONTROLS[$entry->time_control]['label'],
            'waitSeconds' => $wait,
            'ratingRange' => $this->ratingRangeAt($entry, $now),
        ];
    }

    private function activeGameFor(int $userId): ?\App\Models\Game
    {
        return \App\Models\Game::where('phase', '!=', 'finished')->where(function ($query) use ($userId): void {
            $query->where('white_user_id', $userId)->orWhere('black_user_id', $userId);
        })->latest('created_at')->first();
    }
}
