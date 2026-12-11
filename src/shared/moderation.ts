// Moderation rules shared by the worker and the panel: what an action means,
// when it ends, what the blocked player sees, and when an appeal is allowed.

export type ActionKind = 'warn' | 'mute' | 'restrict' | 'close'
export type ActionStatus = 'active' | 'lifted' | 'expired'

export type ModerationAction = {
  id: string
  targetKey: string
  targetUsername: string
  kind: ActionKind
  reason: string
  hours: number | null
  days: number | null
  createdAt: number
  expiresAt: number | null
  status: ActionStatus
  moderatorUsername: string
  appealId: string | null
}

export type AppealStatus = 'open' | 'accepted' | 'rejected'

export type Appeal = {
  id: string
  actionId: string
  targetKey: string
  username: string
  body: string
  status: AppealStatus
  note: string | null
  createdAt: number
  decidedAt: number | null
  decidedBy: string | null
}

export const MAX_MUTE_HOURS = 168
export const MAX_RESTRICT_DAYS = 30
export const MIN_MUTE_HOURS = 1
export const MIN_RESTRICT_DAYS = 1
export const MAX_REASON = 300
export const MAX_APPEAL = 1000

export const ACTION_LABELS: Record<ActionKind, string> = {
  warn: 'Warning',
  mute: 'Mute',
  restrict: 'Rated play restriction',
  close: 'Closed with no action',
}

export const ACTION_NOTES: Record<ActionKind, string> = {
  warn: 'Recorded on the account. It does not block anything.',
  mute: 'The account cannot post on forums or send messages.',
  restrict: 'The account cannot start a rated game.',
  close: 'The report or case closes with no action on the account.',
}

export type ActionInput =
  | { ok: true; kind: ActionKind; hours: number | null; days: number | null; reason: string }
  | { ok: false; error: string }

/** Validate one moderator action before it is written. */
export function validateAction(body: {
  kind?: unknown
  hours?: unknown
  days?: unknown
  reason?: unknown
}): ActionInput {
  const kind = body.kind
  if (kind !== 'warn' && kind !== 'mute' && kind !== 'restrict' && kind !== 'close')
    return { ok: false, error: 'Choose warn, mute, restrict or close.' }
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (reason.length < 3)
    return { ok: false, error: 'Write a short reason for the action.' }
  if (reason.length > MAX_REASON)
    return { ok: false, error: `Keep the reason under ${MAX_REASON} characters.` }
  if (kind === 'mute') {
    const hours = Math.floor(Number(body.hours))
    if (!Number.isFinite(hours) || hours < MIN_MUTE_HOURS || hours > MAX_MUTE_HOURS)
      return { ok: false, error: `Choose a mute of 1 to ${MAX_MUTE_HOURS} hours.` }
    return { ok: true, kind, hours, days: null, reason }
  }
  if (kind === 'restrict') {
    const days = Math.floor(Number(body.days))
    if (!Number.isFinite(days) || days < MIN_RESTRICT_DAYS || days > MAX_RESTRICT_DAYS)
      return { ok: false, error: `Choose a restriction of 1 to ${MAX_RESTRICT_DAYS} days.` }
    return { ok: true, kind, hours: null, days, reason }
  }
  return { ok: true, kind, hours: null, days: null, reason }
}

/** When an action ends, or null for warn and close. */
export function actionEnd(kind: ActionKind, hours: number | null, days: number | null, now: number) {
  if (kind === 'mute' && hours !== null) return now + hours * 3_600_000
  if (kind === 'restrict' && days !== null) return now + days * 86_400_000
  return null
}

/** An action is live when it is active, has not ended and has no accepted appeal. */
export function isActionLive(action: ModerationAction, now: number) {
  if (action.status !== 'active') return false
  if (action.expiresAt === null) return true
  return action.expiresAt > now
}

export function blocksPosting(action: ModerationAction | null) {
  return action?.kind === 'mute'
}

export function blocksRatedPlay(action: ModerationAction | null) {
  return action?.kind === 'restrict'
}

/** The strictest live action for a player: the one that ends last. */
export function liveAction(
  actions: ModerationAction[],
  now: number,
): ModerationAction | null {
  const live = actions.filter((action) => isActionLive(action, now))
  if (!live.length) return null
  return live.sort(
    (a, b) => (b.expiresAt ?? Number.MAX_SAFE_INTEGER) - (a.expiresAt ?? Number.MAX_SAFE_INTEGER),
  )[0]
}

/** "12 Dec 2026, 18:00 UTC" — short, stable and the same in every locale. */
export function untilText(at: number) {
  const iso = new Date(at).toISOString()
  return `${iso.slice(8, 10)} ${monthName(Number(iso.slice(5, 7)))} ${iso.slice(0, 4)}, ${iso.slice(11, 16)} UTC`
}

function monthName(month: number) {
  return [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ][month - 1]
}

/** What the blocked player reads where the blocked action happens. */
export function blockMessage(action: ModerationAction, now: number) {
  const until = action.expiresAt ? ` until ${untilText(action.expiresAt)}` : ''
  const what =
    action.kind === 'mute'
      ? 'You cannot post or send messages'
      : 'You cannot start a rated game'
  const left = action.expiresAt && action.expiresAt > now ? '' : ' (this action has ended)'
  return `${what}${until}. Reason: ${action.reason}.${left} You can appeal from the banner at the top of the page.`
}

export function actionSummary(action: ModerationAction) {
  if (action.kind === 'mute') return `Muted for ${action.hours} h`
  if (action.kind === 'restrict') return `Rated play blocked for ${action.days} days`
  return ACTION_LABELS[action.kind]
}

/** One appeal per action; a decided appeal cannot be sent again. */
export function appealOpen(action: ModerationAction, existing: Appeal | null) {
  if (action.kind !== 'mute' && action.kind !== 'restrict') return false
  if (action.status === 'lifted') return false
  if (!existing) return true
  return existing.status === 'open'
}

export function appealProblem(body: unknown, action: ModerationAction, existing: Appeal | null) {
  if (existing)
    return existing.status === 'open'
      ? 'You already have an appeal waiting for a moderator.'
      : 'This action already has an appeal decision.'
  if (action.kind !== 'mute' && action.kind !== 'restrict')
    return 'This action cannot be appealed.'
  const text = body && typeof body === 'object' ? (body as { body?: unknown }).body : null
  if (typeof text !== 'string' || text.trim().length < 10)
    return 'Write at least 10 characters so a moderator can read your side.'
  if (text.trim().length > MAX_APPEAL)
    return `Keep the appeal under ${MAX_APPEAL} characters.`
  return null
}

export function appealDecisionProblem(body: { accept?: unknown; note?: unknown }) {
  if (typeof body.accept !== 'boolean') return 'Choose accept or reject.'
  const note = typeof body.note === 'string' ? body.note.trim() : ''
  if (!body.accept && note.length < 3)
    return 'Write why the appeal is rejected.'
  if (note.length > MAX_REASON) return `Keep the note under ${MAX_REASON} characters.`
  return null
}
