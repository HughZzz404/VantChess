<?php

namespace Tests\Unit;

use App\Services\Chess\ChessEngine;
use PHPUnit\Framework\TestCase;

class ChessEngineTest extends TestCase
{
    public function test_initial_state_has_32_pieces_and_white_to_move(): void
    {
        $state = ChessEngine::createInitialState();

        $this->assertCount(32, $state['board']);
        $this->assertSame('w', $state['turn']);
        $this->assertSame('wr', $state['board']['a1']);
        $this->assertSame('br', $state['board']['a8']);
    }

    public function test_initial_legal_moves_are_twenty(): void
    {
        $moves = ChessEngine::legalMoves(ChessEngine::createInitialState());
        $this->assertCount(20, $moves);
    }

    public function test_fools_mate_detects_checkmate(): void
    {
        $state = ChessEngine::stateFromFen('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
        $this->assertSame('checkmate', ChessEngine::terminalStatus($state)['kind']);
        $this->assertSame('black', ChessEngine::terminalStatus($state)['winner']);
    }

    public function test_king_side_castle(): void
    {
        $state = ChessEngine::stateFromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
        $applied = ChessEngine::applyMoveIntent($state, ['from' => 'e1', 'to' => 'g1']);
        $this->assertTrue($applied['ok']);
        $this->assertSame('O-O', $applied['move']['san']);
        $this->assertArrayHasKey('g1', $applied['state']['board']);
        $this->assertArrayHasKey('f1', $applied['state']['board']);
        $this->assertArrayNotHasKey('h1', $applied['state']['board']);
    }

    public function test_en_passant_capture(): void
    {
        $state = ChessEngine::stateFromFen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
        $applied = ChessEngine::applyMoveIntent($state, ['from' => 'e5', 'to' => 'd6']);
        $this->assertTrue($applied['ok']);
        $this->assertSame('exd6', $applied['move']['san']);
        $this->assertArrayNotHasKey('d5', $applied['state']['board']);
    }

    public function test_promotion_requires_piece(): void
    {
        $state = ChessEngine::stateFromFen('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
        $missing = ChessEngine::applyMoveIntent($state, ['from' => 'a7', 'to' => 'a8']);
        $this->assertFalse($missing['ok']);
        $this->assertSame('promotion_required', $missing['error']);

        $applied = ChessEngine::applyMoveIntent($state, ['from' => 'a7', 'to' => 'a8', 'promotion' => 'q']);
        $this->assertTrue($applied['ok']);
        $this->assertSame('a8=Q+', $applied['move']['san']);
        $this->assertSame('wq', $applied['state']['board']['a8']);
    }

    public function test_illegal_move_is_rejected(): void
    {
        $state = ChessEngine::createInitialState();
        $applied = ChessEngine::applyMoveIntent($state, ['from' => 'a2', 'to' => 'a5']);
        $this->assertFalse($applied['ok']);
        $this->assertSame('illegal_move', $applied['error']);
    }

    public function test_public_board_shape(): void
    {
        $public = ChessEngine::publicBoard(ChessEngine::createInitialState());
        $this->assertSame('white', $public['turn']);
        $this->assertSame(0, $public['version']);
        $this->assertSame([], $public['moves']);
        $this->assertSame('ongoing', $public['terminal']['kind']);
    }

    public function test_threefold_claim_available_after_repetitions(): void
    {
        $state = ChessEngine::stateFromFen('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1');
        for ($i = 0; $i < 3; $i++) {
            $state = ChessEngine::applyMoveIntent($state, ['from' => 'e1', 'to' => 'e2'])['state'];
            $state = ChessEngine::applyMoveIntent($state, ['from' => 'e8', 'to' => 'e7'])['state'];
            $state = ChessEngine::applyMoveIntent($state, ['from' => 'e2', 'to' => 'e1'])['state'];
            $state = ChessEngine::applyMoveIntent($state, ['from' => 'e7', 'to' => 'e8'])['state'];
        }
        $this->assertTrue(ChessEngine::terminalStatus($state)['claimable']['threefold']);
    }
}
