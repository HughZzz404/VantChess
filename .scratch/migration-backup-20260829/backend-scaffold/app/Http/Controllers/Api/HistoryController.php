<?php

namespace App\Http\Controllers\Api;

use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class HistoryController
{
    public function index(Request $request): JsonResponse { return response()->json(['history' => $request->user()->histories()->latest('played_at')->get()]); }
}