<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import ChessBoard from './ChessBoard.vue'
import LiveActions from './LiveActions.vue'
import SoundControl from './SoundControl.vue'
import { colors, controlLabel } from './play'
import { endings, gameResult } from './replay'
import { useLive } from './useLive'
import './board.css'

const id = String(useRoute().params.id)
const { game, clock, canMove, pending, promotion, connection, error, input, reconnect, move,
  rematch, requestRematch, send, serverNow, version } = useLive(id)
const offered = computed(() => rematch.value.offered_by === game.value?.color)
const canRespond = computed(() => !pending.value && connection.value === '已连接')
const invitation = computed(() => {
  switch (rematch.value.status) {
    case 'pending': return offered.value ? '等待对手接受 · 60 秒内有效' : '对手邀请再战 · 交换黑白'
    case 'declined': return offered.value ? '对手已拒绝再战' : '已拒绝再战'
    case 'cancelled': return offered.value ? '已取消邀请' : '对手已取消邀请'
    case 'expired': return '再战邀请已过期'
    default: return ''
  }
})
const reversed = ref(false)
const flipped = computed(() => (game.value?.color === 'black') !== reversed.value)
const dialog = ref<HTMLDialogElement>()
const list = ref<HTMLElement>()
const hint = ref('')

watch(() => game.value?.ply, () => {
  if (list.value) list.value.scrollTop = list.value.scrollHeight
}, { flush: 'post' })
watch(promotion, value => {
  if (value) dialog.value?.showModal()
  else dialog.value?.close()
}, { flush: 'post' })

function promote(piece: string) {
  const prefix = promotion.value
  promotion.value = ''
  if (prefix) move(prefix + piece)
}
</script>

<template>
  <main v-if="game" class="practice live" :data-version="version">
    <section class="board-column" aria-label="对弈棋盘">
      <div v-for="(label, side) in colors" :key="side" class="player"
        :class="{ far: side === (flipped ? 'white' : 'black') }">
        <i class="side-token" :class="side"></i>
        <b :title="game.players[side]">{{ game.players[side] }}</b>
        <span class="identity">{{ label }}{{ side === game.color ? ' · 我' : '' }}</span>
        <span v-if="side !== game.color && game.status === 'playing' && game.presence && connection === '已连接'"
          class="peer-state state" :class="game.presence[side].online ? 'ok' : 'error'">
          {{ game.presence[side].online ? '在线' : '离线' }}
        </span>
        <span class="clock" role="timer" :aria-label="label + '剩余时间'"
          :class="{ ticking: game.status === 'playing' && game.turn === side }">{{ clock(side) }}</span>
      </div>
      <ChessBoard :position="game" :flipped="flipped" :locked="!canMove"
        @move="move" @hint="hint = $event" />
    </section>
    <section class="scoresheet" aria-label="对局详情">
      <div class="score-head">
        <h1>实时对弈</h1>
        <SoundControl />
        <span class="state" :class="connection === '已连接' ? 'ok' : 'error'">{{ connection }}</span>
      </div>
      <div class="match-meta">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6M12 2v3M18 7l2-2"/></svg>
        <b :title="controlLabel(game.time_control)">{{ game.time_control }}</b>标准国际象棋
        <button class="flip" :aria-pressed="flipped" @click="reversed = !reversed">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 3 4 4-4 4M20 7H4m4 6-4 4 4 4M4 17h16" /></svg>翻转棋盘
        </button>
      </div>
      <div class="move-heading"><span>回合</span><span>白方</span><span>黑方</span></div>
      <div ref="list" class="move-list" role="group" aria-label="着法列表">
        <div v-for="n in Math.ceil(game.ply / 2)" :key="n" class="move-row">
          <span>{{ n }}.</span>
          <span v-for="ply in [n * 2 - 1, n * 2]" :key="ply" :aria-current="ply === game.ply ? 'step' : undefined">
            {{ game.moves[ply - 1]?.san ?? '—' }}
          </span>
        </div>
        <div v-if="!game.ply" class="empty-score">
          <img src="/knight.svg" alt="" width="44" height="44" />
          <p>{{ game.status === 'playing' ? '白方先行，棋钟已启动' : '没有着法' }}</p>
        </div>
      </div>
      <div class="move-entry" :class="{ finished: game.status !== 'playing' }">
        <p role="status" aria-atomic="true">
          <template v-if="game.status === 'finished'">{{ gameResult(game) }}</template>
          <template v-else-if="game.status === 'aborted'">对局已中止，不计入战绩</template>
          <template v-else-if="connection !== '已连接'">同步局面后可继续行棋，棋钟仍在运行</template>
          <template v-else-if="pending">正在确认…</template>
          <template v-else>
            <strong :class="{ error: game.check }">{{ game.check ? '将军 · ' : '' }}{{ game.turn === game.color ? '轮到你行棋' : '等待对手行棋' }}</strong>
            <span>第 {{ game.ply }} 步</span>
          </template>
        </p>
        <div v-if="game.status === 'aborted'" class="end-actions">
          <RouterLink class="again" to="/play">新对局</RouterLink>
        </div>
        <template v-else-if="game.status === 'finished'">
          <p v-if="game.termination" class="rematch-note">{{ endings[game.termination] }} · {{ game.result }}</p>
          <p v-if="invitation" class="rematch-note" aria-live="polite">{{ invitation }}</p>
          <div class="end-actions">
            <RouterLink v-if="rematch.next_game_id" class="again" :to="'/games/' + rematch.next_game_id + '/play'">进入再战</RouterLink>
            <button v-else-if="connection === '连接失败'" class="again" @click="reconnect">重新连接</button>
            <template v-else-if="rematch.status === 'pending'">
              <button v-if="offered" class="again" :disabled="!canRespond" @click="requestRematch('cancel')">取消邀请</button>
              <template v-else>
                <button :disabled="!canRespond" @click="requestRematch('accept')">接受再战</button>
                <button class="secondary" :disabled="!canRespond" @click="requestRematch('decline')">拒绝</button>
              </template>
            </template>
            <button v-else class="again" :disabled="!canRespond" title="邀请对手交换黑白，沿用本局时限" @click="requestRematch('offer')">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v6h6M3 10a9 9 0 1 1 2 8" /></svg>重来一局
            </button>
            <RouterLink class="secondary" to="/play">新对局</RouterLink>
            <RouterLink class="secondary" :to="'/games/' + id + '/review'">复盘</RouterLink>
          </div>
        </template>
        <LiveActions v-else :game="game" :ready="canRespond" :now="serverNow" :version="version" @send="send">
          <button v-if="connection === '连接失败' || connection === '网络已断开'" class="retry" @click="reconnect">重新连接</button>
          <form @submit.prevent="move(input)">
            <input v-model="input" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="5"
              :disabled="!canMove" aria-label="输入着法坐标" placeholder="输入坐标，如 e2e4" @input="error = ''" />
            <button :disabled="!canMove || !input.trim()">走棋</button>
          </form>
        </LiveActions>
        <p v-if="error || hint" role="alert" class="error">{{ error || hint }}</p>
      </div>
    </section>
    <dialog ref="dialog" class="board-dialog" aria-label="选择升变棋子" @cancel="promotion = ''">
      <h2>选择升变棋子</h2>
      <div class="promotion">
        <button v-for="(name, piece) in { q: '后', r: '车', b: '象', n: '马' }" :key="piece" @click="promote(piece)">{{ name }}</button>
      </div>
      <button class="cancel" @click="promotion = ''">取消</button>
    </dialog>
  </main>
  <main v-else class="center">
    <p role="status">{{ connection }}</p>
    <template v-if="error">
      <p role="alert" class="error">{{ error }}</p>
      <button class="accent" @click="reconnect">重新连接</button>
    </template>
  </main>
