<template>
  <div class="chess-board" role="grid" aria-label="国际象棋棋盘">
    <button v-for="square in squares" :key="square" class="chess-square" :class="squareClass(square)" type="button" role="gridcell" :aria-label="square" :disabled="disabled" :draggable="!disabled && isOwnPiece(square)" @click="emit('select', square)" @dragstart="startDrag($event, square)" @dragover.prevent @drop.prevent="drop($event, square)">
      <span v-if="position[square]" class="piece" :class="position[square][0] === 'w' ? 'white-piece' : 'black-piece'">{{ pieces[position[square]] }}</span>
      <span v-if="lastMove && (lastMove.from === square || lastMove.to === square)" class="last-move" aria-hidden="true"></span>
      <span v-if="legalTargets.has(square)" class="legal-target" aria-hidden="true"></span>
      <span v-if="rankOf(square) === (orientation === 'white' ? 8 : 1)" class="rank-label">{{ square[1] }}</span>
      <span v-if="fileOf(square) === (orientation === 'white' ? 'a' : 'h')" class="file-label">{{ square[0] }}</span>
    </button>
  </div>
</template>
<script setup lang="ts">
import { computed, toRefs } from 'vue';
const props = defineProps<{ position: Record<string, string>; orientation: 'white' | 'black'; selected: string | null; legalTargets: Set<string>; lastMove: { from: string; to: string } | null; ownColor: 'w' | 'b'; checkSquare?: string | null; disabled?: boolean }>();
const emit = defineEmits<{ (event: 'select', square: string): void; (event: 'move', payload: { from: string; to: string }): void }>();
const { position, orientation, legalTargets, lastMove, ownColor, checkSquare, disabled } = toRefs(props);
const pieces: Record<string, string> = { wp: '♙', wn: '♘', wb: '♗', wr: '♖', wq: '♕', wk: '♔', bp: '♟', bn: '♞', bb: '♝', br: '♜', bq: '♛', bk: '♚' };
const squares = computed(() => { const files = orientation.value === 'white' ? 'abcdefgh' : 'hgfedcba'; const ranks = orientation.value === 'white' ? '87654321' : '12345678'; return [...ranks].flatMap((rank) => [...files].map((file) => `${file}${rank}`)); });
function fileOf(square: string) { return square[0]; } function rankOf(square: string) { return Number(square[1]); }
function isOwnPiece(square: string) { return position.value[square]?.[0] === ownColor.value; }
function squareClass(square: string) { const file = square.charCodeAt(0) - 97; const rank = Number(square[1]) - 1; return { light: (file + rank) % 2 === 0, dark: (file + rank) % 2 !== 0, selected: props.selected === square, 'check-square': checkSquare.value === square, 'is-legal-target': legalTargets.value.has(square) }; }
function startDrag(event: DragEvent, square: string) { if (disabled.value || !isOwnPiece(square)) { event.preventDefault(); return; } event.dataTransfer?.setData('text/plain', square); }
function drop(event: DragEvent, to: string) { if (disabled.value) return; const from = event.dataTransfer?.getData('text/plain'); if (from) emit('move', { from, to }); }
</script>