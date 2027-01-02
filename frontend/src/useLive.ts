import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { playCue, soundMove } from './moveSound'
import { clockText, messageId, remaining, type Color, type LiveGame, type Rematch } from './play'

const messages: Record<string, string> = {
  STALE_VERSION: '局面已有变化，已重新同步',
  ILLEGAL_MOVE: '该着法不合法，请检查坐标',
  NOT_YOUR_TURN: '请等待对手行棋',
  ID_CONFLICT: '请求编号冲突，请核对最新局面',
  CLAIM_UNAVAILABLE: '暂时无法裁决，请核对对手状态和行棋方',
  ABORT_UNAVAILABLE: '双方已经行棋，不能中止',
  OPENING_INCOMPLETE: '双方各走一步后才能操作',
  TAKEBACK_DISABLED: '双方需要在个人中心允许悔棋',
  TAKEBACK_COOLDOWN: '请等待冷却结束再申请悔棋',
  OFFER_EXPIRED: '该申请已失效',
  OFFER_PENDING: '已有待处理的申请',
  NOT_AUTHORIZED: '无法代对手处理申请',
  GAME_ENDED: '棋局已经结束',
}

export function useLive(id: string) {
  const router = useRouter()
  const game = ref<LiveGame>()
  const rematch = shallowRef<Rematch>({ status: 'idle', revision: 0 })
  const version = ref(-1)
  const connection = ref('正在连接')
  const error = ref('')
  const pending = ref(false)
  const promotion = ref('')
  const input = ref('')
  const elapsed = ref(0)
  const serverMs = ref(0)
  const serverNow = computed(() => serverMs.value + elapsed.value)
  let socket: WebSocket | undefined
  let tick: number
  let retry: number
  let deadline: number
  let confirmBy = 0
  let lastPing = 0
  let anchor = 0
  let attempts = 0
  let stopped = false

  const clock = (side: Color) => clockText(remaining(game.value!, side, elapsed.value))
  const canMove = computed(() => game.value?.status === 'playing' && game.value.turn === game.value.color
    && connection.value === '已连接' && !pending.value && !promotion.value)

  function heartbeat() {
    if (socket?.readyState !== WebSocket.OPEN) return
    lastPing = performance.now()
    socket.send(JSON.stringify({ type: 'ping', data: { client_ms: Math.floor(lastPing) } }))
  }

  function sync() {
    if (socket?.readyState !== WebSocket.OPEN) return
    connection.value = '同步中'
    socket.send(JSON.stringify({ type: 'sync', data: { last_version: version.value } }))
  }

  function send(type: string, data: Record<string, string | number> = {}) {
    if (!game.value || connection.value !== '已连接' || pending.value || socket?.readyState !== WebSocket.OPEN) return
    error.value = ''
    pending.value = true
    confirmBy = performance.now() + 5000
    socket.send(JSON.stringify({ type, id: messageId(), expected_version: version.value, data }))
  }

  function requestRematch(action: 'offer' | 'cancel' | 'accept' | 'decline') {
    if (game.value?.status === 'finished') send('rematch.' + action, { revision: rematch.value.revision })
  }

  onBeforeRouteLeave(() => {
    if (rematch.value.status === 'pending' && rematch.value.offered_by === game.value?.color) {
      requestRematch('cancel')
    }
  })

  function connect() {
    clearTimeout(retry)
    const url = new URL('/ws/v1/games/' + id, location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = new WebSocket(url)
    socket = ws
    deadline = performance.now() + 10000
    ws.onmessage = ({ data }) => {
      if (stopped || ws !== socket) return
      deadline = performance.now() + 10000
      const event = JSON.parse(data)
      const now = performance.now()
      if (event.type === 'leaving') {
        stopped = true
        void router.replace('/play')
        return
      }
      if (event.version < version.value) return
      const offer: Rematch | undefined = event.data.rematch
      if (offer && offer.revision > rematch.value.revision) {
        // A later visit to the old game should still show its result.
        if (offer.next_game_id && game.value) void router.replace('/games/' + offer.next_game_id + '/play')
        rematch.value = offer
      }
      if (event.type === 'error') {
        pending.value = false
        error.value = messages[event.data.code] ?? '请求未被接受，请检查着法'
        if (event.data.sync_required) sync()
        return
      }
      if (event.type === 'rematch.changed') {
        pending.value = false
        if (event.version !== version.value) sync()
        return
      }
      if (event.type === 'presence.changed') {
        if (!game.value || event.version !== version.value) return sync()
        // A tab opening or closing must not interrupt a drag or acknowledge a command.
        game.value.presence = event.data.presence
        game.value.takeback_allowed = event.data.takeback_allowed
        return
      }
      if (event.type === 'pong') {
        if (!game.value || event.version !== version.value) return sync()
        // A pong calibrates just the clocks. Keep board selection and promotion intact.
        anchor = now - Math.min(1000, (now - event.data.client_ms) / 2)
        serverMs.value = event.server_ms
        if ('takeback_allowed' in event.data) game.value.takeback_allowed = event.data.takeback_allowed
        game.value.white_ms = event.data.white_ms
        game.value.black_ms = event.data.black_ms
        elapsed.value = now - anchor
        return
      }
      if (event.type !== 'snapshot' && event.version > version.value + 1) return sync()
      // The terminal move already schedules the bell. A standalone end (e.g.
      // timeout) has no new move, even when the snapshot still has a last SAN.
      if (game.value?.status === 'playing' && event.version > version.value) {
        if (event.type === 'move.accepted' && event.data.ply === game.value.ply + 1) {
          soundMove(event.data.san, {
            opponent: game.value.turn !== game.value.color,
            finished: event.data.status === 'finished',
          })
        } else if (event.type === 'game.ended') playCue('end')
      }
      if (event.version !== version.value) {
        input.value = ''
        error.value = ''
      }
      serverMs.value = event.server_ms
      anchor = now
      elapsed.value = 0
      version.value = event.version
      game.value = event.data
      pending.value = false
      promotion.value = ''
      connection.value = '已连接'
      attempts = 0
      if (event.type === 'snapshot') heartbeat()
    }
    ws.onclose = event => {
      if (stopped || ws !== socket) return
      pending.value = false
      promotion.value = ''
      input.value = ''
      if (event.code === 4401 || event.code === 4403 || (!game.value && attempts >= 3)) {
        connection.value = '连接失败'
        error.value = '请确认登录状态和对局席位，再重新连接'
        return
      }
      connection.value = '正在重连'
      retry = window.setTimeout(connect, Math.min(1500, 400 * 2 ** attempts++))
    }
  }

  function offline() {
    if (stopped) return
    clearTimeout(retry)
    socket?.close()
    socket = undefined
    connection.value = '网络已断开'
    pending.value = false
    promotion.value = ''
    input.value = ''
  }

  function reconnect() {
    if (stopped) return
    offline()
    connection.value = '正在重连'
    error.value = ''
    attempts = 0
    connect()
  }

  function move(raw: string) {
    const node = game.value
    if (!node || !canMove.value || socket?.readyState !== WebSocket.OPEN) return
    const uci = raw.trim().toLowerCase()
    error.value = ''
    if (uci.length === 4 && node.legal_moves.includes(uci + 'q')) {
      promotion.value = uci
      return
    }
    if (!node.legal_moves.includes(uci)) {
      error.value = node.check ? '被将军，必须先解将' : messages.ILLEGAL_MOVE
      return
    }
    send('move', { uci })
  }

  onMounted(() => {
    connect()
    tick = window.setInterval(() => {
      const now = performance.now()
      elapsed.value = now - anchor
      if (socket && socket.readyState < WebSocket.CLOSING) {
        if (now >= deadline) reconnect()
        else if (pending.value && now >= confirmBy) {
          confirmBy = now + 5000
          sync()
        }
        else if (now - lastPing >= 3000) heartbeat()
      }
    }, 100)
    window.addEventListener('offline', offline)
    window.addEventListener('online', reconnect)
  })
  onUnmounted(() => {
    stopped = true
    clearInterval(tick)
    clearTimeout(retry)
    window.removeEventListener('offline', offline)
    window.removeEventListener('online', reconnect)
    socket?.close()
  })
  return { game, clock, canMove, pending, promotion, connection, error, input, reconnect, move,
    rematch, requestRematch, send, serverNow, version }
}
