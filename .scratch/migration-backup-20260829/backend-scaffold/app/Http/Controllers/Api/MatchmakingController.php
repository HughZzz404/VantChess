<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MatchmakingController
{
    public function status(Request $request): JsonResponse { return response()->json(['matchmaking' => ['state' => 'idle'], 'timeControls' => ['3+2', '5+0', '10+0']]); }
    public function queue(Request $request): JsonResponse { $request->validate(['timeControl' => ['required', 'in:3+2,5+0,10+0']]); return response()->json(['matchmaking' => ['state' => 'queued', 'timeControl' => $request->string('timeControl')->toString()]], 202); }
    public function cancel(): JsonResponse { return response()->json(['matchmaking' => ['state' => 'idle']]); }
}