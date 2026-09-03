<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class GameController
{
    public function show(string $game): JsonResponse { return response()->json(['error' => 'game_migration_pending', 'gameId' => $game], 501); }
    public function openingCancel(string $game): JsonResponse { return response()->json(['error' => 'game_migration_pending', 'gameId' => $game], 501); }
}