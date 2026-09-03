<?php

namespace App\Support;

use App\Models\GameHistory;

class HistoryEntryPresenter
{
    public static function forOwner(GameHistory $history): array
    {
        return [
            ...self::base($history),
            'moves' => $history->moves ?? [],
            'rating' => [
                'before' => $history->rating_before,
                'after' => $history->rating_after,
                'delta' => $history->rating_delta,
                'kFactor' => $history->k_factor,
            ],
            'pgn' => $history->pgn,
        ];
    }

    public static function forPublic(GameHistory $history): array
    {
        return [
            ...self::base($history),
            'rating' => [
                'after' => $history->rating_after,
                'delta' => $history->rating_delta,
            ],
        ];
    }

    private static function base(GameHistory $history): array
    {
        return [
            'gameId' => $history->game_id,
            'opponent' => ['username' => $history->opponent_username],
            'color' => $history->color,
            'result' => $history->result,
            'resultToken' => $history->result_token,
            'reason' => $history->reason,
            'timeControl' => $history->time_control,
            'playedAt' => $history->played_at?->toISOString(),
        ];
    }
}
