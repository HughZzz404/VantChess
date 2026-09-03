<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\GameController;
use App\Http\Controllers\Api\HistoryController;
use App\Http\Controllers\Api\MatchmakingController;
use App\Http\Controllers\Api\ProfileController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function (): void {
    Route::post('/auth/register', [AuthController::class, 'register']);
    Route::post('/auth/login', [AuthController::class, 'login']);
    Route::middleware('auth:sanctum')->group(function (): void {
        Route::post('/auth/logout', [AuthController::class, 'logout']);
        Route::get('/auth/me', [AuthController::class, 'me']);
        Route::get('/profile', [ProfileController::class, 'show']);
        Route::patch('/profile', [ProfileController::class, 'update']);
        Route::get('/history', [HistoryController::class, 'index']);
        Route::get('/matchmaking', [MatchmakingController::class, 'status']);
        Route::post('/matchmaking/queue', [MatchmakingController::class, 'queue']);
        Route::delete('/matchmaking/queue', [MatchmakingController::class, 'cancel']);
        Route::get('/games/{game}', [GameController::class, 'show']);
        Route::post('/games/{game}/opening-cancel', [GameController::class, 'openingCancel']);
    });
});