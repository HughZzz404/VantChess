<?php

namespace Database\Factories;

use App\Models\User;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

/**
 * @extends Factory<User>
 */
class UserFactory extends Factory
{
    protected static ?string $password;

    /**
     * Define the model's default state.
     *
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'username' => fn () => fake()->unique()->userName(),
            'username_key' => fn (array $attributes) => Str::lower($attributes['username'] ?? fake()->unique()->userName()),
            'password' => static::$password ??= Hash::make('password'),
            'avatar_id' => 'knight-gold',
            'profile_visibility' => 'public',
            'rating' => 1200,
            'rated_games' => 0,
            'wins' => 0,
            'losses' => 0,
            'draws' => 0,
        ];
    }
}
