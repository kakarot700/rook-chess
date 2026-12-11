// Server-side bot engine.
//
// Stockfish 19 (lite, single-threaded WASM) runs inside the worker isolate.
// `stockfish-glue.js` and `stockfish-wasm.js` are generated from the npm
// `stockfish` package by `scripts/build-stockfish-glue.mjs`; this module starts
// that build once per isolate, sets `UCI_LimitStrength` and the bot's `UCI_Elo`
// for every move, and asks it for one move inside the bot's budget. A UCI
// binary at `STOCKFISH_PATH` is tried next, and only if neither can start does
// the site engine in `src/shared/engine.ts` answer.
import { Chess } from 'chess.js'
import {
  chooseBotMove,
  openingChoice,
  type Bot,
  type BotMove,
} from '../shared/bot'
import factory from './stockfish-glue.js'
import wasmBase64 from './stockfish-wasm.js'

export type BotSearch = {
  move: BotMove | null
  /** Which engine produced the move: real Stockfish or the site engine. */
  source: 'stockfish' | 'fallback'
  /** How the move was chosen on top of the engine. */
  origin: 'book' | 'engine' | 'mistake'
}

export type LastTurn = {
  bot: string
  uciElo: number
  /** The value actually sent as `UCI_Elo` (Stockfish floors it at 1320). */
  sentElo: number
  skillLevel: number
  depthCap: number | null
  budgetMs: number
  ms: number
  source: 'stockfish' | 'fallback'
  origin: 'book' | 'engine' | 'mistake'
}

export type EngineStatus = {
  source: 'stockfish' | 'fallback'
  /** The engine build that answered, when Stockfish really ran. */
  engine: string | null
  detail: string
  lastTurn: LastTurn | null
}

type Uci = {
  send(command: string): void
  waitFor(pattern: RegExp, timeoutMs: number): Promise<string>
  /** Drop any bestmove left over from an earlier search. */
  clear(): void
  close(): void
}

const STOCKFISH_ELO_FLOOR = 1320
const STOCKFISH_ELO_CEILING = 3190
const ENGINE_NAME = 'Stockfish 19 Lite WASM'

/** The last few engine lines, kept for the status line and for tests. */
const recent: string[] = []
function note(line: string) {
  recent.push(line)
  if (recent.length > 12) recent.shift()
}

let status: EngineStatus = {
  source: 'fallback',
  engine: null,
  detail: 'Stockfish has not been started yet.',
  lastTurn: null,
}

/** Builds the engine. In-process WASM first, then a binary, else nothing. */
class InProcess implements Uci {
  private lines: string[] = []

  constructor(private mod: { ccall: (...args: unknown[]) => unknown; terminate?: () => void }) {}

  private push(line: string) {
    note(line)
    this.lines.push(line)
    if (this.lines.length > 400) this.lines.shift()
  }

  attach() {
    return (line: unknown) => {
      if (typeof line === 'string') this.push(line)
    }
  }

  send(command: string) {
    this.mod.ccall('command', null, ['string'], [command], {
      async: /^go\b/.test(command),
    })
  }

  clear() {
    for (let index = this.lines.length - 1; index >= 0; index--)
      if (/^bestmove\b/.test(this.lines[index])) this.lines.splice(index, 1)
  }

  // The WASM build answers some searches inside the `go` call and others from
  // a timer, so the reliable way to read a line is to poll the buffer and let
  // the event loop turn.
  async waitFor(pattern: RegExp, timeoutMs: number) {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const index = this.lines.findIndex((line) => pattern.test(line))
      if (index >= 0) {
        const line = this.lines[index]
        this.lines.splice(index, 1)
        return line
      }
      if (Date.now() >= deadline) return ''
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
  }

  close() {
    try {
      this.mod.terminate?.()
    } catch {
      /* The module may already be gone. */
    }
  }
}

/**
 * The engine bytecode as a compiled module. Cloudflare Workers only run wasm
 * the bundler compiled ahead of time, so the static import is tried first;
 * Bun and Node hand back a path instead, and the embedded base64 copy is
 * compiled in-process there.
 */
