<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class GameHistory extends Model
{
    public $timestamps = false;
    protected $fillable = ['user_id', 'game_id', 'opponent_user_id', 'opponent_username', 'color', 'result', 'result_token', 'reason', 'time_control', 'moves', 'rating_before', 'rating_after', 'rating_delta', 'k_factor', 'played_at', 'pgn'];
    protected function casts(): array { return ['moves' => 'array', 'played_at' => 'datetime', 'rating_before' => 'integer', 'rating_after' => 'integer', 'rating_delta' => 'integer', 'k_factor' => 'integer']; }
    public function user(): BelongsTo { return $this->belongsTo(User::class); }
}