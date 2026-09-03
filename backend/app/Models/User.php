<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Laravel\Sanctum\HasApiTokens;
use Illuminate\Notifications\Notifiable;
use Illuminate\Database\Eloquent\Relations\HasMany;

class User extends Authenticatable
{
    use HasApiTokens, HasFactory, Notifiable;

    protected $fillable = ['username', 'username_key', 'password', 'avatar_id', 'profile_visibility', 'rating', 'rated_games', 'wins', 'losses', 'draws', 'opening_exit_events', 'matchmaking_blocked_until'];
    protected $hidden = ['password', 'remember_token'];
    protected function casts(): array { return ['password' => 'hashed', 'rating' => 'integer', 'rated_games' => 'integer', 'wins' => 'integer', 'losses' => 'integer', 'draws' => 'integer', 'opening_exit_events' => 'array', 'matchmaking_blocked_until' => 'immutable_datetime']; }
    public function games(): HasMany { return $this->hasMany(Game::class, 'white_user_id')->orWhere('black_user_id', $this->id); }
    public function histories(): HasMany { return $this->hasMany(GameHistory::class); }
}
