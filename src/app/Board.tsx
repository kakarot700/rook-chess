import { useEffect, useMemo, useRef, useState } from 'react'
import { Chess, type Color, type Square, type PieceSymbol } from 'chess.js'
import { castlingSide } from 'chessops/chess'
import { parseSan } from 'chessops/san'
import { makeSquare, parseSquare, rookCastlesTo } from 'chessops/util'
import type {
  Color as VariantColor,
  Role,
  Square as VariantSquare,
} from 'chessops/types'
import {
  isRuleVariant,
  legalDropDests,
  pocketCounts,
  positionFromFen,
} from '../shared/variants'
import type { Variant } from '../shared/game'
import type { PieceSetId } from '../shared/settings'
import { Piece } from './Piece'
import { translateKey } from '../shared/i18n'
import { useLang } from './i18n'

const pieceKeys = {
  p: 'piece.pawn',
  n: 'piece.knight',
  b: 'piece.bishop',
  r: 'piece.rook',
  q: 'piece.queen',
  k: 'piece.king',
} as const
const ROLE_SYMBOL: Record<Role, PieceSymbol> = {
  pawn: 'p',
  knight: 'n',
  bishop: 'b',
  rook: 'r',
  queen: 'q',
  king: 'k',
}
type Drag = {
  from: Square
  x: number
  y: number
  moving: boolean
  startX: number
  startY: number
}
type BoardPiece = {
  square: Square
  type: PieceSymbol
  color: Color
  id: string
}
const POCKET_ROLES: Role[] = ['queen', 'rook', 'bishop', 'knight', 'pawn']

/** Replays a variant game, keeping a stable identity for every piece. */
function replayVariant(
  variant: Variant,
  startFen: string,
  moves: string[],
): { pieces: BoardPiece[]; last: { from: Square | null; to: Square } | null } {
  const position = positionFromFen(variant, startFen)
  if (!position) return { pieces: [], last: null }
  const ids = new Map<Square, string>()
  for (const square of position.board.occupied)
    ids.set(makeSquare(square), `s${square}`)
  let last: { from: Square | null; to: Square } | null = null
  for (const [index, san] of moves.entries()) {
    const move = parseSan(position, san)
    if (!move) break
    const from = 'from' in move ? makeSquare(move.from) : null
    const to = makeSquare(move.to) as Square
    const side = 'from' in move ? castlingSide(position, move) : undefined
    const mover: VariantColor = position.turn
    const rook = side ? position.castles.rook[mover][side] : undefined
    const rookId = rook !== undefined ? ids.get(makeSquare(rook) as Square) : undefined
    const id = from ? ids.get(from as Square) : undefined
    const before = new Set(
      Array.from(position.board.occupied, (square) => makeSquare(square) as Square),
    )
    position.play(move)
    const after = new Set(
      Array.from(position.board.occupied, (square) => makeSquare(square) as Square),
    )
    for (const square of before)
      if (square !== from && !after.has(square)) ids.delete(square)
    if (side && rookId)
      ids.set(
        makeSquare(rookCastlesTo(mover, side)) as Square,
        rookId,
      )
    if (id) ids.set(to, id)
    else if (!from) ids.set(to, `drop-${index}`)
    last = { from: from ? (from as Square) : null, to }
  }
  const pieces = Array.from(position.board.occupied, (square) => {
    const piece = position.board.get(square)!
    const name = makeSquare(square) as Square
    return {
      square: name,
      type: ROLE_SYMBOL[piece.role],
      color: (piece.color === 'white' ? 'w' : 'b') as Color,
      id: ids.get(name) ?? name,
    }
  })
  return { pieces, last }
}

