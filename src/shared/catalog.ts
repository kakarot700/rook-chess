// English source text for the fixed catalogs (bots, lessons, puzzles, plans,
// variants, openings). src/shared/i18n.ts holds the translations for these
// ids. The worker and the tests keep reading the English fields here; the
// panels show the translated form for the same id.
import { BOTS, BOT_TIERS, type BotTier } from './bot'
import { LESSONS } from './lessons'
import { PUZZLES, PUZZLE_DIFFICULTIES, type Puzzle } from './puzzles'
import { OPENINGS, type OpeningLine } from './openings'
import { PLANS, type PlanId } from './plans'
import { VARIANTS } from './game'
import { BOARD_THEMES, PIECE_SETS, type ThemeId, type PieceSetId } from './settings'

export type Localized = {
  id: string
  nameKey: string
  blurbKey: string
  titleKey?: string
  textKey?: string
  summaryKey?: string
  levelKey?: string
  labelKey: string
  noteKey?: string
  /** index -> translation key for the ordered gives list (plans) */
  giveKeys?: string[]
  /** index -> translation key for lesson steps */
  stepKeys?: { title: string; text: string }[]
}

export type Catalog = {
  bot: (id: string) => Localized | null
  tier: (id: BotTier | string) => Localized | null
  lesson: (id: string) => Localized | null
  level: (level: string) => string
  piano: (puzzle: Puzzle) => Localized
  puzzleTitle: (id: string) => string
  difficulty: (id: string) => Localized | null
  theme: (theme: string) => string
  opening: (moves: readonly string[]) => Localized | null
  openingByMoves: (moves: readonly string[]) => OpeningLine | null
  plan: (id: PlanId | string) => Localized | null
  variant: (id: string) => Localized | null
  theme2: (id: ThemeId | string) => Localized | null
  piece: (id: PieceSetId | string) => Localized | null
}

function key(prefix: string, suffix: string | number) {
  return `${prefix}.${suffix}`
}

const botById = new Map<string, Localized>()
BOTS.forEach((bot) => {
  botById.set(bot.id, {
    id: bot.id,
    nameKey: `bot.${bot.id}.name`,
    blurbKey: `bot.${bot.id}.blurb`,
    labelKey: `bot.${bot.id}.style`,
  })
})
const tierById = new Map<string, Localized>()
BOT_TIERS.forEach((tier) => {
  tierById.set(tier.id, {
    id: tier.id,
    nameKey: `botTier.${tier.id}.label`,
    blurbKey: `botTier.${tier.id}.note`,
    labelKey: `botTier.${tier.id}.label`,
    noteKey: `botTier.${tier.id}.note`,
  })
})
const lessonById = new Map<string, Localized>()
LESSONS.forEach((lesson) => {
  lessonById.set(lesson.id, {
    id: lesson.id,
    nameKey: `lesson.${lesson.id}.title`,
    blurbKey: `lesson.${lesson.id}.summary`,
    titleKey: `lesson.${lesson.id}.title`,
    summaryKey: `lesson.${lesson.id}.summary`,
    levelKey: `lesson.level.${String(lesson.level).toLowerCase()}`,
    labelKey: `lesson.${lesson.id}.title`,
    stepKeys: lesson.steps.map((_s, index) => ({
      title: `lesson.${lesson.id}.step.${index}.title`,
      text: `lesson.${lesson.id}.step.${index}.text`,
    })),
  })
})
const puzzleById = new Map<string, Localized>()
PUZZLES.forEach((puzzle) => {
  puzzleById.set(puzzle.id, {
    id: puzzle.id,
    nameKey: `puzzle.${puzzle.id}.title`,
    blurbKey: `puzzle.${puzzle.id}.title`,
    titleKey: `puzzle.${puzzle.id}.title`,
    labelKey: `puzzle.${puzzle.id}.title`,
  })
})
const difficultyById = new Map<string, Localized>()
PUZZLE_DIFFICULTIES.forEach((entry) => {
  difficultyById.set(entry.id, {
    id: entry.id,
    nameKey: `puzzle.difficulty.${entry.id}`,
    blurbKey: `puzzle.difficulty.${entry.id}`,
    labelKey: `puzzle.difficulty.${entry.id}`,
  })
})
const THEME_KEYS: Record<string, string> = {
  'back rank': 'puzzle.theme.backRank',
  'discovered attack': 'puzzle.theme.discoveredAttack',
  fork: 'puzzle.theme.fork',
  'king and queen': 'puzzle.theme.kingQueen',
  'king and rook': 'puzzle.theme.kingRook',
  'ladder mate': 'puzzle.theme.ladderMate',
  'mate in 1': 'puzzle.theme.mate1',
  'mate in 2': 'puzzle.theme.mate2',
  'pawn fork': 'puzzle.theme.pawnFork',
  pin: 'puzzle.theme.pin',
  promotion: 'puzzle.theme.promotion',
  queening: 'puzzle.theme.queening',
  'queen sacrifice': 'puzzle.theme.queenSacrifice',
  'smothered mate': 'puzzle.theme.smotheredMate',
  skewer: 'puzzle.theme.skewer',
  'win a knight': 'puzzle.theme.winKnight',
  'win a queen': 'puzzle.theme.winQueen',
  'win a rook': 'puzzle.theme.winRook',
  'win the queen': 'puzzle.theme.winQueenThe',
  'double check': 'puzzle.theme.doubleCheck',
  deflection: 'puzzle.theme.deflection',
  'removing the defender': 'puzzle.theme.removingDefender',
  'king and pawn': 'puzzle.theme.kingPawn',
  'rook endings': 'puzzle.theme.rookEndings',
  'stalemate trick': 'puzzle.theme.stalemateTrick',
}
const planByIdMap = new Map<string, Localized>()
PLANS.forEach((plan) => {
  planByIdMap.set(plan.id, {
    id: plan.id,
    nameKey: `plan.${plan.id}.name`,
    blurbKey: `plan.${plan.id}.tagline`,
    labelKey: `plan.${plan.id}.name`,
    noteKey: `plan.${plan.id}.tagline`,
    giveKeys: plan.gives.map((_g, index) => `plan.${plan.id}.give.${index}`),
  })
})
const variantById = new Map<string, Localized>()
VARIANTS.forEach((variant) => {
  variantById.set(variant.id, {
    id: variant.id,
    nameKey: `variant.${variant.id}.name`,
    blurbKey: `variant.${variant.id}.note`,
    labelKey: `variant.${variant.id}.name`,
    noteKey: `variant.${variant.id}.note`,
  })
})
const themeByIdMap = new Map<string, Localized>()
BOARD_THEMES.forEach((entry) => {
  themeByIdMap.set(entry.id, {
    id: entry.id,
    nameKey: `boardTheme.${entry.id}.name`,
    blurbKey: `boardTheme.${entry.id}.name`,
    labelKey: `boardTheme.${entry.id}.name`,
  })
})
const pieceByIdMap = new Map<string, Localized>()
PIECE_SETS.forEach((entry) => {
  pieceByIdMap.set(entry.id, {
    id: entry.id,
    nameKey: `pieceSet.${entry.id}.name`,
    blurbKey: `pieceSet.${entry.id}.note`,
    labelKey: `pieceSet.${entry.id}.name`,
    noteKey: `pieceSet.${entry.id}.note`,
  })
})

