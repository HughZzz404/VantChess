<?php

namespace App\Services\Chess;

/**
 * Server-authoritative chess rules, ported from the reference Node implementation.
 *
 * State shape:
 * [
 *   'board' => ['a1' => 'wr', ...],
 *   'turn' => 'w'|'b',
 *   'castling' => ['K'=>bool,'Q'=>bool,'k'=>bool,'q'=>bool],
 *   'enPassant' => string|null,
 *   'halfmove' => int,
 *   'fullmove' => int,
 *   'history' => list<array{san:string,from:string,to:string,promotion:string|null,remainingMs:int|null}>,
 *   'version' => int,
 *   'lastMove' => array{from:string,to:string}|null,
 *   'positionHistory' => list<string>,
 * ]
 */
class ChessEngine
{
    private const FILES = 'abcdefgh';
    private const RANKS = '12345678';
    private const KNIGHT_OFFSETS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
    private const KING_OFFSETS = [[1, 1], [1, 0], [1, -1], [0, 1], [0, -1], [-1, 1], [-1, 0], [-1, -1]];
    private const PROMOTION_TYPES = ['q', 'r', 'b', 'n'];

    public static function createInitialState(): array
    {
        return self::stateFromFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    }

    public static function stateFromFen(string $fen): array
    {
        $parts = explode(' ', $fen);
        $position = $parts[0];
        $turn = $parts[1] ?? 'w';
        $castling = $parts[2] ?? '-';
        $enPassant = $parts[3] ?? '-';
        $halfmove = (int) ($parts[4] ?? '0');
        $fullmove = (int) ($parts[5] ?? '1');

        $board = [];
        $rows = explode('/', $position);
        if (count($rows) !== 8) {
            throw new \InvalidArgumentException('Invalid FEN position.');
        }
        foreach ($rows as $rowIndex => $row) {
            $file = 0;
            $length = strlen($row);
            for ($i = 0; $i < $length; $i++) {
                $char = $row[$i];
                if (ctype_digit($char)) {
                    $file += (int) $char;
                    continue;
                }
                $color = $char === strtoupper($char) ? 'w' : 'b';
                $type = strtolower($char);
                $square = self::squareAt($file, 7 - $rowIndex);
                if (! $square || ! in_array($type, ['p', 'n', 'b', 'r', 'q', 'k'], true)) {
                    throw new \InvalidArgumentException('Invalid FEN piece.');
                }
                $board[$square] = $color.$type;
                $file += 1;
            }
            if ($file !== 8) {
                throw new \InvalidArgumentException('Invalid FEN row.');
            }
        }

        $state = [
            'board' => $board,
            'turn' => $turn,
            'castling' => [
                'K' => str_contains($castling, 'K'),
                'Q' => str_contains($castling, 'Q'),
                'k' => str_contains($castling, 'k'),
                'q' => str_contains($castling, 'q'),
            ],
            'enPassant' => $enPassant === '-' ? null : $enPassant,
            'halfmove' => $halfmove,
            'fullmove' => $fullmove,
            'history' => [],
            'version' => 0,
            'lastMove' => null,
            'positionHistory' => [],
        ];
        $state['positionHistory'] = [self::positionKey($state)];
        return $state;
    }

    public static function coordinates(string $square): array
    {
        return [strpos(self::FILES, $square[0]), strpos(self::RANKS, $square[1])];
    }

    public static function squareAt(int $file, int $rank): ?string
    {
        if ($file >= 0 && $file < 8 && $rank >= 0 && $rank < 8) {
            return self::FILES[$file].self::RANKS[$rank];
        }
        return null;
    }

    public static function colorOf(?string $piece): ?string
    {
        return $piece ? $piece[0] : null;
    }

    public static function typeOf(?string $piece): ?string
    {
        return $piece ? $piece[1] : null;
    }

    public static function other(string $color): string
    {
        return $color === 'w' ? 'b' : 'w';
    }

    public static function colorName(string $color): string
    {
        return $color === 'w' ? 'white' : 'black';
    }

    private static function attackedByPawn(array $board, string $square, string $color): bool
    {
        [$file, $rank] = self::coordinates($square);
        $direction = $color === 'w' ? -1 : 1;
        foreach ([-1, 1] as $offset) {
            $target = self::squareAt($file + $offset, $rank + $direction);
            if ($target && ($board[$target] ?? null) === $color.'p') {
                return true;
            }
        }
        return false;
    }

