<?php

use App\Models\Game;
use Illuminate\Support\Facades\Broadcast;

Broadcast::channel('game.{gameId}.{recipientUserId}', function ($user, string $gameId, string $recipientUserId): bool {
    return (string) $user->id === $recipientUserId
        && Game::whereKey($gameId)->where(function ($query) use ($user): void {
            $query->where('white_user_id', $user->id)->orWhere('black_user_id', $user->id);
        })->exists();
});