/** Opening lookup by move list, for the analysis board name and idea. */
function openingForMoves(moves: readonly string[]): OpeningLine | null {
  let best: OpeningLine | null = null
  for (const line of OPENINGS) {
    if (moves.length < line.moves.length) continue
    let prefix = true
    for (let i = 0; i < line.moves.length; i++) {
      if (moves[i] !== line.moves[i]) { prefix = false; break }
    }
    if (prefix && (!best || line.moves.length > best.moves.length)) best = line
  }
  return best
}
const openingIndex = new Map<string, number>()
OPENINGS.forEach((line, index) => openingIndex.set(line.moves.join(' '), index))

export const CATALOG: Catalog = {
  bot: (id) => botById.get(id) ?? null,
  tier: (id) => tierById.get(String(id)) ?? null,
  lesson: (id) => lessonById.get(id) ?? null,
  level: (level) => `lesson.level.${String(level).toLowerCase()}`,
  piano: (puzzle) => puzzleById.get(puzzle.id) ?? { id: puzzle.id, nameKey: `puzzle.${puzzle.id}.title`, blurbKey: '', labelKey: `puzzle.${puzzle.id}.title` },
  puzzleTitle: (id) => `puzzle.${id}.title`,
  difficulty: (id) => difficultyById.get(String(id)) ?? null,
  theme: (theme) => THEME_KEYS[theme] ?? theme,
  opening: (moves) => {
    const line = openingForMoves(moves)
    if (!line) return null
    const index = openingIndex.get(line.moves.join(' ')) ?? -1
    if (index < 0) return null
    return {
      id: `opening.${index}`,
      nameKey: `opening.${index}.name`,
      blurbKey: `opening.${index}.idea`,
      labelKey: `opening.${index}.name`,
    }
  },
  openingByMoves: (moves) => openingForMoves(moves),
  plan: (id) => planByIdMap.get(String(id)) ?? null,
  variant: (id) => variantById.get(String(id)) ?? null,
  theme2: (id) => themeByIdMap.get(String(id)) ?? null,
  piece: (id) => pieceByIdMap.get(String(id)) ?? null,
}

export function botStyleKey(id: string) { return `bot.${id}.style` }
export function botNameKey(id: string) { return `bot.${id}.name` }
export function botBlurbKey(id: string) { return `bot.${id}.blurb` }
export function puzzleTitleKey(id: string) { return `puzzle.${id}.title` }
export function themeKey(theme: string) { return THEME_KEYS[theme] ?? theme }
export function openingKey(index: number, field: 'name' | 'idea') { return `opening.${index}.${field}` }
export { key as catalogKey }
