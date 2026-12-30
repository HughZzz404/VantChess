<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useAccount, errorText, type Profile } from './stores/account'
import { api } from './api/client'

const account = useAccount()
const users = ref<(Profile & { status: 'active' | 'disabled' })[]>([])
const next = ref<string | null>(null)
const busy = ref(false)
const error = ref('')

async function load() {
  busy.value = true
  error.value = ''
  try {
    const { data } = await api.get('/admin/users', { params: { cursor: next.value } })
    users.value.push(...data.items)
    next.value = data.next_cursor
  } catch (reason) {
    error.value = errorText(reason)
  } finally {
    busy.value = false
  }
}

onMounted(() => { if (account.user?.role === 'admin') void load() })
</script>

<template>
  <main class="frame account">
    <template v-if="account.user?.role === 'admin'">
      <h1>账号管理</h1>
      <ul class="panel">
        <li v-for="user in users" :key="user.id">
          <strong>{{ user.display_name }}</strong> @{{ user.username }}
          <span class="state">{{ user.status === 'active' ? '正常' : '已停用' }}</span>
        </li>
      </ul>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <button v-if="next || error" :disabled="busy" class="link-button" @click="load">{{ error ? '重试' : '加载更多' }}</button>
    </template>
    <template v-else>
      <h1>无权访问</h1>
      <p>仅管理员可访问管理后台。</p>
    </template>
    <RouterLink class="accent" to="/account">返回个人中心</RouterLink>
  </main>
</template>
