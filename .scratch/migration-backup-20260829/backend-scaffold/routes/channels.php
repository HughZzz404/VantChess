<?php

use App\Models\Game;
use Illuminate\Support\Facades\Broadcast;

Broadcast::channel('private-game.{gameId}', function ($user, string $gameId): bool {
    return Game::whereKey($gameId)->where(function ($query) use ($user): void {
        $query->where('white_user_id', $user->id)->orWhere('black_user_id', $user->id);
    })->exists();
});