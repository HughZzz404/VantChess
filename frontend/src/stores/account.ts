import { isAxiosError } from 'axios'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { api } from '../api/client'

export interface Profile {
  id: string
  username: string
  display_name: string
  role: 'user' | 'admin'
}

interface SessionInfo {
  user: Profile | null
  csrf_token: string
}

export interface Preferences {
  theme: 'light' | 'dark'
  allow_takeback: boolean
  board_flipped: boolean
}

export function errorText(error: unknown): string {
  if (isAxiosError(error)) {
    const message = error.response?.data?.message
    if (typeof message === 'string') return message
  }
  return '暂时无法连接服务，请稍后重试'
}

export const useAccount = defineStore('account', () => {
  const user = ref<Profile | null>(null)
  const settings = ref<Preferences | null>(null)
  const guestTheme = ref<Preferences['theme']>(localStorage.getItem('guest-theme') === 'light' ? 'light' : 'dark')
  const theme = computed(() => settings.value?.theme ?? guestTheme.value)
  const notice = ref('')
  const saving = ref(false)
  const unavailable = ref(false)
  let token = ''
  const headers = () => ({ 'X-CSRF-Token': token })

  function clear(message: string) {
    user.value = null
    settings.value = null
    token = ''
    notice.value = message
  }

  async function accept(info: SessionInfo) {
    const preferences = info.user ? (await api.get<Preferences>('/me/preferences')).data : null
    user.value = info.user
    settings.value = preferences
    token = info.csrf_token
    unavailable.value = false
  }

  async function restore() {
    try {
      await accept((await api.get<SessionInfo>('/session')).data)
    } catch {
      unavailable.value = true
    }
  }

  async function signIn(username: string, password: string, registrationKey?: string) {
    if (!token) await restore()
    if (unavailable.value) throw new Error()
    const body = { username, password }
    if (registrationKey) {
      await api.post('/users', body, {
        headers: { ...headers(), 'Idempotency-Key': registrationKey },
      })
    }
    const { data } = await api.post<SessionInfo>('/session', body, { headers: headers() })
    await accept(data)
    notice.value = ''
  }

  async function signOut() {
    await api.delete('/session', { headers: headers() })
    clear('已退出登录')
  }

  async function rename(display_name: string) {
    user.value = (await api.patch<Profile>('/me', { display_name }, { headers: headers() })).data
  }

  async function updatePassword(old_password: string, new_password: string) {
    await api.put('/me/password', { old_password, new_password }, { headers: headers() })
    clear('密码已更新，请重新登录')
  }

  async function savePreferences(update: Partial<Preferences>) {
    saving.value = true
    try {
      const { data } = await api.patch<Preferences>('/me/preferences', update, { headers: headers() })
      settings.value = data
    } finally {
      saving.value = false
    }
  }

  async function toggleTheme() {
    const next = theme.value === 'dark' ? 'light' : 'dark'
    if (user.value) return savePreferences({ theme: next })
    guestTheme.value = next
    localStorage.setItem('guest-theme', next)
  }

  return {
    user, settings, theme, notice, unavailable, saving, restore, signIn, signOut, clear,
    rename, updatePassword, toggleTheme, savePreferences, writeHeaders: headers,
  }
})
