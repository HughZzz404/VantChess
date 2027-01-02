import type { Position } from '../replay'

export const sides = { study: '仅供学习', white: '本人执白', black: '本人执黑' }
export type Side = keyof typeof sides
export const results = { '1-0': '白胜', '0-1': '黑胜', '1/2-1/2': '和棋', '*': '结果未知' }

export interface Score {
  event: string
  white: string
  black: string
  result: Position['result']
}

export interface Preview extends Score {
  number: number
  status: 'ready' | 'invalid' | 'duplicate'
  moves: string[]
  duplicate_of: number | null
  game_id: string | null
  error: { line: number, ply: number | null, message: string } | null
}
export interface Batch {
  batch_id: string
  items: Preview[]
}
export interface Receipt {
  items: { number: number, status: 'saved' | 'duplicate' | 'invalid', game_id: string | null }[]
}

export interface Game extends Score {
  id: string
  side: Side
  plies: number
  date: string | null
  time_control: string | null
  imported_at: string
  counts_for_record: boolean
}

export interface Review extends Score {
  termination?: Position['termination']
  positions: Position[]
  id?: string
  side?: Side
  counts_for_record?: boolean
}

export function players(score: Score) {
  const white = score.white && score.white !== '?' ? score.white : '白方'
  const black = score.black && score.black !== '?' ? score.black : '黑方'
  return white + ' vs ' + black
}

export function pgnUrl(id: string) {
  return '/api/v1/games/' + id + '/pgn'
}
