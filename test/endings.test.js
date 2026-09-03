import assert from 'node:assert/strict';
import { test } from 'node:test';
import { positionKey, stateFromFen, terminalStatus } from '../src/server/chess.js';

test('standard terminal detection distinguishes checkmate, stalemate, insufficient material, repetition, and fifty-move claim', () => {
  assert.deepEqual(terminalStatus(stateFromFen('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1')), { kind: 'checkmate', winner: 'white', loser: 'black' });
  assert.deepEqual(terminalStatus(stateFromFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')), { kind: 'stalemate', winner: null });
  assert.deepEqual(terminalStatus(stateFromFen('7k/8/8/8/8/8/6B1/6K1 w - - 0 1')), { kind: 'insufficient-material', winner: null });
  const repetition = stateFromFen('7k/8/8/8/8/8/8/K6R w - - 0 1');
  repetition.positionHistory = [positionKey(repetition), positionKey(repetition), positionKey(repetition)];
  assert.equal(terminalStatus(repetition).claimable.threefold, true);
  const fiftyMove = stateFromFen('7k/8/8/8/8/8/8/K6R w - - 100 51');
  assert.equal(terminalStatus(fiftyMove).claimable.fiftyMove, true);
});