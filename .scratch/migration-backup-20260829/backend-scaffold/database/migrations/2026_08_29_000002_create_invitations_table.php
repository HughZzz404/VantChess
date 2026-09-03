<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void { Schema::create('invitations', function (Blueprint $table): void { $table->id(); $table->string('code_hash', 128)->unique(); $table->timestamp('used_at')->nullable(); $table->foreignId('used_by_user_id')->nullable()->constrained('users')->nullOnDelete(); }); }
    public function down(): void { Schema::dropIfExists('invitations'); }
};