    public static function isSquareAttacked(array $board, string $target, string $color): bool
    {
        if (self::attackedByPawn($board, $target, $color)) {
            return true;
        }
        [$file, $rank] = self::coordinates($target);
        foreach (self::KNIGHT_OFFSETS as [$dx, $dy]) {
            $square = self::squareAt($file + $dx, $rank + $dy);
            if ($square && ($board[$square] ?? null) === $color.'n') {
                return true;
            }
        }
        foreach (self::KING_OFFSETS as [$dx, $dy]) {
            $square = self::squareAt($file + $dx, $rank + $dy);
            if ($square && ($board[$square] ?? null) === $color.'k') {
                return true;
            }
        }
        $rays = [
            ['directions' => [[1, 0], [-1, 0], [0, 1], [0, -1]], 'types' => ['r', 'q']],
            ['directions' => [[1, 1], [1, -1], [-1, 1], [-1, -1]], 'types' => ['b', 'q']],
        ];
        foreach ($rays as $ray) {
            foreach ($ray['directions'] as [$dx, $dy]) {
                $x = $file + $dx;
                $y = $rank + $dy;
                while (true) {
                    $square = self::squareAt($x, $y);
                    if (! $square) {
                        break;
                    }
                    $piece = $board[$square] ?? null;
                    if ($piece) {
                        if (self::colorOf($piece) === $color && in_array(self::typeOf($piece), $ray['types'], true)) {
                            return true;
                        }
                        break;
                    }
                    $x += $dx;
                    $y += $dy;
                }
            }
        }
        return false;
    }

    public static function kingSquare(array $board, string $color): ?string
    {
        foreach ($board as $square => $piece) {
            if ($piece === $color.'k') {
                return $square;
            }
        }
        return null;
    }

    public static function isInCheck(array $state, string $color): bool
    {
        $king = self::kingSquare($state['board'], $color);
        return ! $king || self::isSquareAttacked($state['board'], $king, self::other($color));
    }

    public static function positionKey(array $state): string
    {
        $squares = array_keys($state['board']);
        sort($squares);
        $board = implode(',', array_map(fn (string $square) => $square.$state['board'][$square], $squares));
        $castling = '';
        foreach ($state['castling'] as $right => $allowed) {
            if ($allowed) {
                $castling .= $right;
            }
        }
        $castling = $castling ?: '-';
        return $board.'|'.$state['turn'].'|'.$castling.'|'.($state['enPassant'] ?? '-');
    }

