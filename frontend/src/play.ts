import type { Position } from './replay'

export const colors = { white: '白方', black: '黑方' }
export type Color = keyof typeof colors
export const controls = ['3+0', '5+0', '10+0', '10+5', '15+10']

export interface ActiveRoom {
  id: string
  code: string
  game_id: string | null
  time_control: string
}
interface Seat { name: string, ready: boolean }
export interface Room extends ActiveRoom {
  color: Color
  invite_url: string
  white: Seat | null
  black: Seat | null
}
interface Clocks {
  turn: Color
  status: 'playing' | 'finished' | 'aborted'
  white_ms: number
  black_ms: number
}
interface Offer {
  offer_id: string
  offered_by: Color
}
interface Presence {
  online: boolean
  offline_since_ms: number | null
  claim_at_ms: number | null
  retry_at_ms: number | null
}
export interface LiveGame extends Position, Clocks {
  color: Color
  players: Record<Color, string>
  moves: { uci: string, san: string }[]
  time_control: string
  takeback: (Offer & { target_ply: number, withdraw: { san: string }[] }) | null
  draw: Offer | null
  presence?: Record<Color, Presence>
  takeback_allowed?: boolean
}

export function secondsLeft(deadline: number | null | undefined, now: number) {
  return deadline == null ? 0 : Math.max(0, Math.ceil((deadline - now) / 1000))
}

export function withdrawnLine(offer: NonNullable<LiveGame['takeback']>) {
  return offer.withdraw.map(({ san }, index) => {
    const ply = offer.target_ply + index
    const number = Math.floor(ply / 2) + 1
    return (ply % 2 === 0 ? number + '. ' : index === 0 ? number + '… ' : '') + san
  }).join(' ')
}

export interface Rematch {
  status: 'idle' | 'pending' | 'accepted' | 'cancelled' | 'declined' | 'expired'
  revision: number
  offered_by?: Color
  next_game_id?: string | null
}

export function remaining(game: Clocks, side: Color, elapsed: number) {
  const running = game.status === 'playing' && game.turn === side
  return Math.max(0, game[side === 'white' ? 'white_ms' : 'black_ms'] - (running ? Math.max(0, elapsed) : 0))
}

export function clockText(ms: number) {
  if (ms < 10000) return '0:' + (Math.ceil(ms / 100) / 10).toFixed(1).padStart(4, '0')
  const seconds = Math.ceil(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

export function controlLabel(value: string) {
  const [minutes, seconds] = value.split('+')
  return '每方 ' + minutes + ' 分钟，' + (seconds === '0' ? '不加秒' : '每步加 ' + seconds + ' 秒')
}

export function invitation(hash: string) {
  return /^#invite=([a-f0-9]{64})$/.exec(hash)?.[1] ?? ''
}

// Works on a LAN origin without crypto.randomUUID.
export function messageId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}
