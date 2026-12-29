import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api } from '../api/client'
import { readHealth, type Health } from '../api/health'

export const useHealth = defineStore('health', () => {
  const checks = ref<Health>({ api: 'unknown', postgres: 'unknown', redis: 'unknown' })
  const checking = ref(false)
  const checkedAt = ref('')
  const title = computed(() => {
    if (checking.value) return '正在检查服务'
    if (checks.value.api !== 'ok') return '无法连接后端'
    return Object.values(checks.value).every(state => state === 'ok')
      ? '所有服务正常' : '部分服务异常'
  })

  async function refresh() {
    if (checking.value) return
    checking.value = true
    try {
      const response = await api.get<unknown>('/health', {
        validateStatus: status => status === 200 || status === 503,
      })
      checks.value = readHealth(response.status, response.data)
    } catch {
      checks.value = { api: 'error', postgres: 'unknown', redis: 'unknown' }
    } finally {
      checkedAt.value = new Date().toLocaleTimeString('zh-CN', { hour12: false })
      checking.value = false
    }
  }

  return { checks, checking, checkedAt, title, refresh }
})
