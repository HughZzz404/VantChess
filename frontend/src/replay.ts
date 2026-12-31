import type { Color, Dests, Key } from '@lichess-org/chessground/types'

export interface Position {
  ply: number
  fen: string
  turn: Color
  check: boolean
  uci: string | null
  san: string | null
  legal_moves: string[]
  result: '*' | '1-0' | '0-1' | '1/2-1/2'
  termination: 'checkmate' | 'stalemate' | 'insufficient_material' | 'threefold' | 'fifty_moves' | null
}

export const examples = [
  {
    name: '王车易位',
    moves: 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 d2d3 g8f6 e1g1',
    hint: '白王从 e1 到 g1，白车同时从 h1 到 f1。',
  },
  {
    name: '吃过路兵',
    moves: 'e2e4 a7a6 e4e5 d7d5 e5d6',
    hint: '黑兵刚走到 d5，白兵仅此一步可走到 d6 吃掉它。',
  },
  {
    name: '兵升变',
    moves: 'a2a4 h7h5 a4a5 h5h4 a5a6 h4h3 a6b7 h3g2 b7a8q',
    hint: '白兵吃掉 a8 的车并升为后。退一步试试升为马。',
  },
]

export function startingPly(nodeCount: number, start?: number) {
  if (start !== undefined && Number.isInteger(start) && start >= 0 && start < nodeCount) return start
  return Math.max(0, nodeCount - 1)
}

export function squares(uci: string): [Key, Key] {
  return [uci.slice(0, 2) as Key, uci.slice(2, 4) as Key]
}

export function destinations(moves: string[]): Dests {
  const dests: Dests = new Map()
  for (const uci of moves) {
    const [from, to] = squares(uci)
    const targets = dests.get(from) ?? []
    if (!targets.includes(to)) targets.push(to)
    dests.set(from, targets)
  }
  return dests
}

interface MoveRow {
  number: number
  white?: Position
  black?: Position
}

export function moveRows(nodes: Position[]): MoveRow[] {
  const rows: MoveRow[] = []
  for (let i = 1; i < nodes.length; i++) {
    const before = nodes[i - 1]
    const number = Number(before.fen.split(' ')[5])
    if (rows.at(-1)?.number !== number) rows.push({ number })
    rows[rows.length - 1][before.turn] = nodes[i]
  }
  return rows
}

export function gameResult(node: Position): string {
  switch (node.termination) {
    case 'checkmate': return node.result === '1-0' ? '将死，白方胜' : '将死，黑方胜'
    case 'stalemate': return '逼和'
    case 'insufficient_material': return '子力不足，和棋'
    case 'threefold': return '三次重复，和棋'
    case 'fifty_moves': return '五十回合，和棋'
    default: return ''
  }
}
