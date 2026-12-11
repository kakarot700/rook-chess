// The phone tab bar: five surfaces plus a More sheet with every other page.
// Hidden on wide screens by phone.css; the desktop sidebar stays as it is.
import { useEffect, useState } from 'react'
import {
  Bot,
  BookOpen,
  Compass,
  Crown,
  GraduationCap,
  History,
  LayoutGrid,
  MessageCircle,
  MessageSquare,
  Puzzle,
  Settings,
  Shield,
  ShieldAlert,
  Swords,
  Trophy,
  UserPlus,
  Users,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { useLang } from './i18n'
import type { TranslationKey } from '../shared/i18n'

type Panel =
  | 'play'
  | 'history'
  | 'watch'
  | 'bots'
  | 'analysis'
  | 'explorer'
  | 'repertoire'
  | 'puzzles'
  | 'rush'
  | 'lessons'
  | 'tournaments'
  | 'challenges'
  | 'friends'
  | 'messages'
  | 'forums'
  | 'clubs'
  | 'profile'
  | 'settings'
  | 'upgrade'
  | 'moderation'

const TABS: { panel: Panel; key: TranslationKey; icon: LucideIcon }[] = [
  { panel: 'play', key: 'tab.play', icon: Swords },
  { panel: 'puzzles', key: 'tab.puzzles', icon: Puzzle },
  { panel: 'lessons', key: 'tab.learn', icon: GraduationCap },
  { panel: 'forums', key: 'tab.community', icon: MessageSquare },
]

const MORE: { panel: Panel; key: TranslationKey; icon: LucideIcon }[] = [
  { panel: 'history', key: 'nav.games', icon: History },
  { panel: 'watch', key: 'nav.watch', icon: Compass },
  { panel: 'bots', key: 'nav.bots', icon: Bot },
  { panel: 'analysis', key: 'nav.analysis', icon: Crown },
  { panel: 'explorer', key: 'nav.explorer', icon: BookOpen },
  { panel: 'repertoire', key: 'nav.repertoire', icon: GraduationCap },
  { panel: 'rush', key: 'nav.rush', icon: Zap },
  { panel: 'tournaments', key: 'nav.tournaments', icon: Trophy },
  { panel: 'challenges', key: 'nav.challenges', icon: Swords },
  { panel: 'friends', key: 'nav.friends', icon: UserPlus },
  { panel: 'messages', key: 'nav.messages', icon: MessageCircle },
  { panel: 'clubs', key: 'nav.clubs', icon: Shield },
  { panel: 'profile', key: 'nav.profile', icon: Users },
  { panel: 'settings', key: 'nav.settings', icon: Settings },
  { panel: 'upgrade', key: 'nav.upgrade', icon: Crown },
]

export function MobileTabs({
  panel,
  onPanel,
  moderator,
  onLeaderboard,
  onHowToPlay,
}: {
  panel: Panel | string
  onPanel: (panel: Panel) => void
  moderator: boolean
  onLeaderboard: () => void
  onHowToPlay: () => void
}) {
  const { t } = useLang()
  const [open, setOpen] = useState(false)

  // Close the sheet when the page changes, and lock the page behind it.
  useEffect(() => setOpen(false), [panel])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const pick = (next: Panel) => {
    setOpen(false)
    onPanel(next)
  }

  return (
    <>
      <nav className="tab-bar" aria-label={t('nav.menu')}>
        {TABS.map((tab) => {
          const Icon = tab.icon
          return (
            <button
              key={tab.panel}
              className={panel === tab.panel ? 'tab selected' : 'tab'}
              aria-current={panel === tab.panel ? 'page' : undefined}
              onClick={() => onPanel(tab.panel)}
            >
              <Icon size={22} strokeWidth={1.7} />
              <span>{t(tab.key)}</span>
            </button>
          )
        })}
        <button
          className={open ? 'tab selected' : 'tab'}
          aria-expanded={open}
          aria-controls="phone-more"
          onClick={() => setOpen((value) => !value)}
        >
          <LayoutGrid size={22} strokeWidth={1.7} />
          <span>{t('tab.more')}</span>
        </button>
      </nav>

      {open && (
        <div className="tab-sheet-backdrop" onClick={() => setOpen(false)}>
          <div
            className="tab-sheet"
            id="phone-more"
            role="dialog"
            aria-label={t('nav.menu')}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="tab-sheet-head">
              <strong>{t('nav.menu')}</strong>
              <button
                className="icon-button"
                aria-label={t('nav.close')}
                onClick={() => setOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="tab-sheet-grid">
              {MORE.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.panel}
                    className={panel === item.panel ? 'tab-sheet-item selected' : 'tab-sheet-item'}
                    onClick={() => pick(item.panel)}
                  >
                    <Icon size={20} strokeWidth={1.7} />
                    <span>{t(item.key)}</span>
                  </button>
                )
              })}
              {moderator && (
                <button
                  className={panel === 'moderation' ? 'tab-sheet-item selected' : 'tab-sheet-item'}
                  onClick={() => pick('moderation')}
                >
                  <ShieldAlert size={20} strokeWidth={1.7} />
                  <span>{t('nav.moderation')}</span>
                </button>
              )}
              <button
                className="tab-sheet-item"
                onClick={() => {
                  setOpen(false)
                  onLeaderboard()
                }}
              >
                <Trophy size={20} strokeWidth={1.7} />
                <span>{t('nav.leaderboard')}</span>
              </button>
              <button
                className="tab-sheet-item"
                onClick={() => {
                  setOpen(false)
                  onHowToPlay()
                }}
              >
                <BookOpen size={20} strokeWidth={1.7} />
                <span>{t('nav.howToPlay')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
