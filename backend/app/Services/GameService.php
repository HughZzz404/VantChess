<?php

namespace App\Services;

use App\Events\GameBroadcastEvent;
use App\Models\Game;
use App\Models\GameHistory;
use App\Models\User;
use App\Services\Chess\ChessEngine;
use App\Services\Chess\RatingCalculator;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use RuntimeException;

class GameService
{
    public const TIME_CONTROLS = [
        '3+2' => ['label' => '3 + 2', 'initialSeconds' => 180, 'incrementSeconds' => 2],
        '5+0' => ['label' => '5 + 0', 'initialSeconds' => 300, 'incrementSeconds' => 0],
        '10+0' => ['label' => '10 + 0', 'initialSeconds' => 600, 'incrementSeconds' => 0],
    ];

    public const OPENING_WINDOW_MS = 20_000;

    public function createFromMatch(string $timeControl, User $white, User $black): Game
    {
        $control = self::TIME_CONTROLS[$timeControl] ?? throw new RuntimeException('invalid_time_control');
        $now = CarbonImmutable::now();
        $game = Game::create([
            'id' => (string) Str::uuid(),
            'white_user_id' => $white->id,
            'black_user_id' => $black->id,
            'time_control' => $timeControl,
            'phase' => 'opening-preparation',
            'board_state' => ChessEngine::createInitialState(),
            'connection_state' => [
                'white' => ['connected' => false, 'disconnectedAt' => null, 'graceEndsAt' => null, 'claimableAt' => null, 'autoForfeitAt' => null, 'claimableNotified' => false],
                'black' => ['connected' => false, 'disconnectedAt' => null, 'graceEndsAt' => null, 'claimableAt' => null, 'autoForfeitAt' => null, 'claimableNotified' => false],
            ],
            'clock_state' => [
                'whiteMs' => $control['initialSeconds'] * 1000,
                'blackMs' => $control['initialSeconds'] * 1000,
                'activeColor' => null,
                'turnStartedAt' => null,
            ],
            'opening_state' => [
                'firstMoves' => ['white' => false, 'black' => false],
                'deadlines' => ['white' => $now->addMilliseconds(self::OPENING_WINDOW_MS)->toISOString(), 'black' => null],
                'formalStartedAt' => null,
            ],
            'result' => null,
            'draw_offer' => null,
        ]);
        $this->publish($game);
        return $game;
    }

    public function view(Game $game, User $viewer): array
    {
        $yourColor = $game->white_user_id === $viewer->id ? 'white' : 'black';
        $opponentId = $yourColor === 'white' ? $game->black_user_id : $game->white_user_id;
        $opponent = User::find($opponentId);
        $opening = $game->opening_state;
        $deadlineAt = $game->phase === 'opening-preparation' && ! ($opening['firstMoves'][$yourColor] ?? false)
            ? ($opening['deadlines'][$yourColor] ?? null)
            : null;

        return ['game' => [
            'id' => $game->id,
            'timeControl' => $game->time_control,
            'phase' => $game->phase,
            'result' => $game->result,
            'resultLabel' => $this->resultLabel($game->result, $yourColor),
            'yourColor' => $yourColor,
            'opponent' => $opponent ? $this->opponentCard($opponent) : null,
            'opening' => [
                'youHaveMoved' => $opening['firstMoves'][$yourColor] ?? false,
                'opponentHasMoved' => $opening['firstMoves'][$yourColor === 'white' ? 'black' : 'white'] ?? false,
                'deadlineAt' => $deadlineAt,
                'formalStartedAt' => $opening['formalStartedAt'] ?? null,
            ],
            'clock' => $this->clockView($game),
            'connection' => $this->connectionView($game, $yourColor),
            ...ChessEngine::publicBoard($game->board_state),
            'pgn' => $this->pgn($game),
            'ratingChange' => $game->result['ratingChanges'][$yourColor] ?? null,
            'drawOffer' => $game->draw_offer ? ['from' => $game->draw_offer['fromUserId'] === $viewer->id ? 'you' : 'opponent'] : null,
        ]];
    }

    public function clockView(Game $game): array
    {
        $clock = $this->currentClock($game);
        return [
            'whiteMs' => $clock['whiteMs'],
            'blackMs' => $clock['blackMs'],
            'activeColor' => $clock['activeColor'],
            'serverNow' => CarbonImmutable::now()->toISOString(),
        ];
    }

