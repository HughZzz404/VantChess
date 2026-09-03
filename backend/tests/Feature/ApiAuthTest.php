<?php

namespace Tests\Feature;

use App\Models\Invitation;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ApiAuthTest extends TestCase
{
    use RefreshDatabase;

    private function makeInvitation(string $code = 'XCHESS-TEST'): Invitation
    {
        return Invitation::create(['code_hash' => hash('sha256', $code)]);
    }

    private function registerPayload(string $username = 'TestPlayer01', string $password = 'correct-horse-12', string $code = 'XCHESS-TEST'): array
    {
        return [
            'invitationCode' => $code,
            'username' => $username,
            'password' => $password,
            'acceptTerms' => true,
            'acceptFairPlay' => true,
        ];
    }

    public function test_register_requires_valid_invitation(): void
    {
        $this->postJson('/api/v1/auth/register', $this->registerPayload(code: 'NOPE-NOPE'))
            ->assertStatus(403)
            ->assertJson(['error' => 'invalid_invitation']);
    }

    public function test_register_rejects_duplicate_username(): void
    {
        $this->makeInvitation();
        $this->postJson('/api/v1/auth/register', $this->registerPayload())->assertCreated();

        $this->makeInvitation('XCHESS-SECOND');
        $this->postJson('/api/v1/auth/register', $this->registerPayload(code: 'XCHESS-SECOND'))
            ->assertStatus(409)
            ->assertJson(['error' => 'username_taken']);
    }

    public function test_register_creates_user_and_consumes_invitation(): void
    {
        $invitation = $this->makeInvitation();

        $this->postJson('/api/v1/auth/register', $this->registerPayload())
            ->assertCreated()
            ->assertJsonPath('user.username', 'TestPlayer01')
            ->assertJsonPath('user.profile.rating.value', 1200)
            ->assertJsonPath('user.profile.record.games', 0);

        $this->assertDatabaseHas('users', ['username' => 'TestPlayer01', 'username_key' => 'testplayer01']);
        $this->assertNotNull($invitation->fresh()->used_by_user_id);
    }

    public function test_register_returns_bearer_token_that_can_authenticate(): void
    {
        $this->makeInvitation();

        $response = $this->postJson('/api/v1/auth/register', $this->registerPayload());

        $response->assertCreated()->assertJsonStructure(['user', 'token']);
        $token = $response->json('token');
        $this->assertIsString($token);
        $this->withToken($token)
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('user.username', 'TestPlayer01');
    }
    public function test_login_returns_bearer_token(): void
    {
        $user = User::factory()->create(['username' => 'PlayerOne', 'password' => 'correct-horse-12']);

        $this->postJson('/api/v1/auth/login', ['username' => 'playerone', 'password' => 'correct-horse-12'])
            ->assertOk()
            ->assertJsonPath('user.username', 'PlayerOne')
            ->assertJsonStructure(['token']);
    }

    public function test_login_rejects_bad_password(): void
    {
        User::factory()->create(['username' => 'PlayerOne', 'password' => 'correct-horse-12']);

        $this->postJson('/api/v1/auth/login', ['username' => 'PlayerOne', 'password' => 'wrong-password'])
            ->assertUnauthorized()
            ->assertJson(['error' => 'invalid_credentials']);
    }

    public function test_me_requires_authentication(): void
    {
        $this->getJson('/api/v1/auth/me')->assertUnauthorized()->assertJson(['error' => 'unauthenticated']);
    }

    public function test_me_returns_profile(): void
    {
        $user = User::factory()->create(['username' => 'PlayerOne']);

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('user.id', (string) $user->id)
            ->assertJsonPath('user.username', 'PlayerOne');
    }

    public function test_logout_revokes_token(): void
    {
        $user = User::factory()->create();
        $token = $user->createToken('xchess-web')->plainTextToken;

        $this->withToken($token)->postJson('/api/v1/auth/logout')->assertNoContent();
        $this->assertCount(0, $user->tokens);
    }

    public function test_profile_show_and_update(): void
    {
        $user = User::factory()->create(['username' => 'PlayerOne']);

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/profile')
            ->assertOk()
            ->assertJsonPath('profile.username', 'PlayerOne');

        $this->actingAs($user, 'sanctum')->patchJson('/api/v1/profile', ['avatarId' => 'queen-ivory', 'visibility' => 'private'])
            ->assertOk()
            ->assertJsonPath('profile.avatar.id', 'queen-ivory')
            ->assertJsonPath('profile.visibility', 'private');
    }

    public function test_history_starts_empty(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/history')
            ->assertOk()
            ->assertJson(['history' => []]);
    }

    public function test_matchmaking_status_is_idle(): void
    {
        $user = User::factory()->create();

        $this->actingAs($user, 'sanctum')->getJson('/api/v1/matchmaking')
            ->assertOk()
            ->assertJsonPath('matchmaking.state', 'idle')
            ->assertJsonPath('timeControls.0', '3+2');
    }
    public function test_api_accepts_preflight_from_the_configured_frontend_origin(): void
    {
        $origin = config('cors.allowed_origins')[0];

        $this->withHeaders([
            'Origin' => $origin,
            'Access-Control-Request-Method' => 'POST',
            'Access-Control-Request-Headers' => 'authorization, content-type',
        ])->options('/api/v1/auth/login')
            ->assertNoContent()
            ->assertHeader('Access-Control-Allow-Origin', $origin)
            ->assertHeader('Access-Control-Allow-Credentials', 'true');
    }
}
