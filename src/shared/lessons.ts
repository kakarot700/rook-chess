// Interactive lessons reuse verified tactics positions from the puzzle bank,
// so every step has a legal, tested line to play through.
export type LessonStep = {
  title: string
  text: string
  puzzleId?: string
}

export type Lesson = {
  id: string
  title: string
  level: 'Beginner' | 'Intermediate' | 'Advanced'
  summary: string
  minutes: number
  steps: LessonStep[]
  chapter?: string
}

export { COURSE_LESSONS, LESSON_CHAPTERS } from './lessons/course'
import { COURSE_LESSONS, LESSON_CHAPTERS } from './lessons/course'

const LEGACY_LESSONS: Lesson[] = [
  {
    id: 'back-rank',
    title: 'The back-rank mate',
    level: 'Beginner',
    summary:
      'A king trapped behind its own pawns is a king in trouble. Learn to spot the open file and finish the game.',
    minutes: 5,
    steps: [
      {
        title: 'Why it works',
        text: 'Pawns in front of a castled king cannot move backwards. If a rook or queen reaches the back rank, the king has no escape square.',
      },
      {
        title: 'Rook to the eighth',
        text: 'White to move. The black king is boxed in by its own pawns. Find the rook check on the back rank.',
        puzzleId: 'rook-back-rank',
      },
      {
        title: 'The queen does it too',
        text: 'A queen on the back rank mates just as well. Only the escape squares matter.',
        puzzleId: 'queen-back-rank',
      },
      {
        title: 'Both colours',
        text: 'Back-rank mates are not a White-only idea. Here Black delivers it first.',
        puzzleId: 'black-rook-back-rank',
      },
      {
        title: 'Remember',
        text: 'Before every move, ask which files and ranks are open near your king. One quiet move that makes luft can save the game.',
      },
    ],
  },
  {
    id: 'forks',
    title: 'Knight forks',
    level: 'Beginner',
    summary:
      'A knight attacks eight squares at once. Put the king and a loose piece on two of them and the fork wins material.',
    minutes: 6,
    steps: [
      {
        title: 'The shape of a fork',
        text: 'A knight fork works because a check must be answered. The second attacked piece can be collected next move.',
      },
      {
        title: 'Fork the queen',
        text: 'White to play. Find the knight jump that checks the king and attacks the queen.',
        puzzleId: 'knight-fork-queen',
      },
      {
        title: 'Look for loose pieces',
        text: 'Before you calculate, scan for undefended pieces. A fork only pays when the second target is worth taking.',
      },
    ],
  },
  {
    id: 'promotion',
    title: 'Pawn promotion',
    level: 'Beginner',
    summary:
      'A pawn one square from glory decides games. Practise queening and recognising when it is safe.',
    minutes: 4,
    steps: [
      {
        title: 'The last rank',
        text: 'A pawn that reaches the far rank becomes a queen, rook, bishop or knight. Almost always choose the queen.',
      },
      {
        title: 'Push it home',
        text: 'White to move. March the pawn to the eighth rank.',
        puzzleId: 'promote-the-pawn-2',
      },
      {
        title: 'From the other side',
        text: 'Black promotes too. Same rule, mirrored board.',
        puzzleId: 'promote-the-pawn',
      },
    ],
  },
  {
    id: 'skewers',
    title: 'Skewers',
    level: 'Intermediate',
    summary:
      'A skewer attacks a valuable piece so it must move, exposing the piece behind it. The mirror image of a pin.',
    minutes: 6,
    steps: [
      {
        title: 'Through the king',
        text: 'When the king is in front, it has to step aside and the piece behind is lost. Look down files and diagonals.',
      },
      {
        title: 'Win the queen',
        text: 'White to move. Check the king so the queen behind it becomes reachable.',
        puzzleId: 'skewer-the-queen-2',
      },
    ],
  },
  {
    id: 'smothered',
    title: 'The smothered mate',
    level: 'Advanced',
    summary:
      'The most beautiful mate in chess: a knight checkmates a king surrounded by its own pieces.',
    minutes: 8,
    steps: [
      {
        title: 'The pattern',
        text: 'A knight on f7 mates a king on h8 when every escape square is blocked by the king’s own army. The trick is getting there.',
      },
      {
        title: 'Sacrifice first',
        text: 'White to move. Give up the queen to force the rook onto g8, then deliver the knight mate.',
        puzzleId: 'smothered-mate',
      },
      {
        title: 'Why it works',
        text: 'The queen sacrifice deflects the only defender. After Rxg8 the king is smothered and Nf7 is checkmate.',
      },
    ],
  },
  {
    id: 'conversion',
    title: 'Converting a won position',
    level: 'Intermediate',
    summary:
      'The simplest way to finish: use the back rank, keep the king safe, and let the pawns do the work.',
    minutes: 5,
    steps: [
      {
        title: 'Technique over tricks',
        text: 'With a big material lead, trade pieces, not pawns. Then use the extra pawns to force a queen.',
      },
      {
        title: 'Finish with mate',
        text: 'A heavy piece on the back rank ends it. Find the mate.',
        puzzleId: 'rook-mate',
      },
      {
        title: 'Queen and king',
        text: 'The queen and king mate is the most common finish in chess. Practise the final blow.',
        puzzleId: 'queen-mate',
      },
    ],
  },
]

const chapterOf = (id: string) =>
  LESSON_CHAPTERS.find((chapter) => chapter.lessonIds.includes(id))?.id

export const LESSONS: Lesson[] = [
  ...LEGACY_LESSONS.filter((lesson) => lesson.id === 'back-rank' || lesson.id === 'promotion').map((lesson) => ({ ...lesson, chapter: chapterOf(lesson.id) })),
  ...COURSE_LESSONS.filter((lesson) => !LEGACY_LESSONS.some((legacy) => legacy.id === lesson.id && lesson.id === 'back-rank')).map((lesson) => ({ ...lesson, chapter: chapterOf(lesson.id) })),
]

export function lessonById(id: string) {
  return LESSONS.find((lesson) => lesson.id === id) ?? null
}