    private function currentClock(Game $game): array
    {
        $clock = $game->clock_state;
        if ($clock['activeColor'] && $clock['turnStartedAt']) {
            $elapsed = max(0, (int) CarbonImmutable::now()->valueOf() - (int) CarbonImmutable::parse($clock['turnStartedAt'])->valueOf());
            $key = $clock['activeColor'] === 'white' ? 'whiteMs' : 'blackMs';
            $clock[$key] = max(0, $clock[$key] - $elapsed);
        }
        return $clock;
    }

    public function connect(Game $game, User $user): array
    {
        if (! $this->isPlayer($game, $user)) {
            return ['ok' => false, 'error' => 'game_access_denied'];
        }
        $color = $this->colorFor($game, $user);
        if ($game->phase !== 'standard-play') {
            return ['ok' => true, 'connection' => $this->connectionView($game, $color)];
        }
        $state = $this->connectionState($game);
        $state[$color] = [
            'connected' => true,
            'disconnectedAt' => null,
            'graceEndsAt' => null,
            'claimableAt' => null,
            'autoForfeitAt' => null,
            'claimableNotified' => false,
        ];
        $game->connection_state = $state;
        $game->save();
        $this->publish($game);
        $this->sendToPlayers($game, ['type' => 'game.connection', 'gameId' => $game->id, 'connection' => $state]);

        return ['ok' => true, 'connection' => $this->connectionView($game, $color)];
    }

    public function disconnect(Game $game, User $user): array
    {
        if (! $this->isPlayer($game, $user)) {
            return ['ok' => false, 'error' => 'game_access_denied'];
        }
        $color = $this->colorFor($game, $user);
        if ($game->phase !== 'standard-play') {
            return ['ok' => true, 'connection' => $this->connectionView($game, $color)];
        }
        $state = $this->connectionState($game);
        if (! ($state[$color]['connected'] ?? false)) {
            return ['ok' => true, 'connection' => $this->connectionView($game, $color)];
        }
        $now = CarbonImmutable::now();
        $state[$color] = [
            'connected' => false,
            'disconnectedAt' => $now->toISOString(),
            'graceEndsAt' => $now->addSeconds(60)->toISOString(),
            'claimableAt' => $now->addSeconds(60)->toISOString(),
            'autoForfeitAt' => $now->addSeconds(90)->toISOString(),
            'claimableNotified' => false,
        ];
        $game->connection_state = $state;
        $game->save();
        $this->publish($game);
        $this->sendToPlayers($game, ['type' => 'game.connection', 'gameId' => $game->id, 'connection' => $state]);

        return ['ok' => true, 'connection' => $this->connectionView($game, $color)];
    }

    public function disconnectClaim(Game $game, User $user, string $decision): array
    {
        if (! $this->isPlayer($game, $user)) {
            return ['ok' => false, 'error' => 'game_access_denied'];
        }
        if ($game->phase !== 'standard-play') {
            return ['ok' => false, 'error' => 'game_not_formal'];
        }
        if (! in_array($decision, ['win', 'draw'], true)) {
            return ['ok' => false, 'error' => 'invalid_disconnect_decision'];
        }
        $claimant = $this->colorFor($game, $user);
        $opponent = $claimant === 'white' ? 'black' : 'white';
        $state = $this->connectionState($game);
        $claimableAt = $state[$opponent]['claimableAt'] ?? null;
        if (($state[$claimant]['connected'] ?? false) !== true || ($state[$opponent]['connected'] ?? true) !== false || ! $claimableAt || CarbonImmutable::now()->isBefore(CarbonImmutable::parse($claimableAt))) {
            return ['ok' => false, 'error' => 'disconnect_claim_not_available'];
        }
        $this->finishGame($game, [
            'winner' => $decision === 'win' ? $claimant : null,
            'reason' => $decision === 'win' ? 'disconnect-forfeit' : 'disconnect-draw',
            'disconnected' => $opponent,
        ]);
        return ['ok' => true];
    }

    private function isPlayer(Game $game, User $user): bool
    {
        return $game->white_user_id === $user->id || $game->black_user_id === $user->id;
    }

