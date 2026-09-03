<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void { Schema::create('users', function (Blueprint $table): void { $table->id(); $table->string('username', 24)->unique(); $table->string('username_key', 24)->unique(); $table->string('password'); $table->string('avatar_id', 32)->default('knight-gold'); $table->enum('profile_visibility', ['public', 'private'])->default('public'); $table->unsignedInteger('rating')->default(1200); $table->unsignedInteger('rated_games')->default(0); $table->unsignedInteger('wins')->default(0); $table->unsignedInteger('losses')->default(0); $table->unsignedInteger('draws')->default(0); $table->timestamp('matchmaking_blocked_until')->nullable(); $table->timestamps(); }); }
    public function down(): void { Schema::dropIfExists('users'); }
};