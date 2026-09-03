<?php

namespace App\Services\Chess;

class RatingCalculator
{
    public const PROVISIONAL_GAMES = 10;
    public const PROVISIONAL_K = 40;
    public const STABLE_K = 32;

    public static function expectedScore(int $rating, int $opponentRating): float
    {
        return 1 / (1 + 10 ** (($opponentRating - $rating) / 400));
    }

    public static function kFactor(int $ratedGames): int
    {
        return $ratedGames < self::PROVISIONAL_GAMES ? self::PROVISIONAL_K : self::STABLE_K;
    }

    public static function calculateRatingChange(float $winnerScore, int $rating, int $opponentRating, int $ratedGames): int
    {
        return (int) round(self::kFactor($ratedGames) * ($winnerScore - self::expectedScore($rating, $opponentRating)));
    }

    public static function ratingStatus(int $rating, int $ratedGames): array
    {
        return [
            'label' => $ratedGames < self::PROVISIONAL_GAMES ? '临时等级分' : '稳定等级分',
            'value' => $rating,
            'ratedGames' => $ratedGames,
            'provisional' => $ratedGames < self::PROVISIONAL_GAMES,
        ];
    }

    /**
     * @param array{rating:int,rated_games:int,wins:int,losses:int,draws:int} $user
     * @return array{before:int,after:int,delta:int,k:int,games:int,status:string}
     */
    public static function applyRatingResult(array $user, float $score, int $opponentRating): array
    {
        $ratedGames = $user['rated_games'];
        $delta = self::calculateRatingChange($score, $user['rating'], $opponentRating, $ratedGames);
        $before = $user['rating'];
        $after = $before + $delta;
        $games = $ratedGames + 1;
        return [
            'before' => $before,
            'after' => $after,
            'delta' => $delta,
            'k' => self::kFactor($ratedGames),
            'games' => $games,
            'status' => $games < self::PROVISIONAL_GAMES ? 'provisional' : 'stable',
        ];
    }
}
