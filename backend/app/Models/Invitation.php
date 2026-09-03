<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Invitation extends Model
{
    use HasFactory;

    public $timestamps = false;
    protected $fillable = ['code_hash', 'used_at', 'used_by_user_id'];
    protected function casts(): array { return ['used_at' => 'datetime']; }
    public function user(): BelongsTo { return $this->belongsTo(User::class, 'used_by_user_id'); }
}
