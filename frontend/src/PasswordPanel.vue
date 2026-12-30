<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAccount, errorText } from './stores/account'
import PasswordField from './PasswordField.vue'
import { passwordError } from './api/account'

const account = useAccount()
const router = useRouter()
const open = ref(false)
const current = ref('')
const next = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)

function toggle() {
  open.value = !open.value
  current.value = next.value = confirm.value = error.value = ''
}

async function submit() {
  if (busy.value) return
  error.value = passwordError(current.value) || passwordError(next.value, confirm.value)
  if (error.value) return
  busy.value = true
  try {
    await account.updatePassword(current.value, next.value)
    await router.replace('/login')
  } catch (reason) {
    error.value = errorText(reason)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section class="panel security">
    <div class="toolbar">
      <h2>账号安全</h2>
      <button class="accent" :aria-expanded="open" :disabled="busy" @click="toggle">
        {{ open ? '取消' : '修改密码' }}
      </button>
    </div>
    <form v-if="open" @submit.prevent="submit">
      <p>修改后，所有设备都需要重新登录。</p>
      <input type="hidden" autocomplete="username" :value="account.user?.username" />
      <PasswordField id="current" v-model="current" label="当前密码" current />
      <PasswordField id="new" v-model="next" label="新密码" />
      <PasswordField id="confirm" v-model="confirm" label="确认新密码" />
      <p v-if="error" role="alert" class="error">{{ error }}</p>
      <button class="primary" :disabled="busy">{{ busy ? '修改中…' : '确认修改' }}</button>
    </form>
  </section>
</template>
