<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { configureSound, cues, enabled, playCue, prepareSound, stopEndSound, timbre, timbres } from './moveSound'

const dialog = ref<HTMLDialogElement>()
const gestures = ['pointerdown', 'keydown', 'touchend']
onMounted(() => gestures.forEach(name => window.addEventListener(name, prepareSound, true)))
onUnmounted(() => {
  stopEndSound()
  gestures.forEach(name => window.removeEventListener(name, prepareSound, true))
})
</script>

<template>
  <button class="sound-control" aria-label="棋子音效" aria-haspopup="dialog"
    :title="enabled ? '棋子音效 · ' + timbres[timbre] : '棋子音效 · 已静音'" @click="dialog?.showModal()">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M11 4 5.8 9H3v6h2.8L11 20z" />
      <path v-if="enabled" d="M15 9a4.3 4.3 0 0 1 0 6m3-9a8.5 8.5 0 0 1 0 12" />
      <path v-else d="m16 10 5 5m0-5-5 5" />
    </svg>
  </button>
  <dialog ref="dialog" class="board-dialog sound-options" aria-label="棋子音效">
    <header>
      <h2>棋子音效</h2>
      <button role="switch" aria-label="启用音效" :aria-checked="enabled"
        @click="configureSound(!enabled, timbre)">{{ enabled ? '已开启' : '已静音' }}</button>
    </header>
    <div role="group" aria-label="音色">
      <button v-for="(label, tone) in timbres" :key="tone" :aria-pressed="tone === timbre"
        :disabled="!enabled" @click="configureSound(true, tone); playCue('move')">{{ label }}</button>
    </div>
    <p>试听</p>
    <div role="group" aria-label="试听" class="previews">
      <button v-for="(label, cue) in cues" :key="cue" :disabled="!enabled" @click="playCue(cue)">{{ label }}</button>
    </div>
    <button class="cancel" @click="dialog?.close()">完成</button>
  </dialog>
</template>

<style scoped>
.practice .sound-control { display: grid; place-items: center; margin-left: auto; min-width: 40px; color: var(--muted); }
.sound-control svg { width: 21px; height: 21px; }
.sound-options header, .sound-options div { display: flex; align-items: center; gap: 6px; }
.sound-options .previews { display: grid; grid-template-columns: repeat(3, 1fr); }
.sound-options header { justify-content: space-between; margin-bottom: 16px; border: 0; }
.sound-options header button { padding-inline: 12px; }
.sound-options p { margin: 18px 0 6px; color: var(--muted); font-size: 13px; }
.sound-options div button { flex: 1; border: 1px solid var(--border); padding: 0; }
.sound-options [aria-pressed=true], .sound-options [aria-checked=true] { background: var(--soft); color: var(--green); }
.sound-options button:disabled { opacity: .45; }
</style>