    private function colorFor(Game $game, User $user): string
    {
        return $game->white_user_id === $user->id ? 'white' : 'black';
    }

    private function connectionState(Game $game): array
    {
        $default = ['connected' => false, 'disconnectedAt' => null, 'graceEndsAt' => null, 'claimableAt' => null, 'autoForfeitAt' => null, 'claimableNotified' => false];
        $state = $game->connection_state ?? [];
        return [
            'white' => [...$default, ...($state['white'] ?? [])],
            'black' => [...$default, ...($state['black'] ?? [])],
        ];
    }

    private function connectionView(Game $game, string $yourColor): array
    {
        $state = $this->connectionState($game);
        $opponent = $yourColor === 'white' ? 'black' : 'white';
        return [
            'youConnected' => (bool) ($state[$yourColor]['connected'] ?? false),
            'opponentConnected' => (bool) ($state[$opponent]['connected'] ?? false),
            'opponentGraceEndsAt' => $state[$opponent]['graceEndsAt'] ?? null,
            'opponentClaimableAt' => $state[$opponent]['claimableAt'] ?? null,
        ];
    }

    public function legalTargets(Game $game, string $from): array
    {
        return array_map(fn (array $target) => $target['to'], ChessEngine::legalTargets($game->board_state, $from));
    }

    public function makeMove(Game $game, User $user, array $intent): array
    {
        if ($game->white_user_id !== $user->id && $game->black_user_id !== $user->id) {
            return ['ok' => false, 'error' => 'game_access_denied'];
        }
        if ($game->phase === 'finished') {
            return ['ok' => false, 'error' => 'game_finished'];
        }
        $expectedColor = $game->white_user_id === $user->id ? 'white' : 'black';
        if ($game->phase === 'standard-play' && (($this->connectionState($game)[$expectedColor]['connected'] ?? true) === false)) {
            return ['ok' => false, 'error' => 'player_disconnected'];
        }
        $boardTurn = $game->board_state['turn'];
        if ($boardTurn !== ($expectedColor === 'white' ? 'w' : 'b')) {
            return ['ok' => false, 'error' => 'not_your_turn'];
        }
        if (($intent['version'] ?? null) !== $game->board_state['version']) {
            return ['ok' => false, 'error' => 'stale_game_state'];
        }
        if ($game->phase === 'standard-play' && $this->expireClock($game)) {
            return ['ok' => false, 'error' => 'clock_expired'];
        }
        $applied = ChessEngine::applyMoveIntent($game->board_state, $intent);
        if (! $applied['ok']) {
            return $applied;
        }
        $game->board_state = $applied['state'];
        $opening = $game->opening_state;
        if ($game->phase === 'opening-preparation') {
            $opening['firstMoves'][$expectedColor] = true;
            if ($expectedColor === 'white') {
                $opening['deadlines']['black'] = CarbonImmutable::now()->addMilliseconds(self::OPENING_WINDOW_MS)->toISOString();
            } else {
                $game->phase = 'standard-play';
                $opening['formalStartedAt'] = CarbonImmutable::now()->toISOString();
                $clock = $game->clock_state;
                $clock['activeColor'] = 'white';
                $clock['turnStartedAt'] = CarbonImmutable::now()->toISOString();
                $game->clock_state = $clock;
            }
            $game->opening_state = $opening;
        } else {
            $clock = $this->currentClock($game);
            $control = self::TIME_CONTROLS[$game->time_control];
            $clock[$expectedColor === 'white' ? 'whiteMs' : 'blackMs'] += $control['incrementSeconds'] * 1000;
            $clock['activeColor'] = $expectedColor === 'white' ? 'black' : 'white';
            $clock['turnStartedAt'] = CarbonImmutable::now()->toISOString();
            $game->clock_state = $clock;
        }
        $history = $game->board_state['history'];
        $history[count($history) - 1]['remainingMs'] = $game->phase === 'opening-preparation'
            ? null
            : $game->clock_state[$expectedColor === 'white' ? 'whiteMs' : 'blackMs'];
        $boardState = $game->board_state;
        $boardState['history'] = $history;
        $game->board_state = $boardState;
        $game->draw_offer = null;

        if ($game->phase === 'standard-play') {
            $status = ChessEngine::terminalStatus($game->board_state);
            if (in_array($status['kind'], ['checkmate', 'stalemate', 'insufficient-material', 'fivefold-repetition', 'seventy-five-move'], true)) {
                $clock = $this->currentClock($game);
                $clock['activeColor'] = null;
                $clock['turnStartedAt'] = null;
                $game->clock_state = $clock;
                $game->save();
                $this->finishGame($game, ['winner' => $status['winner'], 'reason' => $status['kind']]);
                return ['ok' => true, 'state' => $applied['state']];
            }
        }
        $game->save();
        $this->publish($game);
        return ['ok' => true, 'state' => $applied['state']];
    }