    private static function pseudoMovesFrom(array $state, string $from): array
    {
        $piece = $state['board'][$from] ?? null;
        if (! $piece) {
            return [];
        }
        $color = self::colorOf($piece);
        $type = self::typeOf($piece);
        [$file, $rank] = self::coordinates($from);
        $moves = [];

        $add = function (int $targetFile, int $targetRank, array $extra = []) use (&$moves, $state, $color, $from, $piece): bool {
            $to = self::squareAt($targetFile, $targetRank);
            if (! $to) {
                return false;
            }
            $target = $state['board'][$to] ?? null;
            if ($target && (self::colorOf($target) === $color || self::typeOf($target) === 'k')) {
                return false;
            }
            $moves[] = array_merge(['from' => $from, 'to' => $to, 'piece' => $piece, 'capture' => $target ?? null], $extra);
            return ! $target;
        };

        if ($type === 'p') {
            $direction = $color === 'w' ? 1 : -1;
            $initialRank = $color === 'w' ? 1 : 6;
            $promotionRank = $color === 'w' ? 7 : 0;
            $one = self::squareAt($file, $rank + $direction);
            if ($one && ! ($state['board'][$one] ?? null)) {
                $add($file, $rank + $direction, $rank + $direction === $promotionRank ? ['promotionNeeded' => true] : []);
                $two = self::squareAt($file, $rank + 2 * $direction);
                if ($rank === $initialRank && $two && ! ($state['board'][$two] ?? null)) {
                    $add($file, $rank + 2 * $direction, ['doublePawn' => true]);
                }
            }
            foreach ([-1, 1] as $dx) {
                $to = self::squareAt($file + $dx, $rank + $direction);
                if (! $to) {
                    continue;
                }
                $target = $state['board'][$to] ?? null;
                if ($target && self::colorOf($target) !== $color && self::typeOf($target) !== 'k') {
                    $add($file + $dx, $rank + $direction, $rank + $direction === $promotionRank ? ['promotionNeeded' => true] : []);
                } elseif ($to === $state['enPassant']) {
                    $moves[] = ['from' => $from, 'to' => $to, 'piece' => $piece, 'capture' => self::other($color).'p', 'enPassant' => true];
                }
            }
        }
        if ($type === 'n') {
            foreach (self::KNIGHT_OFFSETS as [$dx, $dy]) {
                $add($file + $dx, $rank + $dy);
            }
        }
        if (in_array($type, ['b', 'r', 'q'], true)) {
            $directions = [];
            if ($type === 'b' || $type === 'q') {
                $directions = array_merge($directions, [[1, 1], [1, -1], [-1, 1], [-1, -1]]);
            }
            if ($type === 'r' || $type === 'q') {
                $directions = array_merge($directions, [[1, 0], [-1, 0], [0, 1], [0, -1]]);
            }
            foreach ($directions as [$dx, $dy]) {
                $x = $file + $dx;
                $y = $rank + $dy;
                while (true) {
                    $to = self::squareAt($x, $y);
                    if (! $to) {
                        break;
                    }
                    $target = $state['board'][$to] ?? null;
                    if ($target && (self::colorOf($target) === $color || self::typeOf($target) === 'k')) {
                        break;
                    }
                    $moves[] = ['from' => $from, 'to' => $to, 'piece' => $piece, 'capture' => $target ?? null];
                    if ($target) {
                        break;
                    }
                    $x += $dx;
                    $y += $dy;
                }
            }
        }
        if ($type === 'k') {
            foreach (self::KING_OFFSETS as [$dx, $dy]) {
                $add($file + $dx, $rank + $dy);
            }
            $homeRank = $color === 'w' ? 0 : 7;
            $kingRight = $color === 'w' ? 'K' : 'k';
            $queenRight = $color === 'w' ? 'Q' : 'q';
            if ($from === self::squareAt(4, $homeRank) && $state['castling'][$kingRight] && ($state['board'][self::squareAt(7, $homeRank)] ?? null) === $color.'r' && ! ($state['board'][self::squareAt(5, $homeRank)] ?? null) && ! ($state['board'][self::squareAt(6, $homeRank)] ?? null) && ! self::isInCheck($state, $color) && ! self::isSquareAttacked($state['board'], self::squareAt(5, $homeRank), self::other($color)) && ! self::isSquareAttacked($state['board'], self::squareAt(6, $homeRank), self::other($color))) {
                $moves[] = ['from' => $from, 'to' => self::squareAt(6, $homeRank), 'piece' => $piece, 'castle' => 'king'];
            }
            if ($from === self::squareAt(4, $homeRank) && $state['castling'][$queenRight] && ($state['board'][self::squareAt(0, $homeRank)] ?? null) === $color.'r' && ! ($state['board'][self::squareAt(1, $homeRank)] ?? null) && ! ($state['board'][self::squareAt(2, $homeRank)] ?? null) && ! ($state['board'][self::squareAt(3, $homeRank)] ?? null) && ! self::isInCheck($state, $color) && ! self::isSquareAttacked($state['board'], self::squareAt(3, $homeRank), self::other($color)) && ! self::isSquareAttacked($state['board'], self::squareAt(2, $homeRank), self::other($color))) {
                $moves[] = ['from' => $from, 'to' => self::squareAt(2, $homeRank), 'piece' => $piece, 'castle' => 'queen'];
            }
        }
        return $moves;
    }

