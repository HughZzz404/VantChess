<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from './api/client'
import { prepareSound } from './moveSound'
import { colors, controlLabel, type Room } from './play'
import { useAccount, errorText } from './stores/account'
import './rooms.css'

const account = useAccount()
const router = useRouter()
const path = '/rooms/' + useRoute().params.id
const room = ref<Room>()
const me = computed(() => room.value?.[room.value.color])
const link = computed(() => location.origin + room.value?.invite_url)
const copied = ref('')
const busy = ref(false)
const problem = ref('')
const error = ref('')
let sequence = 0
let timer: number

async function update(action: 'read' | 'ready' | 'leave' = 'read') {
  if (busy.value) return
  if (action === 'ready') prepareSound()
  const request = ++sequence
  busy.value = action !== 'read'
  if (busy.value) error.value = ''
  try {
    const config = { headers: account.writeHeaders() }
    if (action === 'leave') {
      await api.delete(path + '/seat', config)
      if (request === sequence) await router.replace('/play')
      return
    }
    const { data } = action === 'ready'
      ? await api.put<Room>(path + '/ready', { ready: !me.value?.ready }, config)
      : await api.get<Room>(path)
    if (request !== sequence) return
    problem.value = ''
    room.value = data
    if (data.game_id) await router.replace('/games/' + data.game_id + '/play')
  } catch (reason) {
    if (request !== sequence) return
    if (action === 'read') problem.value = errorText(reason)
    else error.value = errorText(reason)
  } finally {
    if (request === sequence) {
      busy.value = false
      window.clearTimeout(timer)
      timer = window.setTimeout(update, problem.value ? 3000 : 800)
    }
  }
}

async function copy(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value)
    copied.value = label + '已复制'
  } catch {
    copied.value = '请选中房间号或下方链接，手动复制'
  }
}

onMounted(() => update())
onUnmounted(() => { sequence++; window.clearTimeout(timer) })
</script>

<template>
  <main class="lobby waiting">
    <template v-if="room">
      <div class="room-title">
        <h1>对弈房间</h1>
        <button class="exit-room" :disabled="busy" @click="update('leave')">离开房间</button>
      </div>
      <section class="panel">
        <div class="share">
          <div><p>房间号</p><b>{{ room.code }}</b></div>
          <button @click="copy(room.code, '房间号')">复制房间号</button>
          <button class="invite-link" @click="copy(link, '邀请链接')">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 15 6-6M7 11l-2 2a4.24 4.24 0 1 0 6 6l2-2m-2-10 2-2a4.24 4.24 0 1 1 6 6l-2 2"/></svg>复制邀请链接
          </button>
        </div>
        <details>
          <summary>查看邀请链接</summary>
          <code>{{ link }}</code>
        </details>
        <p class="ok" role="status">{{ copied }}</p>
        <div class="seats">
          <div v-for="(name, side) in colors" :key="side" class="seat">
            <i class="stone" :class="side"></i>
            <p>{{ name }}{{ room.color === side ? ' · 我' : '' }}</p>
            <strong>{{ room[side]?.name || '等待加入' }}</strong>
            <p :class="{ ok: room[side]?.ready }">{{ room[side]?.ready ? '已准备' : room[side] ? '未准备' : '空席' }}</p>
          </div>
        </div>
        <p class="control-note"><b>{{ room.time_control }}</b>{{ controlLabel(room.time_control) }}</p>
        <button class="primary" :disabled="busy || !!problem || !room.white || !room.black" @click="update('ready')">
          {{ !room.white || !room.black ? '等待对手加入' : me?.ready ? '取消准备' : '准备' }}
        </button>
        <p class="center">双方准备后立即开局，白方先行并开始计时。</p>
      </section>
    </template>
    <p v-else-if="!problem" class="center">正在进入房间…</p>
    <p v-if="problem || error" role="alert" class="center error">{{ problem || error }}</p>
    <RouterLink v-if="problem" to="/play" class="accent">返回在线对弈</RouterLink>
  </main>
</template>
