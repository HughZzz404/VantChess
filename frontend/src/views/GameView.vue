<template>
  <main v-if="game" class="game-page">
    <section class="game-board-column">
      <div class="player-line"><RouterLink v-if="game.opponent" :to="`/players/${encodeURIComponent(game.opponent.username)}`">{{ game.opponent.username }}</RouterLink><span v-else>对手</span><small>{{ game.opponent?.rating.label }} · {{ game.opponent?.rating.value }}</small></div>
      <ChessBoard :position="game.squares" :orientation="orientation" :selected="selected" :legal-targets="targets" :last-move="game.lastMove" :own-color="game.yourColor === 'white' ? 'w' : 'b'" :check-square="game.check === 'white' ? findKing('w') : game.check === 'black' ? findKing('b') : null" :disabled="!canMove" @select="selectSquare" @move="submitDraggedMove" />
      <div class="player-line"><span>{{ auth.user?.username ?? '你' }}</span><small>{{ game.ratingChange ? `${game.ratingChange.before} → ${game.ratingChange.after}` : auth.user?.profile.rating.value ?? '' }}</small></div>
    </section>

    <aside class="game-side-panel">
      <div class="game-status"><span>{{ game.timeControl }}</span><strong>{{ statusText }}</strong></div>
      <section v-if="game.phase === 'standard-play'" class="connection-panel"><strong>连接状态</strong><p>{{ game.connection?.opponentConnected === false ? '对手已断线' : '对手在线' }} · {{ game.connection?.youConnected === false ? '你已断线' : '你在线' }}</p><p v-if="game.connection?.opponentConnected === false" class="muted">宽限截止：{{ formatConnectionTime(game.connection.opponentGraceEndsAt) }}<span v-if="game.connection.opponentClaimableAt">；可裁决：{{ formatConnectionTime(game.connection.opponentClaimableAt) }}</span></p><div v-if="canClaimDisconnect" class="connection-actions"><button class="primary" type="button" @click="claimDisconnect('win')">判对手负</button><button class="secondary" type="button" @click="claimDisconnect('draw')">判和</button></div></section>
      <div class="clock-grid"><GameClock :milliseconds="displayClock('opponent')" label="对手" :active="game.clock.activeColor === opponentColor" /><GameClock :milliseconds="displayClock('self')" label="你" :active="game.clock.activeColor === game.yourColor" /></div>
      <section v-if="game.phase === 'opening-preparation'" class="opening-panel"><strong>开局准备</strong><template v-if="!game.opening.youHaveMoved"><p>请在准备时间内走出第一步。</p><p class="opening-countdown" aria-live="polite"><template v-if="openingSecondsRemaining === 0">准备时间已到，正在等待服务器确认结果。</template><template v-else>首步剩余 <strong>{{ openingCountdownText }}</strong></template></p></template><p v-else>你的第一步已完成，等待对手走出第一步。</p><button v-if="!game.opening.youHaveMoved" class="secondary" type="button" @click="cancelOpening">❌ 取消本次对局</button></section>
      <section class="notation-panel"><h2>棋谱</h2><MoveList :moves="game.moves" /></section>
      <section class="game-actions"><button class="secondary" type="button" :disabled="game.phase !== 'standard-play'" @click="resign">认输</button><button class="secondary" type="button" :disabled="game.phase !== 'standard-play' || Boolean(game.drawOffer)" @click="offerDraw">提出和棋</button><button v-if="game.drawOffer?.from === 'opponent'" class="primary" type="button" @click="acceptDraw">接受和棋</button><button class="secondary" type="button" :disabled="!game.terminal?.claimable?.threefold && !game.terminal?.claimable?.fiftyMove" @click="claimDraw">申请和棋</button></section>
      <section v-if="game.phase === 'finished'" class="result-panel"><p class="eyebrow">GAME OVER</p><h2>{{ resultTitle }}</h2><p>{{ resultReason }}</p><textarea readonly :value="game.pgn" /><button class="primary" type="button" @click="copyPgn">复制 PGN</button><RouterLink class="secondary" :to="`/matchmaking?timeControl=${encodeURIComponent(game.timeControl)}`">再次匹配</RouterLink></section>
      <p class="muted">{{ message }}</p>
    </aside>

    <div v-if="pendingPromotion" class="promotion-backdrop" role="dialog" aria-modal="true" aria-labelledby="promotion-title">
      <section class="promotion-dialog"><p class="eyebrow">PAWN PROMOTION</p><h2 id="promotion-title">选择升变棋子</h2><p>兵到达底线后必须升变。</p><div class="promotion-options"><button v-for="piece in promotionChoices" :key="piece.value" class="primary promotion-choice" type="button" @click="choosePromotion(piece.value)"><span>{{ promotionSymbol(piece.value) }}</span>{{ piece.label }}</button></div></section>
    </div>
  </main>
  <main v-else class="page"><p class="eyebrow">XCHESS LIVE GAME</p><h1>正在加载对局…</h1><p class="muted">{{ message }}</p></main>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { apiRequest, gameApi } from '../api/client';
