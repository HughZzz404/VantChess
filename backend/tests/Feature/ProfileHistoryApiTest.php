<?php

namespace Tests\Feature;

use App\Models\GameHistory;
use App\Models\User;
use App\Services\GameService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProfileHistoryApiTest extends TestCase
{
    use RefreshDatabase;

    private function createHistory(User $user, User $opponent, array $overrides = []): GameHistory
    {
        return GameHistory::create([
            'user_id' => $user->id,
            'game_id' => (string) Str::uuid(),
            'opponent_user_id' => $opponent->id,
            'opponent_username' => $opponent->username,
            'color' => 'white',
            'result' => 'win',
            'result_token' => '1-0',
            'reason' => 'checkmate',
            'time_control' => '3+2',
            'moves' => ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'],
            'rating_before' => 1200,
            'rating_after' => 1216,
            'rating_delta' => 16,
            'k_factor' => 40,
            'played_at' => CarbonImmutable::parse('2026-08-30 10:00:00'),
            'pgn' => "[Result \"1-0\"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0",
            ...$overrides,
        ]);
    }

    public function test_owner_can_read_complete_history_with_replay_and_settlement_data(): void
    {
        $owner = User::factory()->create(['username' => 'HistoryOwner', 'username_key' => 'historyowner']);
        $opponent = User::factory()->create(['username' => 'HistoryOpponent', 'username_key' => 'historyopponent']);
        $otherUser = User::factory()->create();
        $this->createHistory($owner, $opponent);
        $this->createHistory($otherUser, $opponent, ['played_at' => CarbonImmutable::parse('2026-08-30 11:00:00')]);

        $this->actingAs($owner, 'sanctum')->getJson('/api/v1/history')
            ->assertOk()
            ->assertJsonCount(1, 'history')
            ->assertJsonPath('history.0.opponent.username', 'HistoryOpponent')
            ->assertJsonPath('history.0.moves.0', 'e4')
            ->assertJsonPath('history.0.rating.before', 1200)
            ->assertJsonPath('history.0.rating.after', 1216)
            ->assertJsonPath('history.0.rating.delta', 16)
            ->assertJsonPath('history.0.pgn', "[Result \"1-0\"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0")
            ->assertJsonMissingPath('history.0.user_id')
            ->assertJsonMissingPath('history.0.opponent_user_id');
    }

    public function test_public_profile_shows_competitive_snapshot_and_recent_game_summaries(): void
    {
        $viewer = User::factory()->create();
        $player = User::factory()->create([
            'username' => 'PublicPlayer',
            'username_key' => 'publicplayer',
            'avatar_id' => 'queen-ivory',
            'rating' => 1432,
            'rated_games' => 14,
            'wins' => 8,
            'losses' => 4,
            'draws' => 2,
            'profile_visibility' => 'public',
        ]);
        $opponent = User::factory()->create(['username' => 'RecentOpponent', 'username_key' => 'recentopponent']);
        $history = $this->createHistory($player, $opponent);

        $this->actingAs($viewer, 'sanctum')->getJson('/api/v1/players/PublicPlayer')
            ->assertOk()
            ->assertJsonPath('profile.username', 'PublicPlayer')
            ->assertJsonPath('profile.avatar.id', 'queen-ivory')
            ->assertJsonPath('profile.rating.value', 1432)
            ->assertJsonPath('profile.rating.label', '稳定等级分')
            ->assertJsonPath('profile.record.wins', 8)
            ->assertJsonPath('recentGames.0.gameId', $history->game_id)
            ->assertJsonPath('recentGames.0.opponent.username', 'RecentOpponent')
            ->assertJsonPath('recentGames.0.rating.delta', 16)
            ->assertJsonMissingPath('recentGames.0.pgn')
            ->assertJsonMissingPath('recentGames.0.moves');
    }

    public function test_private_profile_rejects_full_access_but_game_opponent_card_keeps_required_identity(): void
    {
        $viewer = User::factory()->create(['username' => 'ViewerPlayer', 'username_key' => 'viewerplayer']);
        $privatePlayer = User::factory()->create([
            'username' => 'PrivatePlayer',
            'username_key' => 'privateplayer',
            'avatar_id' => 'bishop-gold',
            'rating' => 1370,
            'profile_visibility' => 'private',
        ]);

        $this->actingAs($viewer, 'sanctum')->getJson('/api/v1/players/PrivatePlayer')
            ->assertForbidden()
            ->assertJson(['error' => 'profile_private']);

        $this->actingAs($privatePlayer, 'sanctum')->getJson('/api/v1/players/PrivatePlayer')
            ->assertOk()
            ->assertJsonPath('profile.username', 'PrivatePlayer');

        $game = app(GameService::class)->createFromMatch('3+2', $viewer, $privatePlayer);
        $this->actingAs($viewer, 'sanctum')->getJson('/api/v1/games/'.$game->id)
            ->assertOk()
            ->assertJsonPath('game.opponent.username', 'PrivatePlayer')
            ->assertJsonPath('game.opponent.avatar.id', 'bishop-gold')
            ->assertJsonPath('game.opponent.rating.value', 1370);
    }
}