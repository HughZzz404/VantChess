<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { secondsLeft, withdrawnLine, type LiveGame } from './play'

const props = defineProps<{ game: LiveGame, now: number, ready: boolean, version: number }>()
const emit = defineEmits<{ send: [type: string, data?: Record<string, string | number>] }>()
const opponent = computed(() => props.game.color === 'white' ? 'black' : 'white')
const peer = computed(() => props.game.presence?.[opponent.value])
const opening = computed(() => props.game.ply < 2)
const wait = computed(() => secondsLeft(peer.value?.claim_at_ms, props.now))
const cooldown = computed(() => secondsLeft(props.game.presence?.[props.game.color].retry_at_ms, props.now))
const choices = {
  abort: ['中止对局', '双方还没有各走一步。中止后不会计入战绩。'],
  resign: ['认输', '对手将获胜。本局将保存到“我的棋局”。'],
  leave: ['离开对局', '棋钟会继续走。双方各走过一步后，你离线满 10 秒且轮到你时，对手可以申请裁决。'],
}
const dialog = ref<HTMLDialogElement>()
const choice = ref<keyof typeof choices>('abort')
function claim(result: 'win' | 'draw') {
  const since = peer.value?.offline_since_ms
  if (since != null) emit('send', 'disconnect.claim', { result, offline_since_ms: since })
}
function confirm(action: keyof typeof choices) {
  choice.value = action
  dialog.value?.showModal()
}
watch(() => [props.version, props.ready], () => dialog.value?.close())
</script>

<template>
  <div class="live-actions">
    <div v-if="peer && !peer.online && ready" class="match-note absent">
      <div>
        <b>对手离线</b>
        <span v-if="opening">开局可中止</span>
        <span v-else-if="game.turn !== opponent">轮到你行棋，棋钟继续走</span>
        <span v-else-if="wait">{{ wait }} 秒后可申请裁决</span>
        <span v-else>可裁决或继续等待</span>
      </div>
      <div v-if="!opening && game.turn === opponent && !wait && peer.claim_at_ms" class="responses">
        <button @click="claim('win')">申请胜利</button>
        <button @click="claim('draw')">申请和棋</button>
      </div>
    </div>
    <div v-if="game.takeback" class="match-note" aria-live="polite">
      <div>
        <b>{{ game.takeback.offered_by === game.color ? '已申请悔棋' : '对手申请悔棋' }}</b>
        <span>撤回 <code>{{ withdrawnLine(game.takeback) }}</code></span>
      </div>
      <div class="responses">
        <button v-if="game.takeback.offered_by === game.color" :disabled="!ready"
          @click="emit('send', 'takeback.cancel', { offer_id: game.takeback.offer_id })">取消悔棋</button>
        <template v-else>
          <button :disabled="!ready || !game.takeback_allowed"
            @click="emit('send', 'takeback.accept', { offer_id: game.takeback.offer_id })">同意悔棋</button>
          <button :disabled="!ready"
            @click="emit('send', 'takeback.decline', { offer_id: game.takeback.offer_id })">拒绝悔棋</button>
        </template>
      </div>
    </div>
    <div v-if="game.draw" class="match-note" aria-live="polite">
      <div><b>{{ game.draw.offered_by === game.color ? '已提和，等待对手回应' : '对手提议和棋' }}</b></div>
      <div class="responses">
        <button v-if="game.draw.offered_by === game.color" :disabled="!ready"
          @click="emit('send', 'draw.cancel', { offer_id: game.draw.offer_id })">撤回提和</button>
        <template v-else>
          <button :disabled="!ready" @click="emit('send', 'draw.accept', { offer_id: game.draw.offer_id })">同意和棋</button>
          <button :disabled="!ready" @click="emit('send', 'draw.decline', { offer_id: game.draw.offer_id })">拒绝和棋</button>
        </template>
      </div>
    </div>
    <slot />
    <div class="match-tools">
      <template v-if="!opening">
        <button v-if="!game.takeback" :disabled="!ready || !game.takeback_allowed || !!cooldown"
          :title="game.takeback_allowed ? '撤回至你上次落子之前' : '双方均需在个人中心允许悔棋'"
          @click="emit('send', 'takeback.offer')">
          <svg v-if="!cooldown" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5 3 11l6 6M3 11h11a7 7 0 0 1 7 7"/></svg>
          {{ cooldown ? '悔棋 ' + cooldown + 's' : '悔棋' }}
        </button>
        <button v-if="!game.draw" :disabled="!ready" @click="emit('send', 'draw.offer')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h16M4 15h16"/></svg>提和
        </button>
        <button :disabled="!ready" class="loss" @click="confirm('resign')">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4q4-2 8 0t7 0v10q-3 2-7 0t-8 0"/></svg>认输
        </button>
      </template>
      <button v-else :disabled="!ready" @click="confirm('abort')">中止对局</button>
      <button :disabled="!ready" @click="confirm('leave')">离开</button>
    </div>
    <p v-if="!opening && !game.takeback_allowed">双方均需在个人中心开启悔棋。</p>
    <dialog ref="dialog" class="board-dialog" :aria-label="choices[choice][0]">
      <h2>{{ choices[choice][0] }}？</h2>
      <p>{{ choices[choice][1] }}</p>
      <div class="responses">
        <button autofocus @click="dialog?.close()">取消</button>
        <button :disabled="!ready" @click="emit('send', choice)">确认{{ choices[choice][0] }}</button>
      </div>
    </dialog>
  </div>
</template>

<style scoped>
.live-actions { margin-top: 12px; }
.match-tools, .responses { display: flex; align-items: center; gap: 6px; }
.match-tools { border-top: 1px solid var(--line); padding-top: 8px; margin-top: 12px; }
.match-tools button, .responses button {
  flex: 1; display: flex; gap: 5px; align-items: center; justify-content: center;
  background: transparent; color: var(--muted); padding: 0 2px; font-weight: 500;
}
.match-tools button:hover:not(:disabled), .responses button:hover:not(:disabled) {
  background: var(--soft); color: var(--green);
}
.match-tools .loss:hover:not(:disabled) {
  color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, var(--panel));
}
.match-tools button:disabled { background: transparent; opacity: .6; }
.match-tools svg { width: 16px; height: 16px; }
.match-note { padding: 12px; margin-bottom: 10px; background: var(--soft); border-radius: 10px; font-size: 14px; }
.match-note > div:first-child { display: flex; gap: 6px; flex-wrap: wrap; justify-content: space-between; }
.match-note b { color: var(--green); }
.match-note code { font: bold 15px Consolas, monospace; }
.absent { background: var(--input); font-variant-numeric: tabular-nums; }
.absent b { color: var(--danger); }
.responses { margin-top: 9px; }
.responses button { background: var(--panel); border: 1px solid var(--border); color: var(--text); }
.responses button:first-child:not(:only-child, :disabled), dialog .responses button:last-child {
  background: var(--action); color: var(--on-action); border-color: transparent; font-weight: 600;
}
dialog .responses { margin-top: 20px; }
dialog .responses button:first-child:not(:disabled) { background: transparent; border: 1px solid var(--border); color: var(--text); }
@media (max-width: 380px) { .match-tools { gap: 0; } }
</style>
