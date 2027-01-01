<script setup lang="ts">
import { ref, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAccount, errorText } from './stores/account'

const account = useAccount()
const route = useRoute()
const router = useRouter()
const error = ref('')
const busy = ref(false)

watchEffect(() => {
  document.documentElement.dataset.theme = account.theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    'content', account.theme === 'dark' ? '#11100e' : '#f5f3ee',
  )
})

watch(() => account.user?.id, (id, _, onCleanup) => {
  if (!id) return
  const url = new URL('/ws/v1/session', location.href)
  url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const socket = new WebSocket(url)
  socket.onclose = async event => {
    if (event.code !== 4401) return
    account.clear('登录已失效，请重新登录')
    if (route.meta.private) await router.replace('/login')
  }
  onCleanup(() => {
    socket.onclose = null
    socket.close()
  })
}, { immediate: true })

async function run(action: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try {
    await action()
  } catch (reason) {
    error.value = errorText(reason)
  } finally {
    busy.value = false
  }
}

async function logout() {
  await account.signOut()
  await router.replace('/login')
}
</script>

<template>
  <header class="site-header">
    <nav class="top" aria-label="主导航">
      <RouterLink class="brand" to="/">
        <img src="/knight.svg" alt="" width="36" height="36" />VantChess
      </RouterLink>
      <div class="actions">
        <RouterLink to="/play" class="play-link" aria-label="在线对弈"><span>在线</span>对弈</RouterLink>
        <RouterLink v-if="account.user" to="/games" class="games-link" aria-label="我的棋局"><span>我的</span>棋局</RouterLink>
        <RouterLink v-else-if="route.path !== '/import'" to="/import" class="games-link">导入棋谱</RouterLink>
        <RouterLink v-if="route.path !== '/board'" to="/board" class="board-link">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="3" y="3" width="18" height="18" rx="2" />
            <path fill="currentColor" stroke="none" d="M3 3h6v6H3zm12 0h6v6h-6zM9 9h6v6H9zM3 15h6v6H3zm12 0h6v6h-6z" />
          </svg>
          棋盘
        </RouterLink>
        <RouterLink v-if="!['/account','/login','/register'].includes(route.path)" :to="account.user ? '/account' : '/login'">
          {{ account.user ? '个人中心' : '登录' }}
        </RouterLink>
        <RouterLink v-else to="/status" aria-label="服务状态" class="status-link">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h5l3-8 4 16 3-8h5" /></svg>
          <span>服务状态</span>
        </RouterLink>
        <button class="icon" :disabled="busy || account.saving" :aria-label="account.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'" @click="run(account.toggleTheme)">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <g v-if="account.theme === 'dark'">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
            </g>
            <path v-else d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z" />
          </svg>
        </button>
        <button v-if="account.user" class="link-button" :disabled="busy" @click="run(logout)">退出登录</button>
      </div>
    </nav>
  </header>
  <p v-if="error" role="alert" class="error center">{{ error }}</p>
  <RouterView :key="route.path" />
</template>
