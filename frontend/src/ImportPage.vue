<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue'
import { api } from './api/client'
import { sides, players, results, type Batch, type Preview, type Receipt, type Review, type Side } from './api/games'
import { errorText, useAccount } from './stores/account'
import type { Position } from './replay'
import BoardPage from './BoardPage.vue'
import './games.css'

const account = useAccount()
const pgn = ref('')
const fen = ref('')
const editor = ref<HTMLTextAreaElement>()
const fenInput = ref<HTMLInputElement>()
const picker = ref<HTMLInputElement>()
const file = shallowRef<File>()
const busy = ref(false)
const error = ref('')
const notice = ref('')
const batch = ref('')
const review = shallowRef<Review>()
type Row = Omit<Preview, 'status'> & {
  checked: boolean, side: Side, status: Preview['status'] | 'saved'
}
const rows = ref<Row[]>([])
const selected = computed(() => rows.value.filter(row => row.checked && row.status === 'ready'))
const labels = { ready: '可导入', invalid: '无效', duplicate: '重复', saved: '已保存' }
let retry: { body: string, key: string } | undefined

function reset() {
  rows.value = []
  file.value = undefined
  error.value = notice.value = ''
  retry = undefined
}

async function pickFile() {
  const chosen = picker.value?.files?.[0]
  if (!chosen) return
  picker.value!.value = ''
  busy.value = true
  try {
    if (chosen.size > 512 * 1024) {
      error.value = '棋谱大小不能超过 512 KiB'
      return
    }
    const content = new TextDecoder('utf-8', { fatal: true }).decode(await chosen.arrayBuffer())
    reset()
    pgn.value = content
    file.value = chosen
  } catch {
    error.value = '无法读取文件，请选择 UTF-8 编码的 PGN 文件'
  } finally {
    busy.value = false
  }
}

function sample() {
  reset()
  fen.value = ''
  const mate = '[Event "双步将死"]\n[White "Alice"]\n[Black "Bob"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1'
  const custom = '[Event "黑方先行"]\n[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 17"]\n\n17... Kd7 18. e4 *'
  pgn.value = [mate, mate.replace('Qh4#', 'Qh9'), mate, custom].join('\n\n')
  void preview()
}

async function preview() {
  busy.value = true
  error.value = notice.value = ''
  try {
    if (account.unavailable) await account.restore()
    const form = new FormData()
    if (file.value) form.append('file', file.value)
    if (fen.value.trim()) form.append('initial_fen', fen.value.trim())
    const body = file.value ? form : { pgn: pgn.value, initial_fen: fen.value.trim() || undefined }
    const { data } = await api.post<Batch>('/imports/preview', body, { headers: account.writeHeaders() })
    batch.value = data.batch_id
    retry = undefined
    rows.value = data.items.map(item => ({ ...item, side: 'study', checked: item.status === 'ready' }))
    await nextTick()
    if (matchMedia('(max-width: 820px)').matches) {
      document.getElementById('checks')?.scrollIntoView({ block: 'start' })
    }
  } catch (reason) {
    error.value = errorText(reason)
  } finally {
    busy.value = false
  }
}

function locate(row: Row) {
  const issue = row.error!
  if (fen.value && issue.message.includes('FEN')) {
    fenInput.value?.select()
    return
  }
  const area = editor.value!
  const lines = area.value.split('\n')
  const start = lines.slice(0, issue.line - 1).reduce((n, line) => n + line.length + 1, 0)
  area.focus()
  area.setSelectionRange(start, start + (lines[issue.line - 1]?.length ?? 0))
  area.scrollTop = (issue.line - 1) * parseFloat(getComputedStyle(area).lineHeight)
}

let scroll = 0
async function play(row: Row) {
  busy.value = true
  error.value = ''
  try {
    const { data } = await api.get<Position[]>('/imports/' + batch.value + '/' + row.number)
    scroll = window.scrollY
    review.value = { ...row, positions: data, side: undefined }
    window.scrollTo(0, 0)
  } catch (reason) {
    error.value = errorText(reason)
  } finally {
    busy.value = false
  }
}

async function back() {
  review.value = undefined
  await nextTick()
  window.scrollTo(0, scroll)
}

