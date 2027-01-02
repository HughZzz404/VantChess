<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { pgnUrl, players, results, sides as attribution, type Review } from './api/games'
import ChessBoard from './ChessBoard.vue'
import SoundControl from './SoundControl.vue'
import { endings, examples, gameResult, moveRows } from './replay'
import { useReplay } from './useReplay'
import './board.css'

const props = defineProps<{ review?: Review, start?: number }>()
const router = useRouter()
defineEmits<{ back: [] }>()
const {
  nodes, current, ply, last, atLimit, playing, flipped, input, example, locked, busy, error,
  promotion, confirmation, pause, jump, togglePlayback, load, move,
} = useReplay(props.review?.positions, props.start, props.review?.side)
const sides = { white: '白方', black: '黑方' }
const rows = computed(() => moveRows(nodes.value))
const result = computed(() => props.review
  ? (ply.value === last.value ? results[props.review.result] : '')
  : current.value && gameResult(current.value))
const choices = { q: '后', r: '车', b: '象', n: '马' }
const dialog = ref<HTMLDialogElement>()
const list = ref<HTMLElement>()
const hint = ref('')

watch([promotion, confirmation], () => {
  if (promotion.value || confirmation.value) dialog.value?.showModal()
  else dialog.value?.close()
}, { flush: 'post' })

function choose(piece?: string) {
  const prefix = promotion.value
  const action = confirmation.value
  promotion.value = ''
  confirmation.value = undefined
  if (piece) move(prefix + piece)
  else action?.accept()
}

function newGame() {
  confirmation.value = {
    title: '开始在线对局？', label: '前往在线对弈',
    message: '离开练习页后，这盘棋将被清空。',
    accept: () => void router.push('/play'),
  }
}

// Keep long scores in view without scrolling the board off a phone screen.
function showSelected() {
  const box = list.value
  if (!box) return
  const selected = box.querySelector<HTMLElement>('[aria-current="step"]')
  if (!selected) box.scrollTop = 0
  else if (selected.offsetTop < box.scrollTop) box.scrollTop = selected.offsetTop
  else if (selected.offsetTop + selected.offsetHeight > box.scrollTop + box.clientHeight) {
    box.scrollTop = selected.offsetTop + selected.offsetHeight - box.clientHeight
  }
}
watch([ply, nodes], showSelected, { flush: 'post' })
onMounted(showSelected)
</script>

