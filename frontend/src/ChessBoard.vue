<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Chessground } from '@lichess-org/chessground'
import type { Api } from '@lichess-org/chessground/api'
import type { Config } from '@lichess-org/chessground/config'
import { destinations, squares, type Position } from './replay'
import '@lichess-org/chessground/assets/chessground.base.css'
import '@lichess-org/chessground/assets/chessground.cburnett.css'

const props = defineProps<{ position: Position, flipped: boolean, locked: boolean }>()
const emit = defineEmits<{ move: [uci: string], hint: [message: string] }>()
const root = ref<HTMLElement>()
let ground: Api | undefined

// Chessground filters illegal moves before its after callback. Explain the
// rejected click or drop using the same destinations, without moving a piece.
function explain(event: PointerEvent) {
  if (!ground || props.locked || props.position.termination || !event.isPrimary) return
  const down = event.type === 'pointerdown'
  const { selected, movable, pieces, draggable } = ground.state
  const from = down ? selected : draggable.current?.orig
  const to = ground.getKeyAtDomPos([event.clientX, event.clientY])
  if (down) emit('hint', '')
  if (!to || from === to || pieces.get(to)?.color === props.position.turn) return
  if (from && !movable.dests?.get(from)?.includes(to)) {
    emit('hint', props.position.check ? '被将军，必须先解将' : `${from} 不能走到 ${to}`)
  } else if (down && !from && pieces.has(to)) {
    emit('hint', props.position.turn === 'white' ? '轮到白方行棋' : '轮到黑方行棋')
  }
}

function config(): Config {
  const node = props.position
  const canMove = !props.locked && !node.termination
  return {
    fen: node.fen,
    orientation: props.flipped ? 'black' : 'white',
    turnColor: node.turn,
    check: node.check,
    lastMove: node.uci ? squares(node.uci) : undefined,
    movable: {
      free: false,
      color: canMove ? node.turn : undefined,
      dests: destinations(canMove ? node.legal_moves : []),
      events: {
        after(from, to) {
          // Chessground schedules this callback after moving a piece locally.
          if (ground && node === props.position && !props.locked) emit('move', from + to)
        },
      },
    },
  }
}

onMounted(() => {
  ground = Chessground(root.value!, {
    ...config(),
    premovable: { enabled: false },
    drawable: { enabled: false, visible: false },
    animation: { enabled: !matchMedia('(prefers-reduced-motion: reduce)').matches, duration: 160 },
  })
})
watch(() => [props.position, props.flipped, props.locked], () => {
  emit('hint', '')
  ground?.cancelMove()
  ground?.set(config())
})
onBeforeUnmount(() => {
  ground?.destroy()
  ground = undefined
})
</script>

<template>
  <div ref="root" class="practice-board" role="img"
    @pointerdown="explain" @pointerup="explain"
    :aria-label="`国际象棋棋盘，${flipped ? '黑' : '白'}方在下，第 ${position.ply} 步`" />
</template>

<style>
.practice-board { width: 100%; aspect-ratio: 1; container-type: inline-size; }
.practice-board cg-container { left: 50%; transform: translateX(-50%); }
.practice-board cg-board {
  background: conic-gradient(#749553 25%, #f5f3ee 0 50%, #749553 0 75%, #f5f3ee 0) 0 0 / 25% 25%;
  border-radius: 7px;
}
.practice-board square.last-move { background: #ffdc398a; }
.practice-board square.selected { box-shadow: inset 0 0 0 4px #075941; background: #18b17d55; }
.practice-board square.move-dest { background: radial-gradient(#183c30a6 22%, transparent 24%); }
.practice-board square.move-dest.oc { background: radial-gradient(transparent 58%, #183c3080 60%); }
.practice-board square.check { background: radial-gradient(#f53535 30%, #ed463c99 58%, transparent 72%); }
.practice-board coords { font: 700 clamp(10px, 2.1cqw, 14px)/1.2 "Segoe UI", sans-serif; opacity: 1; }
.practice-board coords.ranks { top: 2px; left: 3px; }
.practice-board coords.ranks coord { transform: none; }
.practice-board coords.files {
  bottom: 1px;
  left: 0;
  height: auto;
  text-transform: lowercase;
  text-align: right;
}
.practice-board coords.files coord { padding-right: 4px; }
.practice-board coords coord { color: #f5f3ee; }
.practice-board coords.ranks:not(.black) coord:nth-child(even),
.practice-board coords.files:not(.black) coord:nth-child(even),
.practice-board coords.ranks.black coord:nth-child(odd),
.practice-board coords.files.black coord:nth-child(odd) { color: #466338; }
</style>