    public static function applyRaw(array $state, array $move, ?string $promotion = null): array
    {
        $next = $state;
        $next['board'] = $state['board'];
        $next['castling'] = $state['castling'];
        $next['history'] = $state['history'];
        $next['positionHistory'] = $state['positionHistory'];
        $color = self::colorOf($move['piece']);
        $type = self::typeOf($move['piece']);
        $targetBefore = $next['board'][$move['to']] ?? null;
        unset($next['board'][$move['from']]);
        if (! empty($move['enPassant'])) {
            [$toFile, $toRank] = self::coordinates($move['to']);
            unset($next['board'][self::squareAt($toFile, $toRank + ($color === 'w' ? -1 : 1))]);
        }
        $next['board'][$move['to']] = ! empty($move['promotionNeeded']) ? $color.($promotion ?? 'q') : $move['piece'];
        if (($move['castle'] ?? null) === 'king') {
            $rank = $color === 'w' ? 0 : 7;
            $next['board'][self::squareAt(5, $rank)] = $next['board'][self::squareAt(7, $rank)];
            unset($next['board'][self::squareAt(7, $rank)]);
        }
        if (($move['castle'] ?? null) === 'queen') {
            $rank = $color === 'w' ? 0 : 7;
            $next['board'][self::squareAt(3, $rank)] = $next['board'][self::squareAt(0, $rank)];
            unset($next['board'][self::squareAt(0, $rank)]);
        }
        if ($type === 'k') {
            $next['castling'][$color === 'w' ? 'K' : 'k'] = false;
            $next['castling'][$color === 'w' ? 'Q' : 'q'] = false;
        }
        if ($move['from'] === 'a1' || $move['to'] === 'a1') {
            $next['castling']['Q'] = false;
        }
        if ($move['from'] === 'h1' || $move['to'] === 'h1') {
            $next['castling']['K'] = false;
        }
        if ($move['from'] === 'a8' || $move['to'] === 'a8') {
            $next['castling']['q'] = false;
        }
        if ($move['from'] === 'h8' || $move['to'] === 'h8') {
            $next['castling']['k'] = false;
        }
        [$fromFile, $fromRank] = self::coordinates($move['from']);
        [, $toRank] = self::coordinates($move['to']);
        $next['enPassant'] = $type === 'p' && abs($toRank - $fromRank) === 2 ? self::squareAt($fromFile, (int) (($fromRank + $toRank) / 2)) : null;
        $next['halfmove'] = ($type === 'p' || $targetBefore || ! empty($move['enPassant'])) ? 0 : $next['halfmove'] + 1;
        $next['fullmove'] = $color === 'b' ? $next['fullmove'] + 1 : $next['fullmove'];
        $next['turn'] = self::other($color);
        return $next;
    }

    public static function legalMoves(array $state, ?string $color = null): array
    {
        $color = $color ?? $state['turn'];
        $moves = [];
        foreach ($state['board'] as $from => $piece) {
            if (self::colorOf($piece) !== $color) {
                continue;
            }
            foreach (self::pseudoMovesFrom($state, $from) as $move) {
                $after = self::applyRaw($state, $move, ! empty($move['promotionNeeded']) ? 'q' : null);
                if (! self::isInCheck($after, $color)) {
                    $moves[] = $move;
                }
            }
        }
        return $moves;
    }

    public static function legalTargets(array $state, string $from): array
    {
        $piece = $state['board'][$from] ?? null;
        if (! $piece || self::colorOf($piece) !== $state['turn']) {
            return [];
        }
        $targets = [];
        foreach (self::legalMoves($state) as $move) {
            if ($move['from'] === $from) {
                $targets[] = ['to' => $move['to'], 'promotionNeeded' => ! empty($move['promotionNeeded'])];
            }
        }
        return $targets;
    }

    public static function applyMoveIntent(array $state, array $intent): array
    {
        if (! is_string($intent['from'] ?? null) || ! is_string($intent['to'] ?? null)) {
            return ['ok' => false, 'error' => 'invalid_move_intent'];
        }
        $candidates = array_values(array_filter(self::legalMoves($state), fn (array $move) => $move['from'] === $intent['from'] && $move['to'] === $intent['to']));
        if (! $candidates) {
            return ['ok' => false, 'error' => 'illegal_move'];
        }
        $move = $candidates[0];
        if (! empty($move['promotionNeeded']) && (! is_string($intent['promotion'] ?? null) || ! in_array(strtolower($intent['promotion']), self::PROMOTION_TYPES, true))) {
            return ['ok' => false, 'error' => 'promotion_required'];
        }
        $promotion = ! empty($move['promotionNeeded']) ? strtolower($intent['promotion']) : null;
        $next = self::applyRaw($state, $move, $promotion);
        $san = self::sanFor($state, $move, $promotion);
        $next['history'][] = ['san' => $san, 'from' => $move['from'], 'to' => $move['to'], 'promotion' => $promotion];
        $next['version'] = $state['version'] + 1;
        $next['lastMove'] = ['from' => $move['from'], 'to' => $move['to']];
        $next['positionHistory'][] = self::positionKey($next);
        $nextStatus = self::terminalStatus($next);
        if ($nextStatus['kind'] === 'checkmate') {
            $san .= '#';
        } elseif ($nextStatus['kind'] === 'check') {
            $san .= '+';
        }
        $next['history'][count($next['history']) - 1]['san'] = $san;
        return ['ok' => true, 'state' => $next, 'move' => array_merge($next['history'][count($next['history']) - 1], ['check' => self::isInCheck($next, $next['turn'])])];
    }