<template>
  <main v-if="current" class="practice">
    <section class="board-column" :aria-label="review ? '回放棋盘' : '练习棋盘'">
      <div v-for="(label, side) in sides" :key="side" class="player"
        :class="{ far: side === (flipped ? 'white' : 'black') }">
        <span class="side-token" :class="side"></span>{{ label }}
        <span v-if="current.turn === side && !result" class="turn" :class="{ error: current.check }">
          {{ current.check ? '被将军' : '行棋中' }}
        </span>
        <button v-if="side === (flipped ? 'white' : 'black')" class="flip"
          :aria-pressed="flipped" @click="pause(); flipped = !flipped">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m16 3 4 4-4 4M20 7H4m4 6-4 4 4 4M4 17h16" />
          </svg>翻转棋盘
        </button>
        <span v-else-if="hint" role="alert" class="error move-hint">{{ hint }}</span>
        <span v-else-if="!result || review" class="step-count">
          <b v-if="current.san">{{ current.san }}</b>{{ result || `第 ${ply} / ${last} 步` }}
        </span>
      </div>
      <ChessBoard :position="current" :flipped="flipped" :locked="!!review || locked || playing || atLimit"
        @move="move" @hint="hint = $event" />
      <div class="transport" role="group" aria-label="回放控制">
        <button aria-label="回到起点" title="回到起点 (Home)" :disabled="locked || !ply" @click="jump(0)">
          <svg viewBox="0 0 24 24"><path d="M5 5v14M18 5l-8 7 8 7" /></svg>
        </button>
        <button aria-label="上一步" title="上一步 (←)" :disabled="locked || !ply" @click="jump(ply - 1)">
          <svg viewBox="0 0 24 24"><path d="m15 5-7 7 7 7" /></svg>
        </button>
        <button class="play" :aria-label="playing ? '暂停回放' : '自动回放'" :disabled="locked || !last"
          :title="playing ? '暂停回放' : '自动回放'" @click="togglePlayback">
          <svg viewBox="0 0 24 24" fill="currentColor">
            <path v-if="playing" d="M7 5h3v14H7zM14 5h3v14h-3z" />
            <path v-else d="M7 4v16l13-8z" />
          </svg>
        </button>
        <button aria-label="下一步" title="下一步 (→)" :disabled="locked || ply === last" @click="jump(ply + 1)">
          <svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7" /></svg>
        </button>
        <button aria-label="跳到末步" title="跳到末步 (End)" :disabled="locked || ply === last" @click="jump(last)">
          <svg viewBox="0 0 24 24"><path d="M19 5v14M6 5l8 7-8 7" /></svg>
        </button>
      </div>
    </section>

    <section class="scoresheet" aria-labelledby="replay-title">
      <div class="score-head">
        <h1 id="replay-title">棋局回放</h1>
        <SoundControl />
        <a v-if="review?.id" class="accent" :href="pgnUrl(review.id)" download>导出 PGN</a>
        <button v-else-if="review" class="new-line" @click="$emit('back')">返回预览</button>
        <button v-else class="new-line" :disabled="locked" @click="load()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>新棋局
        </button>
      </div>
      <div v-if="review" class="record-info">
        <strong :title="players(review)">{{ players(review) }}</strong>
        <p>{{ review.side ? attribution[review.side] : '临时预览' }} · {{ results[review.result] }} ({{ review.result }})</p>
        <p v-if="review.id">{{ review.counts_for_record ? '计入本人战绩' : '不计入战绩' }}<span v-if="review.termination"> · {{ endings[review.termination] }}</span></p>
      </div>
      <div v-else class="examples" role="group" aria-label="特殊着法示例">
        <button v-for="sample in examples" :key="sample.name" :aria-pressed="sample === example"
          :disabled="locked" @click="load(sample)">{{ sample.name }}</button>
      </div>
      <p v-if="!review" class="guide">{{ example?.hint ?? '点击起止格或拖动棋子。练习仅保留在当前页面。' }}</p>
      <div class="move-heading">
        <span>回合</span><span>白方</span><span>黑方</span>
      </div>
      <div ref="list" class="move-list" role="group" aria-label="着法列表">
        <div v-for="row in rows" :key="row.number" class="move-row">
          <span>{{ row.number }}.</span>
          <template v-for="(_, side) in sides" :key="side">
            <button v-if="row[side]" :aria-current="row[side].ply === ply ? 'step' : undefined"
              :disabled="locked" @click="jump(row[side].ply)">{{ row[side].san }}</button>
            <span v-else>—</span>
          </template>
        </div>
        <div v-if="!last" class="empty-score">
          <img src="/knight.svg" alt="" width="48" height="48" />
          <strong>{{ sides[current.turn] }}先行</strong>
          <p>{{ review ? '仅有起始局面，没有着法。' : '走出第一步后，这里将显示着法。' }}</p>
        </div>
      </div>
      <div class="move-entry" :class="{ finished: !review && result }">
        <p role="status" aria-atomic="true">
          <template v-if="busy">正在校验着法…</template>
          <template v-else-if="review && result && review.result !== '*'">{{ result }} · {{ review.result }}</template>
          <template v-else-if="!review && result">{{ result }}</template>
          <template v-else>
            <strong>{{ current.san ?? '起始局面' }}</strong>
            {{ current.check ? '将军，' : ' · ' }}轮到{{ sides[current.turn] }}行棋
          </template>
        </p>
        <details v-if="review" class="fen-info">
          <summary>当前局面 FEN</summary>
          <code>{{ current.fen }}</code>
        </details>
        <div v-else-if="result" class="end-actions">
          <button class="again" :disabled="locked" @click="load()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v6h6M3 10a9 9 0 1 1 2 8" /></svg>重来一局
          </button>
          <button class="secondary" :disabled="locked" @click="newGame">新对局</button>
          <button class="secondary" :disabled="locked" @click="jump(0)">复盘</button>
        </div>
        <p v-else-if="atLimit">已达单盘练习上限（512 步），请开始新棋局</p>
        <form v-else @submit.prevent="move(input)">
          <input v-model="input" autocomplete="off" autocapitalize="off" spellcheck="false"
            :readonly="locked || playing" aria-label="输入着法坐标" placeholder="输入坐标，如 e2e4"
            @input="error = ''" />
          <button :disabled="locked || playing || !input.trim()">走棋</button>
        </form>
        <p v-if="error" role="alert" class="error">{{ error }}</p>
      </div>
    </section>
    <dialog ref="dialog" class="board-dialog" aria-labelledby="action-title"
      @cancel="promotion = ''; confirmation = undefined">
      <template v-if="promotion">
        <h2 id="action-title">选择升变棋子</h2>
        <div class="promotion">
          <button v-for="(name, code) in choices" :key="code" @click="choose(code)">{{ name }}</button>
        </div>
      </template>
      <template v-if="confirmation">
        <h2 id="action-title">{{ confirmation.title }}</h2>
        <p>{{ confirmation.message }}</p>
        <button class="primary" @click="choose()">{{ confirmation.label }}</button>
      </template>
      <button class="cancel" @click="promotion = ''; confirmation = undefined">取消</button>
    </dialog>
  </main>
  <main v-else class="center">
    <template v-if="error">
      <p role="alert" class="error">{{ error }}</p>
      <button class="accent" @click="load(examples[0])">重新加载棋盘</button>
    </template>
    <p v-else role="status">正在加载棋盘…</p>
  </main>
</template>