let compiled: WebAssembly.Module | null = null
async function engineModule(): Promise<WebAssembly.Module> {
  if (compiled) return compiled
  try {
    const imported = (await import('./stockfish-lite.wasm')) as {
      default?: unknown
    }
    const candidate = imported?.default ?? imported
    if (candidate instanceof WebAssembly.Module) {
      compiled = candidate
      return candidate
    }
  } catch {
    /* Fall through to the embedded copy. */
  }
  compiled = await WebAssembly.compile(decodeWasm())
  return compiled
}

function decodeWasm(): Uint8Array<ArrayBuffer> {
  const binary = atob(wasmBase64)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let index = 0; index < binary.length; index++)
    bytes[index] = binary.charCodeAt(index)
  return bytes
}

async function startInProcess(): Promise<Uci | null> {
  const started = Date.now()
  try {
    const module = await engineModule()
    let engine: InProcess | null = null
    const mod = (await factory({
      locateFile: (path: string) => path,
      print: (line: string) => engine?.attach()(line),
      printErr: (line: string) => engine?.attach()(line),
      listener: (line: string) => engine?.attach()(line),
      instantiateWasm(
        imports: WebAssembly.Imports,
        done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void,
      ) {
        // The module is already compiled, so this is the one instantiation path
        // that a Worker allows.
        const instance = new WebAssembly.Instance(module, imports)
        done(instance, module)
        return instance.exports
      },
    })) as { ccall?: (...args: unknown[]) => unknown }
    if (!mod?.ccall) throw new Error('the Stockfish module has no command entry point')
    engine = new InProcess(mod as never)
    engine.send('uci')
    const uciok = await engine.waitFor(/^uciok/, 10000)
    if (!uciok) throw new Error('Stockfish did not answer uci')
    engine.send('setoption name Threads value 1')
    engine.send('setoption name Hash value 16')
    engine.send('isready')
    const readyok = await engine.waitFor(/^readyok/, 10000)
    if (!readyok) throw new Error('Stockfish did not answer readyok')
    status = {
      source: 'stockfish',
      engine: ENGINE_NAME,
      detail: `${ENGINE_NAME} runs inside the worker (single-threaded, in-process) and answered in ${Date.now() - started} ms.`,
      lastTurn: status.lastTurn,
    }
    return engine
  } catch (error) {
    status = {
      source: 'fallback',
      engine: null,
      detail: `Stockfish WASM could not start (${describe(error)}), so the site engine played the move.`,
      lastTurn: status.lastTurn,
    }
    return null
  }
}

function describe(error: unknown) {
  if (error instanceof Error)
    return `${error.message} @ ${(error.stack ?? '').split('\n').slice(1, 4).join(' / ')}`.slice(0, 400)
  return String(error).slice(0, 200)
}

type Child = {
  stdin: { write(text: string): void }
  stdout: { on(event: 'data', cb: (chunk: { toString(): string }) => void): void }
  on(event: string, cb: (error: unknown) => void): void
  kill(): void
}

function findBinary(): string | null {
  const g = globalThis as unknown as {
    process?: { env?: Record<string, string | undefined> }
  }
  return g.process?.env?.STOCKFISH_PATH?.trim() || null
}

function spawnUci(path: string): Child | null {
  const g = globalThis as unknown as {
    process?: { getBuiltinModule?: (name: string) => unknown }
  }
  const builtin = g.process?.getBuiltinModule?.('node:child_process') as
    | { spawn?: (command: string, args: string[]) => Child }
    | undefined
  if (!builtin?.spawn) return null
  try {
    return builtin.spawn(path, [])
  } catch {
    return null
  }
}

