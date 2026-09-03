<?php

use App\Models\Game;
use App\Services\GameService;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('games:process-timeouts', function (GameService $games): void {
    $expired = 0;

    Game::query()
        ->whereIn('phase', ['opening-preparation', 'standard-play'])
        ->orderBy('created_at')
        ->each(function (Game $game) use ($games, &$expired): void {
            if ($games->processExpired($game)) {
                $expired++;
            }
        });

    $this->info("Processed {$expired} expired game(s).");
})->purpose('Settle opening-preparation and chess-clock timeouts.');

Schedule::command('games:process-timeouts')
    ->everySecond()
    ->withoutOverlapping();