</template>

<style>
.live { --size: clamp(420px, min(57vw, 100svh - 255px), 700px); }
.live .player { min-height: 60px; }
.live .player b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.live .side-token, .identity, .clock { flex: none; }
.identity { color: var(--muted); font-size: 13px; font-weight: 400; }
.live .peer-state { margin-left: 0; font-size: 12px; font-weight: 500; flex: none; gap: 4px; }
.clock {
  margin-left: auto; font: bold 27px/1.2 Consolas, monospace; font-variant-numeric: tabular-nums;
  padding: 5px 12px; min-width: 122px; border-radius: 8px; background: var(--panel); text-align: center;
}
.clock.ticking { color: var(--on-action); background: var(--action); }
.live .scoresheet { min-height: calc(var(--size) + 120px); height: auto; }
.live .move-list { flex: 1 1 0; min-height: 80px; }
.live .score-head { padding-bottom: 6px; }
.live .flip { -webkit-tap-highlight-color: transparent; }
.match-meta { display: flex; align-items: center; gap: 7px; padding: 0 var(--pad) 12px; color: var(--muted); font-size: 13px; }
.match-meta b { color: var(--text); font: bold 16px Consolas, monospace; }
.live .move-row span { padding: 9px 0; }
.live .move-row span:not(:first-child) { color: var(--text); font-size: 16px; }
.live .move-row span[aria-current=step] { background: var(--soft); color: var(--green); box-shadow: inset 3px 0 var(--green); font-weight: 700; }
.live .move-entry p { display: flex; align-items: center; justify-content: space-between; }
.live .move-entry strong { font-family: inherit; font-weight: 600; }
.live .move-entry .error { color: var(--danger); }
.live .move-entry .retry { width: 100%; }
.live .rematch-note { margin-top: 5px; font-size: 13px; color: var(--muted); }
@media(max-width: 860px) {
  .live { gap: 8px; }
  .live .scoresheet { min-height: 0; }
  .live .player { min-height: 49px; gap: 7px; }
  .clock { font-size: 22px; min-width: 100px; padding: 4px 8px; }
  .live .score-head { padding-block: 12px 0; }
  .live .match-meta { padding-bottom: 4px; }
  .live .move-list { flex: auto; min-height: 58px; max-height: 148px; }
  .live .move-entry:not(.finished) { order: 1; padding-block: 12px; }
  .live .move-heading, .live .move-list { order: 2; }
  .live .empty-score { padding: 10px; }
  .live .empty-score img { display: none; }
}
@media(min-width: 680px) and (max-height: 540px) {
  .live { gap: 16px; }
  .live .move-list { max-height: 230px; }
}
</style>