    /**
     * Process one game from the timeout scheduler. The row is locked so a
     * scheduler tick and a player's move cannot both settle the same game.
     */
    public function processExpired(Game $game): bool
    {
        return DB::transaction(function () use ($game): bool {
            $locked = Game::query()->lockForUpdate()->find($game->id);
            if (! $locked || $locked->phase === 'finished') {
                return false;
            }

            if ($locked->phase === 'opening-preparation') {
                return $this->expireOpeningPreparation($locked);
            }

            $expired = $this->expireClock($locked);
            if ($expired) {
                return true;
            }

            $this->publishClock($locked);
            return $this->processDisconnected($locked);
        });
    }

    private function expireOpeningPreparation(Game $game): bool
    {
        $opening = $game->opening_state;
        $color = ! ($opening['firstMoves']['white'] ?? false)
            ? 'white'
            : (! ($opening['firstMoves']['black'] ?? false) ? 'black' : null);
        if ($color === null) {
            return false;
        }

        $deadline = $opening['deadlines'][$color] ?? null;
        if (! $deadline || CarbonImmutable::now()->isBefore(CarbonImmutable::parse($deadline))) {
            return false;
        }

        $offenderId = $color === 'white' ? $game->white_user_id : $game->black_user_id;
        $warning = $this->recordOpeningExit($offenderId, CarbonImmutable::now());
        $this->finishGame($game, [
            'winner' => null,
            'reason' => 'opening-timeout',
            'offender' => $color,
            'warning' => $warning,
        ]);
        $this->sendToPlayers($game, [
            'type' => 'game.opening-timeout',
            'gameId' => $game->id,
            'offender' => $color,
            'warning' => $warning,
        ]);

        return true;
    }
    public function openingCancel(Game $game, User $user): array
    {
        if ($game->white_user_id !== $user->id && $game->black_user_id !== $user->id) {
            return ['ok' => false, 'error' => 'game_not_found'];
        }
        if ($game->phase !== 'opening-preparation') {
            return ['ok' => false, 'error' => 'opening_preparation_complete'];
        }
        $color = $game->white_user_id === $user->id ? 'white' : 'black';
        if ($game->opening_state['firstMoves'][$color]) {
            return ['ok' => false, 'error' => 'opening_move_already_made'];
        }
        $offenderId = $user->id;
        $color = $game->white_user_id === $offenderId ? 'white' : 'black';
        $blocked = DB::transaction(function () use ($game, $offenderId, $color): ?array {
            $warning = $this->recordOpeningExit($offenderId, CarbonImmutable::now());
            $this->finishGame($game, [
                'winner' => null,
                'reason' => 'opening-cancelled',
                'offender' => $color,
                'warning' => $warning,
            ]);
            return $warning;
        });
        $this->sendToPlayers($game, ['type' => 'game.opening-cancelled', 'gameId' => $game->id, 'reason' => 'player_cancelled', 'offenderId' => (string) $offenderId]);
        return ['ok' => true, 'warning' => $blocked];
    }

    public function resign(Game $game, User $user): array
    {
        if ($game->white_user_id !== $user->id && $game->black_user_id !== $user->id) {
            return ['ok' => false, 'error' => 'game_access_denied'];
        }
        if ($game->phase === 'finished') {
            return ['ok' => false, 'error' => 'game_finished'];
        }
        if ($game->phase !== 'standard-play') {
            return ['ok' => false, 'error' => 'game_not_formal'];
        }
        $loser = $game->white_user_id === $user->id ? 'white' : 'black';
        $this->finishGame($game, ['winner' => $loser === 'white' ? 'black' : 'white', 'reason' => 'resignation']);
        return ['ok' => true];
    }

