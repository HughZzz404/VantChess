<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void { Schema::create('games', function (Blueprint $table): void { $table->uuid('id')->primary(); $table->foreignId('white_user_id')->constrained('users'); $table->foreignId('black_user_id')->constrained('users'); $table->string('time_control', 8); $table->string('phase', 32); $table->json('board_state'); $table->json('clock_state'); $table->json('opening_state'); $table->json('draw_offer')->nullable(); $table->json('result')->nullable(); $table->timestamps(); }); }
    public function down(): void { Schema::dropIfExists('games'); }
};