async function save() {
  const items = selected.value.map(({ number, side }) => ({ number, side }))
  if (!items.length || busy.value) return
  const body = JSON.stringify(items)
  if (retry?.body !== body) retry = { body, key: crypto.getRandomValues(new Uint32Array(4)).join('-') }
  busy.value = true
  notice.value = error.value = ''
  try {
    const { data } = await api.post<Receipt>('/imports/' + batch.value + '/confirm', { items }, {
      headers: { ...account.writeHeaders(), 'Idempotency-Key': retry.key },
    })
    for (const item of data.items) Object.assign(rows.value[item.number - 1], item, { checked: false })
    const count = data.items.filter(item => item.status === 'saved').length
    notice.value = '已保存 ' + count + ' 盘' + (count < items.length ? '，其余已跳过' : '')
    retry = undefined
  } catch (reason) {
    error.value = errorText(reason)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <BoardPage v-if="review" :review="review" @back="back" />
  <main v-else class="library">
    <div class="library-head">
      <div>
        <h1>导入棋谱</h1>
        <p>上传文件或粘贴 PGN，也可以从一个 FEN 局面开始。</p>
      </div>
      <button v-if="!pgn && !fen" class="sample-link" :disabled="busy" @click="sample">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6l2 2h8v14H4zM8 11h8m-8 4h5" /></svg>
        试用四盘示例
      </button>
    </div>
    <div class="import-grid">
      <form class="panel editor" @submit.prevent="preview">
        <div class="tool-row">
          <label for="pgn">PGN 原文</label>
          <input ref="picker" type="file" hidden accept=".pgn,.txt" @change="pickFile" />
          <button type="button" class="outline" :disabled="busy" @click="picker?.click()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v5h16v-5M12 16V4m-5 5 5-5 5 5" /></svg>
            上传文件
          </button>
        </div>
        <textarea id="pgn" ref="editor" v-model="pgn" :readonly="busy" spellcheck="false"
          placeholder="粘贴一盘或多盘棋谱，盘与盘之间留一空行。"
          autocapitalize="off" @input="reset" />
        <p class="file-caption">{{ file?.name ?? 'UTF-8 · 最大 512 KiB · 每次最多 50 盘' }}</p>
        <label for="fen">起始局面 FEN <span>选填</span></label>
        <input id="fen" ref="fenInput" v-model="fen" spellcheck="false" :readonly="busy"
          placeholder="默认标准开局，PGN 已含 FEN 时留空" autocapitalize="off" @input="reset" />
        <button class="primary" :disabled="busy || !(pgn.trim() || fen.trim())">校验棋谱</button>
        <p v-if="error && !rows.length" role="alert" class="error">{{ error }}</p>
      </form>

      <section id="checks" class="panel checks" aria-labelledby="checks-title" aria-live="polite">
        <div class="tool-row">
          <h2 id="checks-title">逐盘确认</h2>
          <p v-if="rows.length">共 {{ rows.length }} 盘</p>
        </div>
        <div v-if="!rows.length" class="no-checks">
          <div class="paper"><img src="/knight.svg" width="60" alt="" /></div>
          <h3>{{ busy ? '正在读取棋谱…' : '等待校验' }}</h3>
          <p>校验后可逐盘查看赛果、重复提示和错误位置。</p>
          <p>{{ account.user ? '仅供学习和结果未知的棋谱不计入战绩。' : '游客可临时回放，登录后可保存棋谱。' }}</p>
        </div>
        <template v-else>
          <div class="checks-list">
            <article v-for="row in rows" :key="row.number" :aria-label="'第 ' + row.number + ' 盘'">
              <div class="tool-row row-top">
                <input v-if="account.user" v-model="row.checked" type="checkbox" :disabled="busy || row.status !== 'ready'"
                  :aria-label="'选择第 ' + row.number + ' 盘'" />
                <span class="serial">{{ row.number.toString().padStart(2,'0') }}</span>
                <strong>{{ row.event !== '?' ? row.event : players(row) }}</strong>
                <span class="badge" :class="row.status">{{ labels[row.status] }}</span>
              </div>
              <button v-if="row.error" class="issue" @click="locate(row)">
                第 {{ row.error.line }} 行<span v-if="row.error.ply"> · 第 {{ row.error.ply }} 步</span> · {{ row.error.message }}
              </button>
              <template v-else>
                <p class="metadata">{{ row.event !== '?' ? players(row) + ' · ' : '' }}{{ row.moves.length }} 步 · {{ results[row.result] }} ({{ row.result }})</p>
                <div class="row-actions">
                  <p v-if="row.status === 'duplicate'">{{ row.game_id ? '已在我的棋局中' : '与第 ' + row.duplicate_of + ' 盘重复' }}</p>
                  <select v-else-if="account.user && row.status === 'ready'" v-model="row.side" :disabled="busy || !row.checked"
                    :aria-label="'第 ' + row.number + ' 盘归属'">
                    <option v-for="(label, code) in sides" :key="code" :value="code">{{ label }}</option>
                  </select>
                  <p v-else-if="row.status === 'saved'">{{ sides[row.side] }}</p>
                  <RouterLink v-if="row.game_id" class="accent" :to="'/games/' + row.game_id + '/review'">回放</RouterLink>
                  <button v-else :disabled="busy" class="accent" @click="play(row)">回放</button>
                </div>
              </template>
            </article>
          </div>
          <p v-if="error" role="alert" class="error">{{ error }}</p>
          <div v-if="account.user" class="confirm">
            <div v-if="notice" class="tool-row">
              <p role="status" class="ok">{{ notice }}</p>
              <RouterLink to="/games" class="accent">查看我的棋局</RouterLink>
            </div>
            <p v-else>仅供学习和结果未知的棋谱不计入战绩。</p>
            <button v-if="!notice || rows.some(row => row.status === 'ready')" class="primary"
              :disabled="busy || !selected.length" @click="save">确认保存 {{ selected.length }} 盘</button>
          </div>
          <div v-else class="confirm">
            <p>游客仅可临时回放，预览保留 30 分钟。请先保留原文，登录后重新校验即可保存。</p>
            <RouterLink class="accent" to="/login">登录</RouterLink>
          </div>
        </template>
      </section>
    </div>
  </main>
</template>
