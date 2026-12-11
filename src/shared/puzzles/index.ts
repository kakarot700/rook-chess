import { MATES_PUZZLES } from './mates'
import { TACTICS_PUZZLES } from './tactics'
import { ENDGAMES_PUZZLES } from './endgames'
import type { Puzzle } from '../puzzles'

export const LIBRARY_PUZZLES: Puzzle[] = [
  ...MATES_PUZZLES,
  ...TACTICS_PUZZLES,
  ...ENDGAMES_PUZZLES,
]