function makeUci(child: Child): Uci {
  let buffer = ''
  const lines: string[] = []
  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString()
    let index = buffer.indexOf('\n')
    while (index >= 0) {
      const line = buffer.slice(0, index).trim()
      buffer = buffer.slice(index + 1)
      lines.push(line)
      if (lines.length > 400) lines.shift()
      index = buffer.indexOf('\n')
    }
  })
  return {
    send(command) {
      child.stdin.write(`${command}\n`)
    },
    clear() {
      for (let index = lines.length - 1; index >= 0; index--)
        if (/^bestmove\b/.test(lines[index])) lines.splice(index, 1)
    },
    async waitFor(pattern, timeoutMs) {
      const deadline = Date.now() + timeoutMs
      for (;;) {
        const index = lines.findIndex((line) => pattern.test(line))
        if (index >= 0) {
          const line = lines[index]
          lines.splice(index, 1)
          return line
        }
        if (Date.now() >= deadline) return ''
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
    },
    close() {
      try {
        child.kill()
      } catch {
        /* The process may already be gone. */
      }
    },
  }
}

async function startBinary(): Promise<Uci | null> {
  const path = findBinary()
  if (!path) return null
  const child = spawnUci(path)
  if (!child) return null
  const uci = makeUci(child)
  uci.send('uci')
  const ok = await uci.waitFor(/^uciok/, 4000)
  if (!ok) {
    uci.close()
    return null
  }
  uci.send('setoption name Threads value 1')
  uci.send('setoption name Hash value 16')
  uci.send('isready')
  await uci.waitFor(/^readyok/, 4000)
  status = {
    source: 'stockfish',
    engine: `Stockfish at ${path}`,
    detail: `Stockfish runs from ${path} on the server.`,
    lastTurn: status.lastTurn,
  }
  return uci
}

let engine: Uci | null = null
let starting: Promise<Uci | null> | null = null
let dead = false

async function stockfish(): Promise<Uci | null> {
  if (engine) return engine
  if (dead) return null
  if (!starting)
    starting = (async () => {
      const wasm = await startInProcess()
      if (wasm) return wasm
      return startBinary()
    })()
  engine = await starting
  starting = null
  if (!engine) dead = true
  return engine
}

/** What the bot layer is actually using. Reported by the ladder page. */
export async function engineStatus(): Promise<EngineStatus> {
  await stockfish()
  return { ...status }
}

function clamp(value: number, low: number, high: number) {
  return Math.max(low, Math.min(high, Math.round(value)))
}

/** Stockfish's skill scale, used only under its UCI_Elo floor. */
function skillFor(uciElo: number) {
  return clamp((uciElo - 500) / 95, 0, 20)
}

function parseUci(uci: string): BotMove | null {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return null
  return {
    from: uci.slice(0, 2),
    to: uci.slice(2, 4),
    ...(uci[4] ? { promotion: uci[4] } : {}),
  }
}

/** One move from Stockfish at the bot's level, or null if the engine is gone. */
async function stockfishMove(
  fen: string,
  bot: Bot,
  budgetMs: number,
  freshGame: boolean,
): Promise<BotMove | null> {
  const uci = await stockfish()
  if (!uci) return null
  const sentElo = clamp(bot.uciElo, STOCKFISH_ELO_FLOOR, STOCKFISH_ELO_CEILING)
  const skillLevel = skillFor(bot.uciElo)
  // Every level has its own Stockfish depth cap; the top bot has none and runs
  // on its full time budget. Under the 1320 Elo floor the cap and the mistake
  // layer make the difference, above it the engine's own limit adds to it.
  const depthCap = bot.engineDepth && bot.engineDepth > 0 ? bot.engineDepth : null
  if (freshGame) uci.send('ucinewgame')
  uci.send('setoption name UCI_LimitStrength value true')
  uci.send(`setoption name Skill Level value ${skillLevel}`)
  uci.send(`setoption name UCI_Elo value ${sentElo}`)
  // The WASM build can answer inside the `go` call itself, so a bestmove from
  // an older search must be gone before this one starts.
  uci.clear()
  uci.send(`position fen ${fen}`)
  const limit = `${depthCap ? ` depth ${depthCap}` : ''}`
  uci.send(`go movetime ${Math.max(20, Math.min(3000, Math.round(budgetMs)))}${limit}`)
  let line = await uci.waitFor(/^bestmove/, Math.max(2000, budgetMs + 5000))
  if (!line) {
    // A long silence means the search did not finish. Stop it, give the
    // answer a moment, and only then give the engine up for this isolate.
    uci.send('stop')
    line = await uci.waitFor(/^bestmove/, 1500)
  }
  const best = line.split(/\s+/)[1]
  if (!best || best === '(none)') {
    if (!line) {
      engine?.close()
      engine = null
      dead = true
      status = {
        source: 'fallback',
        engine: null,
        detail: `Stockfish stopped answering (last lines: ${recent.slice(-3).join(' | ')}), so the site engine played the move.`,
        lastTurn: status.lastTurn,
      }
    }
    return null
  }
  status.lastTurn = {
    bot: bot.id,
    uciElo: bot.uciElo,
    sentElo,
    skillLevel,
    depthCap,
    budgetMs: Math.round(budgetMs),
    ms: 0,
    source: 'stockfish',
    origin: 'engine',
  }
  return parseUci(best)
}