export function Board({
  fen,
  pgn,
  moves,
  variant,
  startFen,
  orientation,
  turn,
  enabled,
  onMove,
  pieceSet = 'classic',
  coordinates = true,
}: {
  fen: string
  pgn: string
  moves?: string[]
  variant?: Variant
  startFen?: string
  orientation: Color
  turn: Color
  enabled: boolean
  pieceSet?: PieceSetId
  coordinates?: boolean
  onMove: (
    from: Square,
    to: Square,
    promotion?: string,
    drop?: string,
  ) => void
}) {
  const { t, language } = useLang()
  const tk = (key: string, values?: Record<string, string | number>) =>
    translateKey(language, key, values)
  const [selection, setSelection] = useState<Square | null>(null)
  const [dropping, setDropping] = useState<Role | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [promotion, setPromotion] = useState<{
    from: Square
    to: Square
  } | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const boardRectRef = useRef<DOMRect | null>(null)
  const rule = isRuleVariant(variant)
  const chess = useMemo(() => (rule ? null : new Chess(fen)), [fen, rule])
  const position = useMemo(
    () => (rule && variant ? positionFromFen(variant, fen) : null),
    [rule, variant, fen],
  )
  const replayed = useMemo(
    () =>
      rule && variant
        ? replayVariant(variant, startFen || fen, moves ?? [])
        : null,
    [rule, variant, startFen, fen, moves],
  )
  // Give pieces stable identities across moves, captures, castling and promotion
  // so CSS interpolates positions instead of replacing the board's DOM.
  const pieces = useMemo<BoardPiece[]>(() => {
    if (replayed) return replayed.pieces
    const board = chess!
    const replay = new Chess(startFen),
      ids = new Map<Square, string>()
    replay
      .board()
      .flat()
      .forEach((p) => {
        if (p) ids.set(p.square, p.square)
      })
    if (pgn) {
      const history = new Chess(startFen)
      history.loadPgn(pgn)
      for (const move of history.history({ verbose: true })) {
        const id = ids.get(move.from) ?? move.from
        ids.delete(move.from)
        ids.set(move.to, id)
        if (move.flags.includes('e'))
          ids.delete(`${move.to[0]}${move.from[1]}` as Square)
        if (move.flags.includes('k') || move.flags.includes('q')) {
          const rank = move.from[1],
            from = `${move.flags.includes('k') ? 'h' : 'a'}${rank}` as Square,
            to = `${move.flags.includes('k') ? 'f' : 'd'}${rank}` as Square
          ids.set(to, ids.get(from) ?? from)
          ids.delete(from)
        }
      }
    }
    return board
      .board()
      .flat()
      .filter((p) => p !== null)
      .map((p) => ({ ...p, id: ids.get(p.square) ?? p.square }))
  }, [chess, pgn, replayed])
  const last = useMemo(() => {
    if (replayed) return replayed.last
    const game = new Chess(startFen)
    if (pgn) game.loadPgn(pgn)
    const move = game.history({ verbose: true }).at(-1)
    return move ? { from: move.from as Square | null, to: move.to } : null
  }, [pgn, replayed])
  const squares = Array.from(
    { length: 64 },
    (_, i) =>
      `${'abcdefgh'[orientation === 'w' ? i % 8 : 7 - (i % 8)]}${orientation === 'w' ? 8 - Math.floor(i / 8) : 1 + Math.floor(i / 8)}` as Square,
  )
  const colourAt = (square: Square): Color | null => {
    if (rule) {
      const piece = position?.board.get(parseSquare(square) as VariantSquare)
      return piece ? (piece.color === 'white' ? 'w' : 'b') : null
    }
    return chess!.get(square)?.color ?? null
  }
  const roleAt = (square: Square): PieceSymbol | null => {
    if (rule) {
      const piece = position?.board.get(parseSquare(square) as VariantSquare)
      return piece ? ROLE_SYMBOL[piece.role] : null
    }
    return chess!.get(square)?.type ?? null
  }
  const inCheck = rule ? (position?.isCheck() ?? false) : chess!.inCheck()
  const selected =
    selection && colourAt(selection) === turn && enabled ? selection : null
  const ruleDests = (square: Square) => {
    if (!position) return []
    const from = parseSquare(square)
    return from === undefined
      ? []
      : Array.from(position.dests(from), (to) => makeSquare(to) as Square)
  }
  const legal = selected
    ? rule
      ? ruleDests(selected)
      : chess!.moves({ square: selected, verbose: true }).map((m) => m.to)
    : []
  const dropLegal =
    variant === 'crazyhouse' && dropping && enabled
      ? (legalDropDests(variant, fen, dropping) as Square[])
      : []
  useEffect(() => {
    setDropping(null)
    setSelection(null)
  }, [fen, turn])
  const coordinate = (square: Square) => {
    const file = square.charCodeAt(0) - 97,
      rank = Number(square[1]) - 1
    return {
      x: orientation === 'w' ? file : 7 - file,
      y: orientation === 'w' ? 7 - rank : rank,
    }
  }
  const submit = (from: Square, to: Square) => {
    if (!enabled) return
    if (rule) {
      if (!legal.includes(to)) return
      setSelection(null)
      if (roleAt(from) === 'p' && (to[1] === '8' || to[1] === '1'))
        setPromotion({ from, to })
      else onMove(from, to)
      return
    }
    if (!chess) return
    const moves = chess
      .moves({ square: from, verbose: true })
      .filter((m) => m.to === to)
    if (!moves.length) return
    setSelection(null)
    if (moves.some((m) => m.promotion)) setPromotion({ from, to })
    else onMove(from, to)
  }
  const select = (square: Square) => {
    if (dropping && dropLegal.includes(square)) {
      const role = dropping
      setDropping(null)
      onMove('' as Square, square, undefined, role)
      return
    }
    setDropping(null)
    if (selected && legal.includes(square)) {
      submit(selected, square)
      return
    }
    setSelection(colourAt(square) === turn && enabled ? square : null)
  }
  const atPointer = (x: number, y: number) => {
    const rect = root.current!.getBoundingClientRect()
    const col = Math.floor(((x - rect.left) / rect.width) * 8),
      row = Math.floor(((y - rect.top) / rect.height) * 8)
    return col >= 0 && col < 8 && row >= 0 && row < 8
      ? squares[row * 8 + col]
      : null
  }
  const pocketSide = (color: Color) => {
    if (variant !== 'crazyhouse') return null
    const counts = pocketCounts(fen, color)
    return (
      <div className="pocket-side">
        <span className="pocket-label">{color === 'w' ? t('common.white') : t('common.black')}</span>
        {POCKET_ROLES.map((role) => {
          const count = counts[role]
          const selectedRole = dropping === role
          return (
            <button
              key={role}
              type="button"
              className={`pocket-piece ${selectedRole ? 'selected' : ''}`}
              disabled={!enabled || turn !== color || count === 0}
              aria-label={t('board.drop', {
                color: color === 'w' ? t('common.white') : t('common.black'),
                piece: tk(pieceKeys[ROLE_SYMBOL[role]]),
                count,
              })}
              aria-pressed={selectedRole}
              onClick={() => setDropping(selectedRole ? null : role)}
            >
              <Piece
                type={ROLE_SYMBOL[role]}
                color={color}
                set={pieceSet}
              />
              <span className="pocket-count">{count}</span>
            </button>
          )
        })}
      </div>
    )
  }
  return (
    <div className="board-frame">
      {variant === 'crazyhouse' && (
        <div className="pocket-bar" dir="ltr" aria-label={t('board.pockets')}>
          {pocketSide('b')}
          {pocketSide('w')}
        </div>
      )}
      <div
        ref={root}
        dir="ltr"
        className="chess-board"
        role="group"
        aria-label={t('board.chessboard')}
        aria-disabled={!enabled}
        onPointerMove={(event) => {
          if (!drag) return
          setDrag({
            ...drag,
            x: event.clientX,
            y: event.clientY,
            moving:
              drag.moving ||
              Math.hypot(
                event.clientX - drag.startX,
                event.clientY - drag.startY,
              ) > 6,
          })
        }}
        onPointerUp={(event) => {
          if (!drag) return
          if (drag.moving) {
            const to = atPointer(event.clientX, event.clientY)
            if (to) submit(drag.from, to)
          } else select(drag.from)
          setDrag(null)
        }}
        onPointerCancel={() => setDrag(null)}
      >
        {squares.map((square, i) => {
          const p = colourAt(square),
            type = roleAt(square),
            light = (square.charCodeAt(0) + Number(square[1])) % 2 === 1
          const isLast = last?.from === square || last?.to === square
          return (
            <button
              key={square}
              className={`square ${light ? 'light' : 'dark'} ${isLast ? 'last-move' : ''} ${selected === square ? 'selected' : ''} ${type === 'k' && p === turn && inCheck ? 'in-check' : ''}`}
              aria-label={
                type
                  ? t('board.squarePiece', {
                      square,
                      color: p === 'w' ? t('common.white') : t('common.black'),
                      piece: tk(pieceKeys[type]),
                    })
                  : square
              }
              aria-pressed={selected === square}
              onPointerDown={(event) => {
                if (event.button !== 0 || !enabled || dropping) return
                if (p === turn) {
                  boardRectRef.current = root.current?.getBoundingClientRect() ?? null
                  event.currentTarget.setPointerCapture(event.pointerId)
                  setDrag({
                    from: square,
                    x: event.clientX,
                    y: event.clientY,
                    startX: event.clientX,
                    startY: event.clientY,
                    moving: false,
                  })
                }
              }}
              onClick={(event) => {
                if (event.detail === 0 || p !== turn || dropping) select(square)
              }}
            >
              {coordinates && i % 8 === 0 && (
                <span className="rank">{square[1]}</span>
              )}
              {coordinates && i >= 56 && (
                <span className="file">{square[0]}</span>
              )}
              {(selected ? legal : dropLegal).includes(square) && (
                <span className={p ? 'capture-ring' : 'move-dot'} />
              )}
            </button>
          )
        })}
        <div className="pieces-layer">
          {pieces.map((p) => {
            const pos = coordinate(p.square),
              moving = drag?.from === p.square && drag.moving,
              rect = boardRectRef.current
            return (
              <div
                key={p.id}
                className={`board-piece ${moving ? 'dragging' : ''}`}
                style={{
                  transform:
                    moving && rect
                      ? `translate(${((drag.x - rect.left) / rect.width) * 800 - 50}%, ${((drag.y - rect.top) / rect.height) * 800 - 50}%)`
                      : `translate(${pos.x * 100}%, ${pos.y * 100}%)`,
                }}
              >
                <Piece type={p.type} color={p.color} set={pieceSet} />
              </div>
            )
          })}
        </div>
        {promotion && (
          <div
            className="promotion-backdrop"
            role="dialog"
            aria-label={t('board.promoteShort')}
            aria-modal="true"
          >
            <div className="promotion-choices">
              {(['q', 'r', 'b', 'n'] as PieceSymbol[]).map((type) => (
                <button
                  autoFocus={type === 'q'}
                  key={type}
                  aria-label={t('board.promoteTo', { piece: tk(pieceKeys[type]) })}
                  onClick={() => {
                    onMove(promotion.from, promotion.to, type)
                    setPromotion(null)
                  }}
                >
                  <Piece type={type} color={turn} />
                </button>
              ))}
              <button
                className="promotion-cancel"
                onClick={() => setPromotion(null)}
              >
                {t('common.cancel')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