    public function drawOffer(Game $game, User $user): array
    {
        $denied = $this->drawGate($game, $user);
        if ($denied) {
            return $denied;
        }
        if ($game->draw_offer) {
            return ['ok' => false, 'error' => 'draw_offer_pending'];
        }
        $game->draw_offer = ['fromUserId' => $user->id, 'version' => $game->board_state['version']];
        $game->save();
        $from = $game->white_user_id === $user->id ? 'white' : 'black';
        $this->sendToPlayers($game, ['type' => 'draw.offered', 'gameId' => $game->id, 'from' => $from]);
        $this->publish($game);
        return ['ok' => true];
    }

    public function drawAccept(Game $game, User $user): array
    {
        $denied = $this->drawGate($game, $user);
        if ($denied) {
            return $denied;
        }
        if (! $game->draw_offer || $game->draw_offer['fromUserId'] === $user->id) {
            return ['ok' => false, 'error' => 'draw_offer_missing'];
        }
        $this->finishGame($game, ['winner' => null, 'reason' => 'draw_agreement']);
        return ['ok' => true];
    }

    public function drawClaim(Game $game, User $user): array
    {
        $denied = $this->drawGate($game, $user);
        if ($denied) {
            return $denied;
        }
        $claim = ChessEngine::terminalStatus($game->board_state)['claimable'] ?? null;
        if (! $claim || (! $claim['threefold'] && ! $claim['fiftyMove'])) {
            return ['ok' => false, 'error' => 'draw_claim_not_available'];
        }
        $this->finishGame($game, ['winner' => null, 'reason' => $claim['threefold'] ? 'threefold-repetition-claim' : 'fifty-move-claim']);
        return ['ok' => true];
    }

    private function drawGate(Game $game, User $user): ?array
    {
        if ($game->white_user_id !== $user->id && $game->black_user_id !== $user->id) {
            return ['ok' => false, 'error' => 'game_access_denied'];
        }
        if ($game->phase === 'finished') {
            return ['ok' => false, 'error' => 'game_finished'];
        }
        if ($game->phase !== 'standard-play') {
            return ['ok' => false, 'error' => 'game_not_formal'];
        }
        return null;
    }

    private function processDisconnected(Game $game): bool
    {
        $state = $this->connectionState($game);
        $now = CarbonImmutable::now();
        $stateChanged = false;

        foreach (['white', 'black'] as $color) {
            $player = $state[$color];
            if (($player['connected'] ?? false) || ! ($player['claimableAt'] ?? null)) {
                continue;
            }

            $claimableAt = CarbonImmutable::parse($player['claimableAt']);
            if ($now->lt($claimableAt)) {
                continue;
            }

            $opponent = $color === 'white' ? 'black' : 'white';
            if (! ($state[$opponent]['connected'] ?? false)) {
                continue;
            }

            $autoForfeitAt = CarbonImmutable::parse($player['autoForfeitAt'] ?? $claimableAt->addSeconds(30)->toISOString());
            if (! ($player['claimableNotified'] ?? false)) {
                $state[$color]['claimableNotified'] = true;
                $stateChanged = true;
                $this->sendToPlayers($game, [
                    'type' => 'game.disconnect-claimable',
                    'gameId' => $game->id,
                    'disconnected' => $color,
                    'claimableAt' => $claimableAt->toISOString(),
                ]);
            }

            if ($now->gte($autoForfeitAt)) {
                if ($stateChanged) {
                    $game->connection_state = $state;
                    $game->save();
                }
                $this->finishGame($game, ['winner' => $opponent, 'reason' => 'disconnect-timeout', 'disconnected' => $color]);
                return true;
            }
        }

        if ($stateChanged) {
            $game->connection_state = $state;
            $game->save();
            $this->publish($game);
            $this->sendToPlayers($game, ['type' => 'game.connection', 'gameId' => $game->id, 'connection' => $state]);
        }

        return false;
    }

