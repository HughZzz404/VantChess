<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;
use Illuminate\Notifications\Notifiable;
use Illuminate\Database\Eloquent\Relations\HasMany;

class User extends Authenticatable
{
    use HasApiTokens, Notifiable;

    protected $fillable = ['username', 'username_key', 'password', 'avatar_id', 'profile_visibility', 'rating', 'rated_games', 'wins', 'losses', 'draws'];
    protected $hidden = ['password', 'remember_token'];
    protected function casts(): array { return ['password' => 'hashed', 'rating' => 'integer', 'rated_games' => 'integer', 'wins' => 'integer', 'losses' => 'integer', 'draws' => 'integer']; }
    public function games(): HasMany { return $this->hasMany(Game::class, 'white_user_id')->orWhere('black_user_id', $this->id); }
    public function histories(): HasMany { return $this->hasMany(GameHistory::class); }
}