const provisionalGames = 10;
const provisionalK = 40;
const stableK = 32;

/** @param {number} rating @param {number} opponentRating */
export function expectedScore(rating, opponentRating) { return 1 / (1 + 10 ** ((opponentRating - rating) / 400)); }
/** @param {number} ratedGames */
export function kFactor(ratedGames) { return ratedGames < provisionalGames ? provisionalK : stableK; }
/** @param {number} winnerScore @param {number} rating @param {number} opponentRating @param {number} ratedGames */
export function calculateRatingChange(winnerScore, rating, opponentRating, ratedGames) { return Math.round(kFactor(ratedGames) * (winnerScore - expectedScore(rating, opponentRating))); }
/** @param {import('./database.js').User} user */
export function ratingStatus(user) { const ratedGames = Number.isFinite(user.ratedGames) ? user.ratedGames : user.record.games; return { label: ratedGames < provisionalGames ? '临时等级分' : '稳定等级分', value: user.rating, ratedGames, provisional: ratedGames < provisionalGames }; }
/** @param {import('./database.js').User} user @param {number} score @param {number} opponentRating */
export function applyRatingResult(user, score, opponentRating) { const ratedGames = Number.isFinite(user.ratedGames) ? user.ratedGames : user.record.games; const delta = calculateRatingChange(score, user.rating, opponentRating, ratedGames); const before = user.rating; user.rating += delta; user.ratedGames = ratedGames + 1; user.record.games += 1; if (score === 1) user.record.wins += 1; else if (score === 0) user.record.losses += 1; else user.record.draws += 1; return { before, after: user.rating, delta, k: kFactor(ratedGames), games: user.ratedGames, status: user.ratedGames < provisionalGames ? 'provisional' : 'stable' }; }