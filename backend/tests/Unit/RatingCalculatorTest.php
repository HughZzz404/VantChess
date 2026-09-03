<?php

namespace Tests\Unit;

use App\Services\Chess\RatingCalculator;
use PHPUnit\Framework\TestCase;

class RatingCalculatorTest extends TestCase
{
    public function test_expected_score_is_symmetric(): void
    {
        $this->assertSame(0.5, RatingCalculator::expectedScore(1200, 1200));
        $this->assertGreaterThan(0.5, RatingCalculator::expectedScore(1600, 1200));
        $this->assertLessThan(0.5, RatingCalculator::expectedScore(1200, 1600));
    }

    public function test_provisional_k_factor_is_40(): void
    {
        $this->assertSame(40, RatingCalculator::kFactor(0));
        $this->assertSame(40, RatingCalculator::kFactor(9));
        $this->assertSame(32, RatingCalculator::kFactor(10));
    }

    public function test_win_increases_rating(): void
    {
        $user = ['rating' => 1200, 'rated_games' => 5, 'wins' => 2, 'losses' => 1, 'draws' => 2];
        $result = RatingCalculator::applyRatingResult($user, 1.0, 1200);
        $this->assertSame(20, $result['delta']);
        $this->assertSame(1220, $result['after']);
        $this->assertSame(6, $result['games']);
        $this->assertSame('provisional', $result['status']);
    }

    public function test_loss_decreases_rating(): void
    {
        $user = ['rating' => 1200, 'rated_games' => 5, 'wins' => 2, 'losses' => 1, 'draws' => 2];
        $result = RatingCalculator::applyRatingResult($user, 0.0, 1200);
        $this->assertSame(-20, $result['delta']);
    }
}
