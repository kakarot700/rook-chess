// Puzzle Rush mode metadata. It lives apart from the puzzle bank so a client
// panel can show the modes without bundling any position or solution line.
export const RUSH_MODES = [
  { id: '3', name: '3 minutes', seconds: 180 },
  { id: '5', name: '5 minutes', seconds: 300 },
  { id: 'survival', name: 'Survival', seconds: 0 },
] as const
export type RushMode = (typeof RUSH_MODES)[number]['id']
export function rushMode(id: string) {
  return RUSH_MODES.find((mode) => mode.id === id) ?? null
}
