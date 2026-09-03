import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyRatingResult, calculateRatingChange, expectedScore, kFactor, ratingStatus } from '../src/server/ratings.js';

test('Elo uses provisional K=40 for first ten games and stable K=32 from game eleven', () => {
  assert.equal(kFactor(0), 40); assert.equal(kFactor(9), 40); assert.equal(kFactor(10), 32);
  assert.equal(expectedScore(1200, 1200), 0.5);
  assert.equal(calculateRatingChange(1, 1200, 1200, 0), 20);
  const user = { rating: 1200, ratedGames: 9, record: { wins: 0, losses: 0, draws: 0, games: 9 } };
  const result = applyRatingResult(user, 1, 1200);
  assert.deepEqual(result, { before: 1200, after: 1220, delta: 20, k: 40, games: 10, status: 'stable' });
  assert.deepEqual(user.record, { wins: 1, losses: 0, draws: 0, games: 10 });
  assert.deepEqual(ratingStatus(user), { label: '稳定等级分', value: 1220, ratedGames: 10, provisional: false });
});

test('draws exchange equal and opposite Elo changes and keep ratings conserved', () => {
  const white = { rating: 1300, ratedGames: 10, record: { wins: 0, losses: 0, draws: 0, games: 10 } };
  const black = { rating: 1100, ratedGames: 10, record: { wins: 0, losses: 0, draws: 0, games: 10 } };
  const whiteChange = applyRatingResult(white, 0.5, black.rating);
  const blackChange = applyRatingResult(black, 0.5, 1300);
  assert.equal(whiteChange.delta + blackChange.delta, 0);
  assert.equal(white.record.draws, 1); assert.equal(black.record.draws, 1);
});