    private static function sanFor(array $state, array $move, ?string $promotion): string
    {
        if (($move['castle'] ?? null) === 'king') {
            return 'O-O';
        }
        if (($move['castle'] ?? null) === 'queen') {
            return 'O-O-O';
        }
        $type = self::typeOf($move['piece']);
        $capture = ! empty($move['capture']) || ! empty($move['enPassant']);
        $notation = $type === 'p' ? ($capture ? $move['from'][0] : '') : strtoupper($type);
        if ($type !== 'p') {
            $alternatives = array_values(array_filter(self::legalMoves($state), fn (array $candidate) => $candidate['from'] !== $move['from'] && $candidate['to'] === $move['to'] && $candidate['piece'] === $move['piece']));
            if (count($alternatives)) {
                $sameFile = (bool) array_filter($alternatives, fn (array $candidate) => $candidate['from'][0] === $move['from'][0]);
                $sameRank = (bool) array_filter($alternatives, fn (array $candidate) => $candidate['from'][1] === $move['from'][1]);
                $notation .= $sameFile && $sameRank ? $move['from'] : ($sameFile ? $move['from'][1] : $move['from'][0]);
            }
        }
        $notation .= $capture ? 'x' : '';
        $notation .= $move['to'];
        if (! empty($move['promotionNeeded'])) {
            $notation .= '='.strtoupper($promotion);
        }
        return $notation;
    }

    private static function hasInsufficientMaterial(array $state): bool
    {
        $pieces = array_values(array_filter($state['board'], fn (string $piece) => self::typeOf($piece) !== 'k'));
        if (! $pieces) {
            return true;
        }
        foreach ($pieces as $piece) {
            if (in_array(self::typeOf($piece), ['p', 'q', 'r'], true)) {
                return false;
            }
        }
        if (count($pieces) === 1 && in_array(self::typeOf($pieces[0]), ['b', 'n'], true)) {
            return true;
        }
        $allBishops = true;
        foreach ($pieces as $piece) {
            if (self::typeOf($piece) !== 'b') {
                $allBishops = false;
                break;
            }
        }
        if ($allBishops) {
            $colors = [];
            foreach (array_keys($state['board']) as $square) {
                if (self::typeOf($state['board'][$square]) === 'b') {
                    [$file, $rank] = self::coordinates($square);
                    $colors[] = ($file + $rank) % 2;
                }
            }
            return count(array_unique($colors)) === 1;
        }
        return false;
    }

    public static function terminalStatus(array $state): array
    {
        $moves = self::legalMoves($state);
        $inCheck = self::isInCheck($state, $state['turn']);
        if (! $moves) {
            return $inCheck
                ? ['kind' => 'checkmate', 'winner' => self::colorName(self::other($state['turn'])), 'loser' => self::colorName($state['turn'])]
                : ['kind' => 'stalemate', 'winner' => null];
        }
        if (self::hasInsufficientMaterial($state)) {
            return ['kind' => 'insufficient-material', 'winner' => null];
        }
        $key = self::positionKey($state);
        $repetitions = count(array_values(array_filter($state['positionHistory'], fn (string $positionKey) => $positionKey === $key)));
        if ($repetitions >= 5) {
            return ['kind' => 'fivefold-repetition', 'winner' => null];
        }
        if ($state['halfmove'] >= 150) {
            return ['kind' => 'seventy-five-move', 'winner' => null];
        }
        return ['kind' => $inCheck ? 'check' : 'ongoing', 'winner' => null, 'claimable' => ['threefold' => $repetitions >= 3, 'fiftyMove' => $state['halfmove'] >= 100]];
    }

    public static function publicBoard(array $state): array
    {
        $status = self::terminalStatus($state);
        return [
            'squares' => $state['board'],
            'turn' => self::colorName($state['turn']),
            'version' => $state['version'],
            'lastMove' => $state['lastMove'],
            'check' => $status['kind'] === 'check' ? self::colorName($state['turn']) : null,
            'moves' => array_map(fn (array $move) => $move['san'], $state['history']),
            'terminal' => $status,
        ];
    }
}
