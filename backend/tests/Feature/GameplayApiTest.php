<?php

namespace Tests\Feature;

use App\Models\Game;
use App\Models\MatchmakingEntry;
use App\Models\User;
use App\Services\GameService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class GameplayApiTest extends TestCase
{
    use RefreshDatabase;

    private function createGame(): array
    {
        $white = User::factory()->create(['username' => 'WhitePlayer', 'username_key' => 'whiteplayer']);
        $black = User::factory()->create(['username' => 'BlackPlayer', 'username_key' => 'blackplayer']);
        $game = app(GameService::class)->createFromMatch('3+2', $white, $black);
        return [$white, $black, $game];
    }

    public function test_queued_players_are_matched_and_can_load_their_game(): void
    {
        $first = User::factory()->create(['username' => 'FirstPlayer', 'username_key' => 'firstplayer']);
        $second = User::factory()->create(['username' => 'SecondPlayer', 'username_key' => 'secondplayer']);

        $this->actingAs($first, 'sanctum')->postJson('/api/v1/matchmaking/queue', ['timeControl' => '3+2'])
            ->assertStatus(202)->assertJsonPath('matchmaking.state', 'queued')->assertJsonPath('matchmaking.ratingRange', 150);
        $response = $this->actingAs($second, 'sanctum')->postJson('/api/v1/matchmaking/queue', ['timeControl' => '3+2'])
            ->assertOk()->assertJsonPath('matchmaking.state', 'matched');
        $gameId = $response->json('matchmaking.gameId');

        $this->assertDatabaseCount('matchmaking_entries', 0);
        $this->actingAs($first, 'sanctum')->getJson('/api/v1/games/'.$gameId)
            ->assertOk()->assertJsonPath('game.phase', 'opening-preparation')->assertJsonPath('game.version', 0);
    }

    public function test_first_queued_player_is_redirected_to_the_matched_game_when_polling_status(): void
    {
        $first = User::factory()->create(['username' => 'FirstPlayer', 'username_key' => 'firstplayer']);
        $second = User::factory()->create(['username' => 'SecondPlayer', 'username_key' => 'secondplayer']);

        $this->actingAs($first, 'sanctum')
            ->postJson('/api/v1/matchmaking/queue', ['timeControl' => '3+2'])
            ->assertStatus(202)
            ->assertJsonPath('matchmaking.state', 'queued');

        $matched = $this->actingAs($second, 'sanctum')
            ->postJson('/api/v1/matchmaking/queue', ['timeControl' => '3+2'])
            ->assertOk()
            ->assertJsonPath('matchmaking.state', 'matched');

        $this->actingAs($first, 'sanctum')
            ->getJson('/api/v1/matchmaking')
            ->assertOk()
            ->assertJsonPath('matchmaking.state', 'in-game')
            ->assertJsonPath('matchmaking.gameId', $matched->json('matchmaking.gameId'));
    }
    public function test_status_matches_queued_players_when_the_rating_range_has_expanded(): void
    {
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-08-29 15:32:00'));

        try {
            $first = User::factory()->create(['username' => 'FirstPlayer', 'username_key' => 'firstplayer', 'rating' => 1254]);
            $second = User::factory()->create(['username' => 'SecondPlayer', 'username_key' => 'secondplayer', 'rating' => 1054]);
            $queuedAt = CarbonImmutable::now()->subSeconds(11);

            MatchmakingEntry::create(['user_id' => $first->id, 'time_control' => '3+2', 'rating' => $first->rating, 'queued_at' => $queuedAt]);
            MatchmakingEntry::create(['user_id' => $second->id, 'time_control' => '3+2', 'rating' => $second->rating, 'queued_at' => $queuedAt]);

            $firstStatus = $this->actingAs($first, 'sanctum')
                ->getJson('/api/v1/matchmaking')
                ->assertOk()
                ->assertJsonPath('matchmaking.state', 'in-game');
            $gameId = $firstStatus->json('matchmaking.gameId');

            $this->assertDatabaseCount('matchmaking_entries', 0);
            $this->actingAs($second, 'sanctum')
                ->getJson('/api/v1/matchmaking')
                ->assertOk()
                ->assertJsonPath('matchmaking.state', 'in-game')
                ->assertJsonPath('matchmaking.gameId', $gameId);
        } finally {
            CarbonImmutable::setTestNow();
        }
    }
    public function test_opening_moves_transition_to_standard_play_and_start_clock(): void
    {
        [$white, $black, $game] = $this->createGame();
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e2', 'to' => 'e4', 'version' => 0])
            ->assertOk()->assertJsonPath('game.phase', 'opening-preparation')->assertJsonPath('game.version', 1);
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e7', 'to' => 'e5', 'version' => 1])
            ->assertOk()->assertJsonPath('game.phase', 'standard-play')->assertJsonPath('game.clock.activeColor', 'white');
    }

    public function test_opening_cancel_keeps_a_terminal_game_and_applies_no_rating(): void
    {
        [$white, , $game] = $this->createGame();

        $this->actingAs($white, 'sanctum')
            ->postJson('/api/v1/games/'.$game->id.'/opening-cancel')
            ->assertOk()
            ->assertJsonPath('ok', true);

        $finished = Game::findOrFail($game->id);
        $this->assertSame('finished', $finished->phase);
        $this->assertSame('opening-cancelled', $finished->result['reason']);
        $this->assertDatabaseCount('game_histories', 0);
        $this->assertDatabaseHas('users', ['id' => $white->id, 'rated_games' => 0]);
    }
    public function test_timeout_command_finishes_an_expired_standard_game(): void
    {
        [$white, $black, $game] = $this->createGame();
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e2', 'to' => 'e4', 'version' => 0]);
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e7', 'to' => 'e5', 'version' => 1]);

        $expiredAt = CarbonImmutable::now()->subSecond()->toISOString();
        $game->refresh();
        $clock = $game->clock_state;
        $clock['whiteMs'] = 1;
        $clock['activeColor'] = 'white';
        $clock['turnStartedAt'] = $expiredAt;
        $game->clock_state = $clock;
        $game->save();

        $this->artisan('games:process-timeouts')->assertSuccessful();

        $this->assertDatabaseHas('games', ['id' => $game->id, 'phase' => 'finished']);
        $this->assertSame('black', Game::findOrFail($game->id)->result['winner']);
        $this->assertSame('timeout', Game::findOrFail($game->id)->result['reason']);
    }

    public function test_timeout_command_finishes_an_expired_opening_preparation_without_rating_it(): void
    {
        [, , $game] = $this->createGame();
        $game->opening_state = [
            'firstMoves' => ['white' => false, 'black' => false],
            'deadlines' => ['white' => CarbonImmutable::now()->subSecond()->toISOString(), 'black' => null],
            'formalStartedAt' => null,
        ];
        $game->save();

        $this->artisan('games:process-timeouts')->assertSuccessful();

        $finished = Game::findOrFail($game->id);
        $this->assertSame('finished', $finished->phase);
        $this->assertSame('opening-timeout', $finished->result['reason']);
        $this->assertDatabaseCount('game_histories', 0);
        $this->assertDatabaseHas('users', ['id' => $finished->white_user_id, 'rated_games' => 0]);
    }
    public function test_move_endpoint_rejects_stale_versions(): void
    {
        [$white, , $game] = $this->createGame();
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e2', 'to' => 'e4', 'version' => 10])
            ->assertStatus(409)->assertJsonPath('error', 'stale_game_state');
    }

    public function test_a_non_player_cannot_read_or_play_a_game(): void
    {
        [, , $game] = $this->createGame();
        $spectator = User::factory()->create(['username' => 'Spectator', 'username_key' => 'spectator']);
        $this->actingAs($spectator, 'sanctum')->getJson('/api/v1/games/'.$game->id)->assertNotFound();
        $this->actingAs($spectator, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e2', 'to' => 'e4', 'version' => 0])->assertNotFound();
    }
    public function test_players_can_connect_disconnect_and_reconnect_during_standard_play(): void
    {
        [$white, $black, $game] = $this->createGame();
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e2', 'to' => 'e4', 'version' => 0]);
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e7', 'to' => 'e5', 'version' => 1]);

        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect')
            ->assertOk()->assertJsonPath('connection.youConnected', true);
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect')
            ->assertOk()->assertJsonPath('connection.youConnected', true);
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/disconnect')
            ->assertOk()->assertJsonPath('connection.youConnected', false)->assertJsonPath('connection.opponentConnected', true);

        $state = Game::findOrFail($game->id)->connection_state;
        $this->assertFalse($state['black']['connected']);
        $this->assertNotNull($state['black']['claimableAt']);
        $this->assertNotNull($state['black']['autoForfeitAt']);

        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect')
            ->assertOk()->assertJsonPath('connection.youConnected', true)
            ->assertJsonPath('connection.opponentConnected', true);
        $state = Game::findOrFail($game->id)->connection_state;
        $this->assertNull($state['black']['claimableAt']);
    }

    public function test_disconnect_claim_is_blocked_during_grace_period_and_can_finish_as_draw(): void
    {
        [$white, $black, $game] = $this->createGame();
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e2', 'to' => 'e4', 'version' => 0]);
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e7', 'to' => 'e5', 'version' => 1]);
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect');
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect');
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/disconnect');

        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/disconnect-claim', ['decision' => 'win'])
            ->assertStatus(409)->assertJsonPath('error', 'disconnect_claim_not_available');

        $state = Game::findOrFail($game->id)->connection_state;
        CarbonImmutable::setTestNow(CarbonImmutable::parse($state['black']['claimableAt'])->addSecond());
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/disconnect-claim', ['decision' => 'draw'])
            ->assertOk()->assertJsonPath('ok', true);
        CarbonImmutable::setTestNow();

        $finished = Game::findOrFail($game->id);
        $this->assertSame('finished', $finished->phase);
        $this->assertSame('disconnect-draw', $finished->result['reason']);
        $this->assertCount(2, \App\Models\GameHistory::query()->where('game_id', $game->id)->get());
    }

    public function test_disconnected_player_cannot_move_until_reconnected(): void
    {
        [$white, $black, $game] = $this->createGame();
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e2', 'to' => 'e4', 'version' => 0]);
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e7', 'to' => 'e5', 'version' => 1]);
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect');
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect');
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/disconnect');

        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'g1', 'to' => 'f3', 'version' => 2])
            ->assertStatus(409)->assertJsonPath('error', 'player_disconnected');
    }

    public function test_scheduler_does_not_auto_forfeit_when_both_players_are_disconnected(): void
    {
        [$white, $black, $game] = $this->createGame();
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e2', 'to' => 'e4', 'version' => 0]);
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e7', 'to' => 'e5', 'version' => 1]);
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect');
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect');
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/disconnect');
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/disconnect');

        $state = Game::findOrFail($game->id)->connection_state;
        $old = CarbonImmutable::now()->subSeconds(120);
        foreach (['white', 'black'] as $color) {
            $state[$color]['disconnectedAt'] = $old->toISOString();
            $state[$color]['graceEndsAt'] = $old->addSeconds(60)->toISOString();
            $state[$color]['claimableAt'] = $old->addSeconds(60)->toISOString();
            $state[$color]['autoForfeitAt'] = $old->addSeconds(90)->toISOString();
        }
        $game->connection_state = $state;
        $game->save();

        $this->artisan('games:process-timeouts')->assertSuccessful();
        $this->assertSame('standard-play', Game::findOrFail($game->id)->phase);
    }

    public function test_scheduler_auto_forfeits_disconnected_player_when_opponent_is_online(): void
    {
        [$white, $black, $game] = $this->createGame();
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e2', 'to' => 'e4', 'version' => 0]);
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/moves', ['from' => 'e7', 'to' => 'e5', 'version' => 1]);
        $this->actingAs($white, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect');
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/connect');
        $this->actingAs($black, 'sanctum')->postJson('/api/v1/games/'.$game->id.'/disconnect');

        $state = Game::findOrFail($game->id)->connection_state;
        $old = CarbonImmutable::now()->subSeconds(120);
        $state['black']['disconnectedAt'] = $old->toISOString();
        $state['black']['graceEndsAt'] = $old->addSeconds(60)->toISOString();
        $state['black']['claimableAt'] = $old->addSeconds(60)->toISOString();
        $state['black']['autoForfeitAt'] = $old->addSeconds(90)->toISOString();
        $game->connection_state = $state;
        $game->save();

        $this->artisan('games:process-timeouts')->assertSuccessful();
        $finished = Game::findOrFail($game->id);
        $this->assertSame('finished', $finished->phase);
        $this->assertSame('white', $finished->result['winner']);
        $this->assertSame('disconnect-timeout', $finished->result['reason']);
        $this->assertDatabaseCount('game_histories', 2);
    }

}