    private function recordOpeningExit(int $userId, CarbonImmutable $occurredAt): ?array
    {
        $offender = User::lockForUpdate()->find($userId);
        if (! $offender) {
            return null;
        }

        $openingExitWindowMs = 10 * 60 * 1000;
        $openingCooldownMs = 20 * 60 * 1000;
        $cutoff = $occurredAt->subMilliseconds($openingExitWindowMs)->getTimestamp();
        $events = array_values(array_filter(
            $offender->opening_exit_events ?? [],
            fn ($timestamp) => strtotime((string) $timestamp) >= $cutoff,
        ));
        $events[] = $occurredAt->toISOString();
        $offender->opening_exit_events = $events;
        $warning = null;
        if (count($events) >= 3) {
            $offender->matchmaking_blocked_until = $occurredAt->addMilliseconds($openingCooldownMs);
            $warning = [
                'count' => count($events),
                'blockedUntil' => $offender->matchmaking_blocked_until->toISOString(),
            ];
        }
        $offender->save();

        return $warning;
    }
    private function expireClock(Game $game): bool
    {
        if ($game->phase !== 'standard-play' || ! $game->clock_state['activeColor']) {
            return false;
        }
        $clock = $this->currentClock($game);
        $loser = $game->clock_state['activeColor'];
        $remaining = $clock[$loser === 'white' ? 'whiteMs' : 'blackMs'];
        if ($remaining > 0) {
            return false;
        }
        $clock['activeColor'] = null;
        $clock['turnStartedAt'] = null;
        $game->clock_state = $clock;
        $this->finishGame($game, ['winner' => $loser === 'white' ? 'black' : 'white', 'reason' => 'timeout']);
        return true;
    }

    public function finishGame(Game $game, array $result): void
    {
        if ($game->phase === 'finished') {
            return;
        }
        $clock = $this->currentClock($game);
        $clock['activeColor'] = null;
        $clock['turnStartedAt'] = null;
        $game->clock_state = $clock;
        $game->phase = 'finished';
        $game->result = $result;
        $game->draw_offer = null;

        $white = User::find($game->white_user_id);
        $black = User::find($game->black_user_id);
        $ratingChanges = null;
        if ($white && $black && ! in_array(($result['reason'] ?? ''), ['system-interruption', 'opening-timeout', 'opening-cancelled'], true)) {
            $whiteRating = $white->rating;
            $blackRating = $black->rating;
            $whiteScore = $result['winner'] === 'white' ? 1 : ($result['winner'] === 'black' ? 0 : 0.5);
            $blackScore = 1 - $whiteScore;
            $whiteChange = RatingCalculator::applyRatingResult([
                'rating' => $whiteRating, 'rated_games' => $white->rated_games,
                'wins' => $white->wins, 'losses' => $white->losses, 'draws' => $white->draws,
            ], $whiteScore, $blackRating);
            $blackChange = RatingCalculator::applyRatingResult([
                'rating' => $blackRating, 'rated_games' => $black->rated_games,
                'wins' => $black->wins, 'losses' => $black->losses, 'draws' => $black->draws,
            ], $blackScore, $whiteRating);
            $ratingChanges = [
                'white' => [...$whiteChange, 'userId' => (string) $white->id],
                'black' => [...$blackChange, 'userId' => (string) $black->id],
            ];
            $game->result = [...$result, 'ratingChanges' => $ratingChanges];

            $playedAt = CarbonImmutable::now();
            $base = [
                'game_id' => $game->id,
                'time_control' => $game->time_control,
                'reason' => $result['reason'],
                'result_token' => $this->resultToken($result),
                'moves' => $game->board_state['history'],
                'pgn' => $this->pgn($game),
                'played_at' => $playedAt,
            ];
            GameHistory::create([
                'user_id' => $white->id,
                'opponent_user_id' => $black->id,
                'opponent_username' => $black->username,
                'color' => 'white',
                'result' => $result['winner'] === 'white' ? 'win' : ($result['winner'] === 'black' ? 'loss' : 'draw'),
                'rating_before' => $whiteRating,
                'rating_after' => $white->rating + $whiteChange['delta'],
                'rating_delta' => $whiteChange['delta'],
                'k_factor' => $whiteChange['k'],
                ...$base,
            ]);
            GameHistory::create([
                'user_id' => $black->id,
                'opponent_user_id' => $white->id,
                'opponent_username' => $white->username,
                'color' => 'black',
                'result' => $result['winner'] === 'black' ? 'win' : ($result['winner'] === 'white' ? 'loss' : 'draw'),
                'rating_before' => $blackRating,
                'rating_after' => $black->rating + $blackChange['delta'],
                'rating_delta' => $blackChange['delta'],
                'k_factor' => $blackChange['k'],
                ...$base,
            ]);
            $white->rating = $white->rating + $whiteChange['delta'];
            $black->rating = $black->rating + $blackChange['delta'];
            $white->rated_games += 1;
            $black->rated_games += 1;
            if ($result['winner'] === 'white') {
                $white->wins += 1;
                $black->losses += 1;
            } elseif ($result['winner'] === 'black') {
                $black->wins += 1;
                $white->losses += 1;
            } else {
                $white->draws += 1;
                $black->draws += 1;
            }
            $white->save();
            $black->save();
        }
        $game->save();
        $this->publish($game);
        $this->sendToPlayers($game, ['type' => 'game.finished', 'gameId' => $game->id, 'result' => $game->result]);
        if (($result['reason'] ?? '') === 'timeout') {
            $loser = $result['winner'] === 'white' ? 'black' : 'white';
            $this->sendToPlayers($game, ['type' => 'game.timeout', 'gameId' => $game->id, 'loser' => $loser, 'winner' => $result['winner']]);
        }
    }