import type { GameState } from '../api/types';
import { useAuthStore } from '../stores/auth';
import { connectGameSocket, isGameState, type GameSocket } from '../websocket/client';
import ChessBoard from '../components/ChessBoard.vue';
import GameClock from '../components/GameClock.vue';
import MoveList from '../components/MoveList.vue';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const gameId = String(route.params.gameId);
const game = ref<GameState | null>(null);
const socket = ref<GameSocket | null>(null);
const message = ref('正在获取服务端棋盘。');
const intentionalClose = ref(false);
const disconnectReported = ref(false);
const connecting = ref(false);
const orientation = ref<'white' | 'black'>('white');
const selected = ref<string | null>(null);
const targets = ref(new Set<string>());
const pendingPromotion = ref<{ from: string; to: string } | null>(null);
const calibratedNow = ref(Date.now());
const clockTimer = window.setInterval(refreshClock, 250);
const promotionChoices = [{ value: 'q', label: '皇后' }, { value: 'r', label: '车' }, { value: 'b', label: '象' }, { value: 'n', label: '马' }] as const;

const opponentColor = computed(() => game.value?.yourColor === 'white' ? 'black' : 'white');
const statusText = computed(() => {
  if (!game.value) return '加载中';
  if (game.value.phase === 'finished') {
    if (['opening-cancelled', 'opening-timeout'].includes(game.value.result?.reason ?? '')) return '本局已取消';
    return game.value.result?.winner === game.value.yourColor ? '你获胜' : game.value.result?.winner ? '你负' : '和棋';
  }
  if (game.value.check) return '将军';
  return game.value.turn === game.value.yourColor ? '轮到你走棋' : '等待对手';
});
const resultTitle = computed(() => statusText.value);
const canMove = computed(() => {
  const current = game.value;
  if (!current) return false;
  if (current.phase === 'opening-preparation') return !current.opening.youHaveMoved;
  return current.phase === 'standard-play' && current.connection?.youConnected !== false && current.turn === current.yourColor;
});
const canClaimDisconnect = computed(() => Boolean(game.value?.phase === 'standard-play' && game.value.connection?.youConnected && !game.value.connection?.opponentConnected && game.value.connection?.opponentClaimableAt && Date.parse(game.value.connection.opponentClaimableAt) <= calibratedNow.value));
const openingSecondsRemaining = computed(() => {
  const deadlineAt = game.value?.opening.deadlineAt;
  if (!deadlineAt) return null;
  return Math.max(0, Math.ceil((Date.parse(deadlineAt) - calibratedNow.value) / 1000));
});
const openingCountdownText = computed(() => openingSecondsRemaining.value === null ? '—' : `${openingSecondsRemaining.value} 秒`);
const resultReason = computed(() => ({
  checkmate: '将死', timeout: '棋钟超时', resignation: '认输', stalemate: '逼和', 'draw_agreement': '双方同意和棋',
  'threefold-repetition-claim': '三次重复局面', 'fifty-move-claim': '五十回合规则', 'fivefold-repetition': '五次重复局面',
  'seventy-five-move': '七十五回合规则', 'insufficient-material': '子力不足', 'opening-cancelled': '开局准备阶段已取消，不计入等级分。',
  'opening-timeout': '开局准备超时，本局不计入等级分。',
}[game.value?.result?.reason ?? ''] ?? game.value?.result?.reason ?? ''));

function formatConnectionTime(value: string | null | undefined) { if (!value) return '等待宽限期结束'; const remaining = Math.max(0, Date.parse(value) - calibratedNow.value); if (remaining <= 0) return '现在'; return `${Math.ceil(remaining / 1000)} 秒后`; }
function findKing(color: 'w' | 'b') { return Object.entries(game.value?.squares ?? {}).find(([, piece]) => piece === `${color}k`)?.[0] ?? null; }
function displayClock(side: 'self' | 'opponent') { const current = game.value; if (!current) return 0; const base = side === 'self' ? (current.yourColor === 'white' ? current.clock.whiteMs : current.clock.blackMs) : (current.yourColor === 'white' ? current.clock.blackMs : current.clock.whiteMs); if (current.phase === 'finished' || !current.clock.activeColor) return base; const elapsed = Math.max(0, calibratedNow.value - Date.parse(current.clock.serverNow)); const active = current.clock.activeColor === (side === 'self' ? current.yourColor : opponentColor.value); return Math.max(0, base - (active ? elapsed : 0)); }
function refreshClock() { calibratedNow.value = Date.now(); }
function errorCode(cause: unknown) { return typeof cause === 'object' && cause !== null && 'code' in cause ? (cause as { code?: string }).code : undefined; }
function promotionSymbol(piece: string) { const symbols: Record<string, string> = game.value?.yourColor === 'black' ? { q: '♛', r: '♜', b: '♝', n: '♞' } : { q: '♕', r: '♖', b: '♗', n: '♘' }; return symbols[piece] ?? ''; }

