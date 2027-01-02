import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { api } from './api/client'
import type { Side } from './api/games'
import { soundMove, stopEndSound } from './moveSound'
import { examples, startingPly, type Position } from './replay'
import { errorText, useAccount } from './stores/account'

export function useReplay(record?: Position[], start?: number, side?: Side) {
  const account = useAccount()
  const nodes = shallowRef<Position[]>(record ?? [])
  const ply = ref(startingPly(nodes.value.length, start))
  const last = computed(() => nodes.value.length - 1)
  const atLimit = computed(() => ply.value >= 512)
  const current = computed(() => nodes.value[ply.value])
  const flipped = ref(account.settings?.board_flipped ?? false)
  const input = ref('')
  const busy = ref(false)
  const error = ref('')
  const example = shallowRef<typeof examples[number]>()
  const promotion = ref('')
  const confirmation = shallowRef<{ title: string, message: string, label: string, accept: () => void }>()
  const timer = ref<number>()
  const playing = computed(() => timer.value !== undefined)
  const locked = computed(() => busy.value || !!promotion.value || !!confirmation.value)
  const edited = computed(() => !example.value && last.value > 0)

  function pause() {
    window.clearInterval(timer.value)
    timer.value = undefined
  }

  function select(target: number) {
    if (target === ply.value) return
    ply.value = target
    soundMove(current.value?.san, { opponent: side === current.value.turn })
  }

  function jump(target: number) {
    if (locked.value || !current.value) return
    pause()
    error.value = input.value = ''
    select(Math.min(last.value, Math.max(0, target)))
  }

  function togglePlayback() {
    if (playing.value) return pause()
    if (locked.value || last.value < 1) return
    if (ply.value === last.value) jump(0)
    timer.value = window.setInterval(() => {
      select(ply.value + 1)
      if (ply.value >= last.value) pause()
    }, 1000)
  }

  function keyboard(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.isComposing ||
      locked.value || event.defaultPrevented) return
    if (event.target instanceof HTMLElement &&
      (event.target.isContentEditable || event.target.closest('input, textarea, select, dialog'))) return
    const targets: Record<string, number> = {
      ArrowLeft: ply.value - 1, ArrowRight: ply.value + 1, Home: 0, End: last.value,
    }
    if (Object.hasOwn(targets, event.key)) {
      event.preventDefault()
      jump(targets[event.key])
    }
  }

  async function validate(moves: string[], sample?: typeof examples[number]) {
    pause()
    busy.value = true
    error.value = ''
    try {
      if (account.unavailable) await account.restore()
      const { data } = await api.post<Position[]>('/board/replay', { moves }, {
        headers: account.writeHeaders(),
      })
      nodes.value = data
      example.value = sample
      ply.value = data.length - 1
      if (!sample && moves.length) soundMove(current.value.san, { finished: !!current.value.termination })
      else stopEndSound()
      input.value = ''
    } catch (reason) {
      error.value = errorText(reason)
    } finally {
      busy.value = false
    }
  }

  function load(sample?: typeof examples[number]) {
    if (locked.value) return
    pause()
    const accept = () => void validate(sample?.moves.split(' ') ?? [], sample)
    if (edited.value) {
      confirmation.value = {
        title: sample ? '切换示例？' : '重新开始练习？', label: sample ? '确认切换' : '确认重开',
        message: '当前练习未保存，继续后将清空这盘棋。', accept,
      }
    } else accept()
  }

  function move(value: string) {
    if (record || locked.value || playing.value || atLimit.value || !current.value || current.value.termination) return
    error.value = ''
    const uci = value.trim().toLowerCase()
    if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) {
      error.value = '请按起止格输入，如 e2e4 或 e7e8q'
      return
    }
    if (uci.length === 4 && current.value.legal_moves.some(m => m.length === 5 && m.startsWith(uci))) {
      promotion.value = uci
      return
    }
    if (nodes.value[ply.value + 1]?.uci === uci) return jump(ply.value + 1)
    const moves = nodes.value.slice(1, ply.value + 1).map(node => node.uci!)
    const accept = () => void validate([...moves, uci])
    if (edited.value && ply.value < last.value && current.value.legal_moves.includes(uci)) {
      confirmation.value = {
        title: '替换当前着法？', label: '确认替换',
        message: `从这里改走将替换后续 ${last.value - ply.value} 步。`, accept,
      }
    } else accept()
  }

  onMounted(() => {
    window.addEventListener('keydown', keyboard)
    if (!record) load(examples[0])
  })
  onUnmounted(() => {
    window.removeEventListener('keydown', keyboard)
    pause()
  })

  return {
    nodes, current, ply, last, atLimit, playing, flipped, input, example, locked, busy, error,
    promotion, confirmation, pause, jump, togglePlayback, load, move,
  }
}