    public function publish(Game $game): void
    {
        $white = User::find($game->white_user_id);
        $black = User::find($game->black_user_id);
        if ($white) {
            broadcast(new GameBroadcastEvent($game->id, $white->id, 'game.state', $this->view($game, $white))); 
        }
        if ($black) {
            broadcast(new GameBroadcastEvent($game->id, $black->id, 'game.state', $this->view($game, $black))); 
        }
    }

    public function publishClock(Game $game): void
    {
        $this->sendToPlayers($game, ['type' => 'game.clock', 'gameId' => $game->id, 'clock' => $this->clockView($game)]);
    }

    private function sendToPlayers(Game $game, array $payload): void
    {
        foreach ([$game->white_user_id, $game->black_user_id] as $userId) {
            broadcast(new GameBroadcastEvent($game->id, (int) $userId, $payload['type'], $payload));
        }
    }
    public function pgn(Game $game): string
    {
        $white = User::find($game->white_user_id);
        $black = User::find($game->black_user_id);
        $moves = [];
        $history = $game->board_state['history'];
        for ($i = 0; $i < count($history); $i += 2) {
            $moves[] = (intdiv($i, 2) + 1).'. '.($history[$i]['san'] ?? '').(isset($history[$i + 1]) ? ' '.$history[$i + 1]['san'] : '');
        }
        return '[Event "XCHESS Rated Game"]'."\n"
            .'[White "'.($white->username ?? 'White').'"]'."\n"
            .'[Black "'.($black->username ?? 'Black').'"]'."\n"
            .'[TimeControl "'.$game->time_control.'"]'."\n"
            .'[Result "'.$this->resultToken($game->result).'"]'."\n\n"
            .implode(' ', $moves).' '.$this->resultToken($game->result);
    }

    private function resultToken(?array $result): string
    {
        if (! $result) {
            return '*';
        }
        if ($result['winner'] === 'white') {
            return '1-0';
        }
        if ($result['winner'] === 'black') {
            return '0-1';
        }
        return '1/2-1/2';
    }

    private function resultLabel(?array $result, string $viewerColor): ?string
    {
        if (! $result) {
            return null;
        }
        if (! $result['winner']) {
            return '和棋';
        }
        return $result['winner'] === $viewerColor ? '你获胜' : '你负';
    }

    private function opponentCard(User $user): array
    {
        $avatars = [
            'knight-gold' => ['id' => 'knight-gold', 'label' => '金骑士', 'symbol' => '♞'],
            'rook-ivory' => ['id' => 'rook-ivory', 'label' => '象牙城堡', 'symbol' => '♜'],
            'bishop-gold' => ['id' => 'bishop-gold', 'label' => '金象', 'symbol' => '♝'],
            'queen-ivory' => ['id' => 'queen-ivory', 'label' => '象牙皇后', 'symbol' => '♛'],
        ];
        $avatar = $avatars[$user->avatar_id] ?? $avatars['knight-gold'];
        return [
            'username' => $user->username,
            'avatar' => $avatar,
            'rating' => RatingCalculator::ratingStatus($user->rating, $user->rated_games),
        ];
    }
}