async function requestTargets(square: string) { try { const result = await gameApi.legalMoves(gameId, square); selected.value = square; targets.value = new Set(result.targets); } catch (cause) { message.value = cause instanceof Error ? cause.message : '无法查询合法走法'; } }
function selectSquare(square: string) { if (!game.value || !canMove.value || pendingPromotion.value) return; if (!selected.value) { void requestTargets(square); return; } if (targets.value.has(square)) void submitMove(selected.value, square); else { selected.value = null; targets.value = new Set(); void requestTargets(square); } }
function submitDraggedMove(payload: { from: string; to: string }) { if (game.value && canMove.value && !pendingPromotion.value && (targets.value.has(payload.to) || !targets.value.size)) void submitMove(payload.from, payload.to); }
async function submitMove(from: string, to: string, promotion?: string) {
  if (!game.value) return;
  try {
    game.value = (await gameApi.move(gameId, { from, to, promotion, version: game.value.version })).game;
    calibratedNow.value = Date.now();
    message.value = '';
  } catch (cause) {
    if (!promotion && errorCode(cause) === 'promotion_required') { pendingPromotion.value = { from, to }; message.value = '请选择升变棋子。'; return; }
    message.value = cause instanceof Error ? cause.message : '走棋失败';
  } finally {
    selected.value = null;
    targets.value = new Set();
  }
}
function choosePromotion(piece: 'q' | 'r' | 'b' | 'n') { const move = pendingPromotion.value; if (!move) return; pendingPromotion.value = null; void submitMove(move.from, move.to, piece); }
async function cancelOpening() { try { intentionalClose.value = true; await apiRequest(`/games/${encodeURIComponent(gameId)}/opening-cancel`, { method: 'POST' }); socket.value?.close(); await router.replace('/matchmaking'); } catch (cause) { message.value = cause instanceof Error ? cause.message : '取消失败'; } }
async function action(operation: () => Promise<unknown>) { try { await operation(); await loadGame(); } catch (cause) { message.value = cause instanceof Error ? cause.message : '操作失败'; } }
function resign() { void action(() => gameApi.resign(gameId)); }
function offerDraw() { void action(() => gameApi.drawOffer(gameId)); }
function acceptDraw() { void action(() => gameApi.drawAccept(gameId)); }
function claimDraw() { void action(() => gameApi.drawClaim(gameId)); }
function claimDisconnect(decision: 'win' | 'draw') { void action(() => gameApi.disconnectClaim(gameId, decision)); }
async function copyPgn() { if (game.value?.pgn) await navigator.clipboard.writeText(game.value.pgn); }
async function ensureConnected() {
  const current = game.value;
  if (connecting.value || !current || current.phase !== 'standard-play' || current.connection?.youConnected === true) return;
  connecting.value = true;
  try {
    await gameApi.connect(gameId);
    await loadGame(false);
  } catch {
    message.value = '实时连接登记失败，请稍后重试。';
  } finally {
    connecting.value = false;
  }
}
async function loadGame(connect = false) { let response = await gameApi.show(gameId); if (connect && response.game.phase === 'standard-play') { await gameApi.connect(gameId); response = await gameApi.show(gameId); } game.value = response.game; orientation.value = response.game.yourColor; calibratedNow.value = Date.now(); }
async function reportDisconnect() { if (intentionalClose.value || disconnectReported.value || !game.value || game.value.phase !== 'standard-play') return; disconnectReported.value = true; try { await gameApi.disconnect(gameId); } catch { /* socket close is best-effort; scheduler remains the fallback. */ } }
async function load() { try { await loadGame(true); socket.value = connectGameSocket(gameId, (event) => { if (event.type === 'game.state' && isGameState(event)) { game.value = event.game; calibratedNow.value = Date.now(); if (event.game.phase === 'standard-play' && event.game.connection?.youConnected !== true) void ensureConnected(); } if (event.type === 'game.connection' && event.connection) { void loadGame(false).then(() => ensureConnected()); } if (event.type === 'game.disconnect-claimable') { message.value = '对手已超过宽限期，可进行断线裁决。'; void loadGame(); } if (event.type === 'game.clock') refreshClock(); if (event.type === 'game.finished') message.value = '对局已结束。'; if (event.type === 'socket_closed') void reportDisconnect(); if (event.type === 'socket_error') message.value = '实时连接暂不可用，仍可继续通过服务端走棋。'; }); message.value = '服务端棋盘已加载。'; } catch (cause) { message.value = cause instanceof Error ? cause.message : '棋局加载失败。'; } }
onMounted(() => { void load(); });
onBeforeUnmount(() => { window.clearInterval(clockTimer); void reportDisconnect(); socket.value?.close(); });
</script>
