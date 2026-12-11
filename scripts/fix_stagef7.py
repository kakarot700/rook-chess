import pathlib
p = pathlib.Path('src/app/App.tsx'); s = p.read_text()
old = "import type { LeaderRow } from './LeaderboardPanel'"
assert old in s
s = s.replace(old, old + "\nconst LeaderboardPanel = lazy(() => import('./LeaderboardPanel').then(m => ({ default: m.LeaderboardPanel })))")
p.write_text(s); print('ok')