/** Small deterministic PRNG so the same game and ply pick the same moves. */
function seeded(seed: number) {
  let state = (seed || 1) >>> 0
  return () => {
    state = (state + 0x9e3779b9) >>> 0
    let z = state
    z = Math.imul(z ^ (z >>> 16), 0x21f0aaad)
    z = Math.imul(z ^ (z >>> 15), 0x735a2d97)
    return ((z ^ (z >>> 15)) >>> 0) / 4294967296
  }
}

/** Book move for this bot and position, as a legal move, or null. */
function bookMove(fen: string, bot: Bot, history: string[], seed: number) {
  const random = seeded(seed)
  const san = openingChoice(history, bot, random)
  if (!san) return null
  try {
    const move = new Chess(fen).move(san)
    return move
      ? {
          from: move.from,
          to: move.to,
          ...(move.promotion ? { promotion: move.promotion } : {}),
        }
      : null
  } catch {
    return null
  }
}

let queue: Promise<unknown> = Promise.resolve()

/**
 * One bot move. The opening repertoire comes first, then Stockfish, and below
 * 1400 a seeded chance of a reasonable human slip on top of the engine's move.
 * The seed keeps the choice stable for the same game and ply.
 */
export async function botMove(
  fen: string,
  bot: Bot,
  seed: number,
  history: string[] = [],
  budgetMs = bot.moveTimeMs,
): Promise<BotSearch> {
  // Start the engine first so a book move still reports the engine that would
  // have played, not a stale "fallback" from before the first start.
  const alive = await stockfish()
  const book = bookMove(fen, bot, history, seed)
  if (book)
    return { move: book, source: alive ? 'stockfish' : 'fallback', origin: 'book' }

  const run = queue.then(() =>
    stockfishMove(fen, bot, budgetMs, history.length < 2),
  )
  queue = run.catch(() => null)
  const started = Date.now()
  const move = await run
  const random = seeded(seed ^ 0x5f3759df)
  if (!move) {
    return {
      move: chooseBotMove(fen, bot, seed, history),
      source: 'fallback',
      origin: 'engine',
    }
  }

  const mistake =
    bot.mistakeChance > 0 && random() < bot.mistakeChance
      ? chooseBotMove(fen, bot, seed, history)
      : null
  const chosen = mistake && (mistake.from !== move.from || mistake.to !== move.to) ? mistake : move
  const origin = chosen === move ? 'engine' : 'mistake'
  if (status.lastTurn) {
    status.lastTurn = {
      ...status.lastTurn,
      ms: Date.now() - started,
      origin,
    }
  }
  return { move: chosen, source: 'stockfish', origin }
}

/** Test hook: forget the engine so a new start can be probed. */
export function resetStockfish() {
  engine?.close()
  engine = null
  starting = null
  dead = false
  status = {
    source: 'fallback',
    engine: null,
    detail: 'Stockfish has not been started yet.',
    lastTurn: null,
  }
}
