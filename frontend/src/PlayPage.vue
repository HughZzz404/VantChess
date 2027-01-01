<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from './api/client'
import { colors, controlLabel, controls, invitation, messageId, type Color, type ActiveRoom } from './play'
import { useAccount, errorText } from './stores/account'
import './rooms.css'

const router = useRouter()
const route = useRoute()
const account = useAccount()
const color = ref<Color>('white')
const control = ref('10+0')
const code = ref('')
const invite = computed(() => invitation(route.hash))
const error = ref('')
const busy = ref(false)
const recent = ref<ActiveRoom[]>([])
let key = messageId()
watch([color, control], () => { key = messageId() })

onMounted(async () => {
  try {
    recent.value = (await api.get<ActiveRoom[]>('/rooms')).data
  } catch (reason) {
    error.value = errorText(reason)
  }
})

async function enter(create: boolean) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    const response = create
      ? await api.post<ActiveRoom>('/rooms', { color: color.value, time_control: control.value },
        { headers: { ...account.writeHeaders(), 'Idempotency-Key': key } })
      : await api.post<ActiveRoom>('/rooms/join', invite.value ? { invite: invite.value } : { code: code.value.trim() },
        { headers: account.writeHeaders() })
    await router.replace('/rooms/' + response.data.id)
  } catch (reason) {
    error.value = errorText(reason)
  } finally {
    busy.value = false
  }
}

function useCode() {
  error.value = ''
  void router.replace('/play')
}
</script>

<template>
  <main class="lobby">
    <h1>在线对弈</h1>
    <div class="lobby-grid" :class="{ invited: invite }">
      <form class="panel setup" @submit.prevent="enter(true)">
        <h2>创建房间</h2>
        <p>选择执棋颜色和时限，邀请一位棋手。</p>
        <fieldset>
          <legend>我执</legend>
          <div class="choices">
            <button v-for="(name, side) in colors" :key="side" type="button"
              :disabled="busy" :aria-pressed="color === side" @click="color = side">
              <i class="stone" :class="side"></i>{{ name }}
            </button>
          </div>
        </fieldset>
        <fieldset>
          <legend>时限</legend>
          <div class="choices times">
            <button v-for="value in controls" :key="value" type="button" :disabled="busy"
              :aria-pressed="control === value" @click="control = value">{{ value }}</button>
          </div>
          <p>{{ controlLabel(control) }}</p>
        </fieldset>
        <button class="primary" :disabled="busy">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>创建房间
        </button>
      </form>
      <form class="panel joining" @submit.prevent="enter(false)">
        <div class="duel-art" aria-hidden="true">
          <img src="/knight.svg" alt="" /><img src="/knight.svg" alt="" />
        </div>
        <h2>{{ invite ? '收到对弈邀请' : '加入房间' }}</h2>
        <p v-if="invite">加入后，双方都准备好才开始计时。</p>
        <template v-else>
          <label for="room-code">输入对方分享的房间号</label>
          <input id="room-code" v-model.trim="code" autocomplete="off" placeholder="8 位房间号"
            maxlength="8" minlength="8" required autocapitalize="characters" spellcheck="false" />
        </template>
        <button class="primary" :class="{ secondary: !invite }" :disabled="busy || (!invite && code.length !== 8)">加入房间</button>
        <button v-if="invite" class="accent" type="button" @click="useCode">改用房间号</button>
      </form>
    </div>
    <p v-if="error" class="center error" role="alert">{{ error }}</p>
    <section v-if="recent.length" class="active-rooms">
      <h2>我的房间</h2>
      <RouterLink v-for="room in recent" :key="room.id" :to="'/rooms/' + room.id">
        <b>{{ room.code }}</b>{{ room.time_control }}<span>{{ room.game_id ? '继续对弈' : '返回房间' }} →</span>
      </RouterLink>
    </section>
  </main>
</template>
