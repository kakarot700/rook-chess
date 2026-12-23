import { useEffect, useState } from 'react'
import {
  DEFAULT_APP_THEME,
  iAppTheme,
  normalizeAppTheme,
  type AppThemeId,
} from './theme'
import { BOARD_THEMES, PIECE_SETS, type Preferences } from './settings'

export type Preferences = {
  board: string
  pieces: string
  theme: string
  appTheme: AppThemeId
  defaultTime: number
}
