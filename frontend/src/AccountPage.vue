<script setup lang="ts">
import { ref } from 'vue'
import { useAccount, errorText, type Preferences } from './stores/account'
import PasswordPanel from './PasswordPanel.vue'

const account = useAccount()
const name = ref(account.user?.display_name ?? '')
const message = ref('')
const busy = ref(false)
const error = ref('')
const preferenceError = ref('')
const themes = { dark: '深色', light: '浅色' }
const options = { allow_takeback: '允许悔棋申请', board_flipped: '默认翻转棋盘' }

async function save(update: Partial<Preferences>) {
  preferenceError.value = ''
  try {
    await account.savePreferences(update)
  } catch (reason) {
    preferenceError.value = errorText(reason)
  }
}

async function saveName() {
  if (busy.value) return
  error.value = message.value = ''
  const value = name.value.trim()
  if (!value || Array.from(value).length > 32 || /\p{C}/u.test(value)) {
    error.value = '显示名需为 1 至 32 个可见字符'
    return
  }
  busy.value = true
  try {
    await account.rename(value)
    name.value = value
    message.value = '显示名已保存'
  } catch (reason) {
    error.value = errorText(reason)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <main v-if="account.user && account.settings" class="account frame">
    <h1>个人中心</h1>
    <div class="account-grid">
      <section class="panel profile">
        <div class="avatar"><img src="/knight.svg" alt="" width="52" /></div>
        <h2>{{ account.user.display_name }}</h2>
        <p>@{{ account.user.username }}</p>
        <RouterLink v-if="account.user.role === 'admin'" class="accent" to="/admin">管理后台</RouterLink>
        <form @submit.prevent="saveName">
          <div class="field">
            <label for="display">显示名</label>
            <input id="display" v-model="name" autocomplete="nickname" required @input="message = error = ''" />
          </div>
          <p v-if="error" role="alert" class="error">{{ error }}</p>
          <p v-if="message" role="status" class="ok">{{ message }}</p>
          <button class="primary" :disabled="busy || name === account.user.display_name">保存显示名</button>
        </form>
      </section>
      <div class="settings">
        <section class="panel">
          <h2>界面主题</h2>
          <div class="themes" role="group" aria-label="界面主题">
            <button v-for="(label, mode) in themes" :key="mode" :class="mode"
              :aria-pressed="account.theme === mode" :disabled="account.saving"
              @click="save({ theme: mode })">
              <span class="sample" aria-hidden="true"><span></span></span>
              {{ label }}
              <svg v-if="account.theme === mode" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m5 12 5 5 9-10" />
              </svg>
            </button>
          </div>
          <h2>对弈偏好</h2>
          <button v-for="(label, key) in options" :key="key" class="preference" role="switch"
            :aria-checked="account.settings[key]" :disabled="account.saving"
            @click="save({ [key]: !account.settings[key] })">
            {{ label }}<span aria-hidden="true"></span>
          </button>
          <p v-if="preferenceError" role="alert" class="error">{{ preferenceError }}</p>
        </section>
        <PasswordPanel />
      </div>
    </div>
  </main>
</template>
