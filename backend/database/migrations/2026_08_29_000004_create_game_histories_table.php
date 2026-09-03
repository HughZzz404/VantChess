<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void { Schema::create('game_histories', function (Blueprint $table): void { $table->id(); $table->foreignId('user_id')->constrained('users'); $table->uuid('game_id'); $table->foreignId('opponent_user_id')->constrained('users'); $table->string('opponent_username', 24); $table->string('color', 5); $table->string('result', 5); $table->string('result_token', 7); $table->string('reason', 64); $table->string('time_control', 8); $table->json('moves'); $table->unsignedInteger('rating_before'); $table->unsignedInteger('rating_after'); $table->integer('rating_delta'); $table->unsignedTinyInteger('k_factor'); $table->timestamp('played_at'); $table->text('pgn'); $table->index(['user_id', 'played_at']); }); }
    public function down(): void { Schema::dropIfExists('game_histories'); }
};