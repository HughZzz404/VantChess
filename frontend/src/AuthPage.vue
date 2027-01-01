<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { errorText, useAccount } from './stores/account'
import PasswordField from './PasswordField.vue'
import { usernameError, passwordError } from './api/account'
import { invitation } from './play'

const route = useRoute()
const registering = route.path === '/register'
const router = useRouter()
const account = useAccount()
const username = ref('')
const password = ref('')
const confirm = ref('')
const busy = ref(false)
const error = ref('')
let key: string | undefined
watch([username, password], () => { key = undefined })

async function submit() {
  if (busy.value) return
  account.notice = ''
  error.value = usernameError(username.value)
    || passwordError(password.value, registering ? confirm.value : undefined)
  if (error.value) return
  busy.value = true
  try {
    if (registering) key ??= crypto.getRandomValues(new Uint32Array(4)).join('-')
    await account.signIn(username.value.trim(), password.value, key)
    const invite = invitation(route.hash)
    await router.replace(invite ? '/play#invite=' + invite : route.hash === '#play' ? '/play' : '/account')
  } catch (reason) {
    error.value = errorText(reason)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main class="auth-layout">
    <div class="art" aria-hidden="true"><img src="/endgame.svg" alt="" /></div>
    <form class="auth-form" @submit.prevent="submit">
      <h1>{{ registering ? '创建账号' : '欢迎回来' }}</h1>
      <p v-if="invitation(route.hash)">收到对弈邀请，登录后即可加入房间。</p>
      <p v-else>{{ registering ? '注册后将自动登录 VantChess' : '登录你的 VantChess 账号' }}</p>
      <div class="field">
        <label for="username">用户名</label>
        <input id="username" v-model="username" autocomplete="username" autocapitalize="none" :spellcheck="false"
          :placeholder="registering ? '2 至 32 个字符' : '请输入用户名'" required />
      </div>
      <PasswordField id="password" v-model="password" label="密码" :current="!registering" />
      <PasswordField v-if="registering" id="confirm" v-model="confirm" label="确认密码" />
      <p v-if="error || account.unavailable" role="alert" class="error">{{ error || '账号服务暂不可用，请稍后重试' }}</p>
      <p v-else-if="account.notice" role="status" class="ok">{{ account.notice }}</p>
      <button class="primary" :disabled="busy">
        {{ busy ? '提交中…' : registering ? '注册' : '登录' }}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7" /></svg>
      </button>
      <p class="switch-auth">
        {{ registering ? '已有账号？' : '还没有账号？' }}
        <RouterLink :to="(registering ? '/login' : '/register') + route.hash">{{ registering ? '登录' : '注册' }}</RouterLink>
      </p>
    </form>
  </main>
</template>
