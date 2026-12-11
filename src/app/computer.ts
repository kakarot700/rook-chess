// Stockfish 19 (lite, single-threaded WASM) as the practice opponent.
// scripts/copy-engine.mjs copies the engine and its .wasm next to each other
// into public/engine before dev and build, so the worker can be loaded from a
// stable path without cross-origin isolation.
//
// Stage F: one warm worker is kept alive and reused. The .js/.wasm files are
// NOT in the service-worker precache (first screen must not pay 1.87 MB);
// the service worker's cache-first fetch stores them after the first game.
import { COMPUTER_ELO_MAX, COMPUTER_ELO_MIN } from '../shared/engine-constants'
export { COMPUTER_ELO_DEFAULT, COMPUTER_ELO_MAX, COMPUTER_ELO_MIN } from '../shared/engine-constants'

export type ComputerTurn = {
  result: Promise<string | null>
  cancel: () => void
}

function lineOf(event: MessageEvent<unknown>): string {
  return typeof event.data === 'string'
    ? event.data.trim()
    : typeof (event.data as { data?: unknown })?.data === 'string'
      ? (event.data as { data: string }).data.trim()
      : ''
}

// One shared worker, created at first use. Each search installs its own
// message handler; finish() restores a quiet handler that only tracks
// readiness, so the next search reuses the loaded engine.
let sharedWorker: Worker | null = null
let sharedReady: Promise<void> | null = null

function engineWorker(): { worker: Worker; ready: Promise<void> } {
  if (sharedWorker && sharedReady) return { worker: sharedWorker, ready: sharedReady }
  const worker = new Worker(
    `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`,
  )
  let resolveReady: () => void = () => {}
  const ready = new Promise<void>((resolve) => { resolveReady = resolve })
  worker.onmessage = (event: MessageEvent<unknown>) => {
    const line = lineOf(event)
    if (line === 'uciok' || line === 'readyok') resolveReady()
  }
  worker.onerror = () => resolveReady()
  worker.postMessage('uci')
  sharedWorker = worker
  sharedReady = ready
  return { worker, ready }
}

/** Starts one engine search for the side to move and resolves its UCI move.
 *  The worker stays warm for the next move; cancel stops only the search. */
export function computerTurn({
  fen,
  elo,
  movetime = 600,
}: {
  fen: string
  elo: number
  movetime?: number
}): ComputerTurn {
  const { worker, ready } = engineWorker()
  const strength = Math.min(
    COMPUTER_ELO_MAX,
    Math.max(COMPUTER_ELO_MIN, Math.round(elo)),
  )
  let settle: (move: string | null) => void = () => {}
  const result = new Promise<string | null>((resolve) => { settle = resolve })
  let finished = false
  const quietHandler = (event: MessageEvent<unknown>) => {
    const line = lineOf(event)
    if (line === 'uciok' || line === 'readyok') { /* stays warm */ }
  }
  const finish = (move: string | null) => {
    if (finished) return
    finished = true
    clearTimeout(timer)
    worker.onmessage = quietHandler
    settle(move)
  }
  const timer = setTimeout(() => finish(null), 20000)
  worker.onmessage = (event: MessageEvent<unknown>) => {
    const line = lineOf(event)
    if (line === 'uciok') {
      const limited = strength < COMPUTER_ELO_MAX
      worker.postMessage(`setoption name UCI_LimitStrength value ${limited}`)
      if (limited) worker.postMessage(`setoption name UCI_Elo value ${strength}`)
      worker.postMessage('isready')
    } else if (line === 'readyok') {
      worker.postMessage(`position fen ${fen}`)
      worker.postMessage(`go movetime ${movetime}`)
    } else if (line.startsWith('bestmove')) {
      const move = line.split(/\s+/)[1]
      finish(move && move !== '(none)' ? move : null)
    }
  }
  void ready.then(() => {
    if (!finished) worker.postMessage('uci')
  })
  return {
    result,
    cancel: () => {
      if (!finished) {
        worker.postMessage('stop')
        finish(null)
      }
    },
  }
}
