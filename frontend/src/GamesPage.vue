<script setup lang="ts">
import { ref, watch } from 'vue'
import { api } from './api/client'
import { sides, results, players, pgnUrl, type Game } from './api/games'
import { errorText } from './stores/account'
import './games.css'

const side = ref('')
const result = ref('')
const games = ref<Game[]>([])
const cursor = ref<string | null>(null)
const busy = ref(false)
const error = ref('')
let sequence = 0

async function load(more = false) {
  const request = ++sequence
  busy.value = true
  error.value = ''
  if (!more) {
    games.value = []
    cursor.value = null
  }
  try {
    const { data } = await api.get<{ items: Game[], next_cursor: string | null }>('/games', {
      params: { side: side.value || undefined, result: result.value || undefined, cursor: cursor.value },
    })
    if (request === sequence) {
      games.value.push(...data.items)
      cursor.value = data.next_cursor
    }
  } catch (reason) {
    if (request === sequence) error.value = errorText(reason)
  } finally {
    if (request === sequence) busy.value = false
  }
}
watch([side, result], () => load(), { immediate: true })
</script>

<template>
  <main class="library">
    <div class="library-head">
      <div>
        <h1>我的棋局</h1>
        <p>按保存时间排列，包含已结束的平台对局和个人导入棋谱。</p>
      </div>
      <RouterLink class="primary" to="/import">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>导入棋谱
      </RouterLink>
    </div>
    <section class="panel game-list" aria-label="已保存棋谱">
      <div class="filters">
        <select v-model="side" aria-label="筛选归属">
          <option value="">全部归属</option>
          <option v-for="(label, code) in sides" :key="code" :value="code">{{ label }}</option>
        </select>
        <select v-model="result" aria-label="筛选赛果">
          <option value="">全部赛果</option>
          <option v-for="(label, code) in results" :key="code" :value="code">{{ label }}</option>
        </select>
      </div>
      <article v-for="game in games" :key="game.id" class="game-row">
        <div class="match">
          <strong>{{ players(game) }}</strong>
          <p>{{ game.event !== '?' ? game.event + ' · ' : '' }}{{ game.plies }} 步{{ game.time_control ? ' · ' + game.time_control : '' }}</p>
          <p>{{ game.date && !game.date.includes('?') ? game.date : new Date(game.imported_at).toLocaleDateString('zh-CN') + ' 导入' }}</p>
        </div>
        <div class="game-result">
          <b>{{ game.result }}</b>
          <p>{{ results[game.result] }}</p>
        </div>
        <div class="game-side">
          {{ sides[game.side] }}
          <p>{{ game.counts_for_record ? '计入本人战绩' : '不计入战绩' }}</p>
        </div>
        <div class="row-actions">
          <RouterLink :to="'/games/' + game.id + '/review'" class="accent">回放</RouterLink>
          <a :href="pgnUrl(game.id)" download>导出 PGN</a>
        </div>
      </article>
      <div v-if="error" class="center">
        <p class="error" role="alert">{{ error }}</p>
        <button class="accent" @click="load(!!cursor)">重试</button>
      </div>
      <p v-else-if="busy" role="status" class="center">正在加载棋谱…</p>
      <div v-else-if="!games.length" class="no-checks">
        <div class="paper"><img src="/knight.svg" width="60" alt="" /></div>
        <h3>{{ side || result ? '没有符合条件的棋局' : '还没有保存棋谱' }}</h3>
        <button v-if="side || result" class="accent" @click="side = result = ''">清除筛选</button>
        <p v-else>导入 PGN 或 FEN 后，就可以在这里回放和导出。</p>
      </div>
      <button v-else-if="cursor" class="more accent" @click="load(true)">加载更多</button>
    </section>
  </main>
</template>
