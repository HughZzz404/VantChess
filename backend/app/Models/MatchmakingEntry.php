<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MatchmakingEntry extends Model
{
    protected $fillable = ['user_id', 'time_control', 'rating', 'queued_at'];
    protected function casts(): array { return ['rating' => 'integer', 'queued_at' => 'datetime']; }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
