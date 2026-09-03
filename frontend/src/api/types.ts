export interface LoginPayload { username: string; password: string; }
export interface RegisterPayload extends LoginPayload { invitationCode: string; acceptTerms: boolean; acceptFairPlay: boolean; }
export interface Rating { value: number; label: string; }
export interface RecordStats { wins: number; losses: number; draws: number; games: number; }
export interface Profile { username: string; avatar: { id: string; label?: string; symbol?: string }; visibility: 'public' | 'private'; rating: Rating; record: RecordStats; }
export interface User { id: string; username: string; profile: Profile; }
export interface HistoryOpponent { username: string; }
export interface HistoryRating { before?: number; after: number; delta: number; kFactor?: number; }
export interface HistoryEntry { gameId: string; opponent: HistoryOpponent; color: 'white' | 'black'; result: string; resultToken: string; reason: string; timeControl: string; moves: string[]; rating: Required<HistoryRating>; playedAt: string | null; pgn: string; }
export interface PublicHistoryEntry { gameId: string; opponent: HistoryOpponent; color: 'white' | 'black'; result: string; resultToken: string; reason: string; timeControl: string; rating: HistoryRating; playedAt: string | null; }
export interface PublicProfileResponse { profile: Profile; recentGames: PublicHistoryEntry[]; }
export interface ClockSnapshot { whiteMs: number; blackMs: number; activeColor: 'white' | 'black' | null; serverNow: string; }
export interface GameOpponent { username: string; avatar: { id: string; label?: string; symbol?: string }; rating: Rating; }
export interface GameResult { winner: 'white' | 'black' | null; reason: string; ratingChanges?: Record<string, unknown>; }
export interface OpeningState { youHaveMoved: boolean; opponentHasMoved: boolean; deadlineAt: string | null; formalStartedAt: string | null; }
export interface ConnectionState { youConnected: boolean; opponentConnected: boolean; opponentGraceEndsAt: string | null; opponentClaimableAt: string | null; }
export interface GameState { id: string; timeControl: string; phase: 'opening-preparation' | 'standard-play' | 'finished'; result: GameResult | null; resultLabel?: string | null; yourColor: 'white' | 'black'; opponent: GameOpponent | null; opening: OpeningState; connection?: ConnectionState; clock: ClockSnapshot; squares: Record<string, string>; turn: 'white' | 'black'; version: number; lastMove: { from: string; to: string } | null; check: 'white' | 'black' | null; moves: string[]; pgn: string; terminal?: { claimable?: { threefold?: boolean; fiftyMove?: boolean } }; ratingChange?: { before: number; after: number; delta: number; games: number; status: string } | null; drawOffer?: { from: 'you' | 'opponent' } | null; }
export interface MatchmakingStatus { state: 'idle' | 'queued' | 'matched' | 'in-game'; timeControl?: string; timeControlLabel?: string; ratingRange?: number; waitSeconds?: number; gameId?: string; readyRoom?: { gameId: string }; }
