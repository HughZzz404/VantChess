import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyMoveIntent, createInitialChessState, legalTargets, stateFromFen } from '../src/server/chess.js';

test('standard moves advance the authoritative state and provide SAN', () => {
  const opening = applyMoveIntent(createInitialChessState(), { from: 'e2', to: 'e4' });
  assert.equal(opening.ok, true);
  assert.equal(opening.state.board.e4, 'wp');
  assert.equal(opening.state.board.e2, undefined);
  assert.equal(opening.state.turn, 'b');
  assert.equal(opening.move.san, 'e4');
  assert.equal(opening.state.version, 1);
  assert.deepEqual(legalTargets(opening.state, 'e7'), [{ to: 'e6', promotionNeeded: false }, { to: 'e5', promotionNeeded: false }]);
  const wrongTurn = applyMoveIntent(opening.state, { from: 'e4', to: 'e5' });
  assert.equal(wrongTurn.ok, false);
  assert.equal(wrongTurn.error, 'illegal_move');
});

test('castling, en passant, and explicit promotion are legal only under standard rules', () => {
  const castle = applyMoveIntent(stateFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), { from: 'e1', to: 'g1' });
  assert.equal(castle.ok, true);
  assert.equal(castle.state.board.g1, 'wk');
  assert.equal(castle.state.board.f1, 'wr');
  assert.equal(castle.move.san, 'O-O');

  const enPassant = applyMoveIntent(stateFromFen('7k/8/8/3pP3/8/8/8/4K3 w - d6 0 1'), { from: 'e5', to: 'd6' });
  assert.equal(enPassant.ok, true);
  assert.equal(enPassant.state.board.d6, 'wp');
  assert.equal(enPassant.state.board.d5, undefined);

  const promotionState = stateFromFen('7k/P7/8/8/8/8/8/4K3 w - - 0 1');
  const missingPromotion = applyMoveIntent(promotionState, { from: 'a7', to: 'a8' });
  assert.equal(missingPromotion.ok, false);
  assert.equal(missingPromotion.error, 'promotion_required');
  const knightPromotion = applyMoveIntent(promotionState, { from: 'a7', to: 'a8', promotion: 'n' });
  assert.equal(knightPromotion.ok, true);
  assert.equal(knightPromotion.state.board.a8, 'wn');
  assert.match(knightPromotion.move.san, /^a8=N/);
});