<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Game extends Model
{
    public $incrementing = false;
    protected $keyType = 'string';
    protected $fillable = ['id', 'white_user_id', 'black_user_id', 'time_control', 'phase', 'board_state', 'result', 'clock_state', 'connection_state', 'opening_state', 'draw_offer'];
    protected function casts(): array { return ['board_state' => 'array', 'result' => 'array', 'clock_state' => 'array', 'connection_state' => 'array', 'opening_state' => 'array', 'draw_offer' => 'array']; }
    public function white(): BelongsTo { return $this->belongsTo(User::class, 'white_user_id'); }
    public function black(): BelongsTo { return $this->belongsTo(User::class, 'black_user_id'); }
}
