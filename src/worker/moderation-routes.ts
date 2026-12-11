// Moderation: roles, actions (warn, mute, restrict, close), appeals and the
// audit trail. Every rule lives in ../shared/moderation.ts; this file reads
// and writes the rows and answers the panel.
import type { Hono } from 'hono'
import type { Player } from '../shared/game'
import {
  MAX_REASON,
  ACTION_LABELS,
  actionEnd,
  actionSummary,
  appealDecisionProblem,
  appealProblem,
  blockMessage,
  isActionLive,
  liveAction,
  untilText,
  validateAction,
  type ActionKind,
  type ActionStatus,
  type Appeal,
  type ModerationAction,
} from '../shared/moderation'

export const MODERATION_SCHEMA = [
  'CREATE TABLE IF NOT EXISTS moderation_actions (id TEXT PRIMARY KEY, target_key TEXT NOT NULL, target_username TEXT NOT NULL, kind TEXT NOT NULL, reason TEXT NOT NULL, hours INTEGER, days INTEGER, created_at INTEGER NOT NULL, expires_at INTEGER, status TEXT NOT NULL, moderator_key TEXT NOT NULL, moderator_username TEXT NOT NULL, appeal_id TEXT)',
  'CREATE INDEX IF NOT EXISTS moderation_actions_target ON moderation_actions(target_key, created_at)',
  'CREATE TABLE IF NOT EXISTS moderation_appeals (id TEXT PRIMARY KEY, action_id TEXT UNIQUE NOT NULL, target_key TEXT NOT NULL, username TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL, note TEXT, created_at INTEGER NOT NULL, decided_at INTEGER, decided_by TEXT)',
  'CREATE INDEX IF NOT EXISTS moderation_appeals_status ON moderation_appeals(status, created_at)',
  'CREATE TABLE IF NOT EXISTS moderation_audit (id TEXT PRIMARY KEY, actor_key TEXT NOT NULL, actor_username TEXT NOT NULL, action TEXT NOT NULL, target_username TEXT NOT NULL, detail TEXT NOT NULL, created_at INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS moderation_audit_time ON moderation_audit(created_at)',
  'CREATE TABLE IF NOT EXISTS moderation_cases (id TEXT PRIMARY KEY, flag_id TEXT, target_key TEXT NOT NULL, target_username TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL, created_at INTEGER NOT NULL, created_by TEXT NOT NULL)',
]

type ActionRow = {
  id: string
  target_key: string
  target_username: string
  kind: string
  reason: string
  hours: number | null
  days: number | null
  created_at: number
  expires_at: number | null
  status: string
  moderator_key: string
  moderator_username: string
  appeal_id: string | null
}
type AppealRow = {
  id: string
  action_id: string
  target_key: string
  username: string
  body: string
  status: string
  note: string | null
  created_at: number
  decided_at: number | null
  decided_by: string | null
}

export function keyOf(player: Player) {
  return player.sub ? `u:${player.sub}` : `g:${player.id}`
}

export function actionView(row: ActionRow, now: number) {
  return {
    id: row.id,
    targetUsername: row.target_username,
    kind: row.kind,
    reason: row.reason,
    hours: row.hours,
    days: row.days,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    status: statusOf(row, now),
    moderator: row.moderator_username,
    summary: actionSummary(actionFromRow(row)),
    until: row.expires_at ? untilText(row.expires_at) : null,
    label: ACTION_LABELS[row.kind as ActionKind] ?? row.kind,
    appealId: row.appeal_id,
  }
}

function statusOf(row: ActionRow, now: number): ActionStatus {
  if (row.status === 'lifted') return 'lifted'
  if (row.expires_at !== null && row.expires_at <= now) return 'expired'
  return 'active'
}

export function actionFromRow(row: ActionRow): ModerationAction {
  return {
    id: row.id,
    targetKey: row.target_key,
    targetUsername: row.target_username,
    kind: row.kind as ActionKind,
    reason: row.reason,
    hours: row.hours,
    days: row.days,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    status: row.status as ActionStatus,
    moderatorUsername: row.moderator_username,
    appealId: row.appeal_id,
  }
}

export function appealView(row: AppealRow) {
  return {
    id: row.id,
    actionId: row.action_id,
    username: row.username,
    body: row.body,
    status: row.status,
    note: row.note,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by,
  }
}

/** All actions for one account, newest first. */
export async function actionsFor(db: D1Database, key: string) {
  const rows = await db
    .prepare('SELECT * FROM moderation_actions WHERE target_key = ? ORDER BY created_at DESC LIMIT 50')
    .bind(key)
    .all<ActionRow>()
  return rows.results
}

/** The live mute or rated-play restriction for an account, or null. */
export async function liveRestriction(db: D1Database, key: string, now = Date.now()) {
  const rows = (await actionsFor(db, key)).filter(
    (row) => row.kind === 'mute' || row.kind === 'restrict',
  )
  return liveAction(rows.map(actionFromRow), now)
}

/** The text a blocked account sees where the blocked action happens. */
export function restrictionText(action: ModerationAction, now = Date.now()) {
  return blockMessage(action, now)
}

export async function isModerator(
  db: D1Database,
  key: string,
  username: string | null,
  allowlist: string | undefined,
) {
  if (username) {
    const names = (allowlist ?? '')
      .split(',')
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean)
    if (names.includes(username.toLowerCase())) return true
  }
  const row = await db
    .prepare('SELECT role FROM player_profiles WHERE player_key = ?')
    .bind(key)
    .first<{ role: string | null }>()
  return row?.role === 'moderator'
}

/**
 * The first claimed account to open moderation becomes moderator when no role
 * exists yet and no allowlist is set. Every later grant must come from a
 * moderator, so there is exactly one way in.
 */
/** True when no moderator exists yet and no allowlist decides who gets it. */
export async function bootstrapOpen(db: D1Database, allowlist: string | undefined) {
  if ((allowlist ?? '').trim()) return false
  const any = await db
    .prepare("SELECT player_key FROM player_profiles WHERE role = 'moderator' LIMIT 1")
    .first<{ player_key: string }>()
  return !any
}

export async function bootstrapModerator(
  db: D1Database,
  key: string,
  username: string,
  allowlist: string | undefined,
) {
  if ((allowlist ?? '').trim()) return false
  const any = await db
    .prepare("SELECT player_key FROM player_profiles WHERE role = 'moderator' LIMIT 1")
    .first<{ player_key: string }>()
  if (any) return false
  await db
    .prepare("UPDATE player_profiles SET role = 'moderator', updated_at = ? WHERE player_key = ?")
    .bind(Date.now(), key)
    .run()
  await audit(db, key, username, 'moderator-granted', username, 'First account to open moderation')
  return true
}

export async function audit(
  db: D1Database,
  actorKey: string,
  actorUsername: string,
  action: string,
  targetUsername: string,
  detail: string,
) {
  await db
    .prepare(
      'INSERT INTO moderation_audit (id, actor_key, actor_username, action, target_username, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      crypto.randomUUID(),
      actorKey,
      actorUsername,
      action,
      targetUsername,
      detail.slice(0, 500),
      Date.now(),
    )
    .run()
}

async function profileFor(db: D1Database, key: string) {
  return db
    .prepare('SELECT player_key, username, display_name, role FROM player_profiles WHERE player_key = ?')
    .bind(key)
    .first<{ player_key: string; username: string; display_name: string; role: string | null }>()
}

async function profileByUsername(db: D1Database, username: string) {
  return db
    .prepare('SELECT player_key, username, display_name, role FROM player_profiles WHERE username = ?')
    .bind(username.trim().toLowerCase())
    .first<{ player_key: string; username: string; display_name: string; role: string | null }>()
}

async function appealForAction(db: D1Database, actionId: string) {
  return db
    .prepare('SELECT * FROM moderation_appeals WHERE action_id = ?')
    .bind(actionId)
    .first<AppealRow>()
}

type Gate = {
  ok: true
  key: string
  username: string
}
type GateFail = { ok: false; status: 400 | 403; error: string }

export async function moderatorGate(
  c: any,
  env: { MODERATOR_USERNAMES?: string },
): Promise<Gate | GateFail> {
  const player = c.get('player') as Player
  const key = keyOf(player)
  const profile = await profileFor(c.env.DB, key)
  if (!profile)
    return { ok: false, status: 403, error: 'Claim a profile to use moderation.' }
  const granted = await isModerator(c.env.DB, key, profile.username, env.MODERATOR_USERNAMES)
  if (!granted) {
    const bootstrapped = await bootstrapModerator(
      c.env.DB,
      key,
      profile.username,
      env.MODERATOR_USERNAMES,
    )
    if (!bootstrapped)
      return { ok: false, status: 403, error: 'Moderators only.' }
  }
  return { ok: true, key, username: profile.username }
}

/** Register the moderation routes on the main app. */
export function registerModerationRoutes(app: Hono<any>) {
  // Any account can read its own restriction and appeal state.
  app.get('/api/moderation/me', async (c) => {
    const player = c.get('player')
    const key = keyOf(player)
    const now = Date.now()
    const profile = await profileFor(c.env.DB, key)
    if (!profile)
      return c.json({ moderator: false, restriction: null, appeal: null })
    const action = await liveRestriction(c.env.DB, key, now)
    const appeal = action ? await appealForAction(c.env.DB, action.id) : null
    return c.json({
      moderator: await isModerator(c.env.DB, key, profile.username, c.env.MODERATOR_USERNAMES),
      bootstrapOpen: await bootstrapOpen(c.env.DB, c.env.MODERATOR_USERNAMES),
      restriction: action
        ? {
            id: action.id,
            kind: action.kind,
            reason: action.reason,
            until: action.expiresAt ? untilText(action.expiresAt) : null,
            message: blockMessage(action, now),
          }
        : null,
      appeal: appeal ? appealView(appeal) : null,
    })
  })

  // Claim the role when no moderator exists yet. One click, kept honest by the
  // audit row and by the fact that it only works while the role is empty.
  app.post('/api/moderation/claim', async (c) => {
    const player = c.get('player')
    const key = keyOf(player)
    const profile = await profileFor(c.env.DB, key)
    if (!profile)
      return c.json({ error: 'Claim a profile first.' }, 403)
    if (!(await bootstrapOpen(c.env.DB, c.env.MODERATOR_USERNAMES)))
      return c.json({ error: 'A moderator already exists.' }, 409)
    await bootstrapModerator(c.env.DB, key, profile.username, c.env.MODERATOR_USERNAMES)
    return c.json({ moderator: true, notice: 'You are now the moderator.' })
  })

  app.post('/api/moderation/appeals', async (c) => {
    const player = c.get('player')
    const key = keyOf(player)
    const profile = await profileFor(c.env.DB, key)
    if (!profile) return c.json({ error: 'Claim a profile first.' }, 403)
    const body = await c.req.json<{ actionId?: string; body?: string }>().catch(() => ({} as { actionId?: string; body?: string }))
    const row = await (c.env.DB as D1Database).prepare(
      'SELECT * FROM moderation_actions WHERE id = ? AND target_key = ?',
    )
      .bind(String(body.actionId ?? ''), key)
      .first<ActionRow>()
    if (!row) return c.json({ error: 'Action not found.' }, 404)
    const action = actionFromRow(row)
    const existing = await appealForAction(c.env.DB, action.id)
    const problem = appealProblem(body, action, existing ? appealFromRow(existing) : null)
    if (problem) return c.json({ error: problem }, 400)
    const now = Date.now()
    const id = crypto.randomUUID()
    await (c.env.DB as D1Database).prepare(
      "INSERT INTO moderation_appeals (id, action_id, target_key, username, body, status, note, created_at, decided_at, decided_by) VALUES (?, ?, ?, ?, ?, 'open', NULL, ?, NULL, NULL)",
    )
      .bind(id, action.id, key, profile.username, String(body.body).trim().slice(0, 1000), now)
      .run()
    return c.json(
      {
        appeal: {
          id,
          actionId: action.id,
          username: profile.username,
          body: String(body.body).trim().slice(0, 1000),
          status: 'open',
          note: null,
          createdAt: now,
          decidedAt: null,
          decidedBy: null,
        },
        notice: 'Your appeal was sent to a moderator.',
      },
      201,
    )
  })

  // Moderator-only from here down.
  app.get('/api/moderation/queue', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const now = Date.now()
    const reports = await (c.env.DB as D1Database).prepare(
      "SELECT * FROM player_reports ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 60",
    ).all<{
      id: string
      reporter_username: string
      target_key: string
      target_username: string
      reason: string
      note: string
      status: string
      created_at: number
    }>()
    const appeals = await (c.env.DB as D1Database).prepare(
      "SELECT * FROM moderation_appeals ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 60",
    ).all<AppealRow>()
    const cases = await (c.env.DB as D1Database).prepare(
      'SELECT * FROM moderation_cases ORDER BY created_at DESC LIMIT 40',
    ).all<{
      id: string
      flag_id: string | null
      target_key: string
      target_username: string
      status: string
      note: string
      created_at: number
      created_by: string
    }>()
    const flags = await (c.env.DB as D1Database).prepare(
      "SELECT id, game_id, username, band, score, created_at FROM fairplay_flags WHERE status = 'open' ORDER BY created_at DESC LIMIT 60",
    )
      .all<{ id: string; game_id: string; username: string; band: string; score: number; created_at: number }>()
      .catch(() => ({ results: [] }))
    return c.json({
      moderator: gate.username,
      reports: reports.results.map((row) => ({
        id: row.id,
        reporter: row.reporter_username,
        target: row.target_username,
        reason: row.reason,
        note: row.note,
        status: row.status,
        at: row.created_at,
        ageHours: Math.round((now - row.created_at) / 3_600_000),
      })),
      cases: cases.results.map((row) => ({
        id: row.id,
        flagId: row.flag_id,
        target: row.target_username,
        status: row.status,
        note: row.note,
        at: row.created_at,
        by: row.created_by,
      })),
      appeals: appeals.results.map(appealView),
      flags: flags.results,
      counts: {
        openReports: reports.results.filter((row) => row.status === 'open').length,
        openAppeals: appeals.results.filter((row) => row.status === 'open').length,
        openFlags: flags.results.length,
      },
    })
  })

  app.get('/api/moderation/reports/:id', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const row = await (c.env.DB as D1Database).prepare('SELECT * FROM player_reports WHERE id = ?')
      .bind(c.req.param('id'))
      .first<{
        id: string
        reporter_username: string
        target_key: string
        target_username: string
        reason: string
        note: string
        status: string
        created_at: number
      }>()
    if (!row) return c.json({ error: 'Report not found.' }, 404)
    return c.json({
      report: {
        id: row.id,
        reporter: row.reporter_username,
        target: row.target_username,
        reason: row.reason,
        note: row.note,
        status: row.status,
        at: row.created_at,
      },
      target: await historyFor(c.env.DB, row.target_key, row.target_username),
    })
  })

  app.post('/api/moderation/actions', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const body = await c.req
      .json<{
        username?: string
        kind?: string
        hours?: number
        days?: number
        reason?: string
        reportId?: string
        caseId?: string
      }>()
      .catch(() => ({} as {
        username?: string
        kind?: string
        hours?: number
        days?: number
        reason?: string
        reportId?: string
        caseId?: string
      }))
    const checked = validateAction(body)
    if (!checked.ok) return c.json({ error: checked.error }, 400)
    const target = await profileByUsername(c.env.DB, String(body.username ?? ''))
    if (!target) return c.json({ error: 'Player not found.' }, 404)
    const now = Date.now()
    const id = crypto.randomUUID()
    const expiresAt = actionEnd(checked.kind, checked.hours, checked.days, now)
    await (c.env.DB as D1Database).prepare(
      "INSERT INTO moderation_actions (id, target_key, target_username, kind, reason, hours, days, created_at, expires_at, status, moderator_key, moderator_username, appeal_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, NULL)",
    )
      .bind(
        id,
        target.player_key,
        target.username,
        checked.kind,
        checked.reason,
        checked.hours,
        checked.days,
        now,
        expiresAt,
        gate.key,
        gate.username,
      )
      .run()
    if (body.reportId)
      await (c.env.DB as D1Database).prepare("UPDATE player_reports SET status = 'closed' WHERE id = ?")
        .bind(String(body.reportId))
        .run()
    if (body.caseId)
      await (c.env.DB as D1Database).prepare("UPDATE moderation_cases SET status = 'closed' WHERE id = ?")
        .bind(String(body.caseId))
        .run()
    await audit(
      c.env.DB,
      gate.key,
      gate.username,
      checked.kind,
      target.username,
      `${ACTION_LABELS[checked.kind]}: ${checked.reason}`,
    )
    return c.json(
      {
        action: actionView(
          {
            id,
            target_key: target.player_key,
            target_username: target.username,
            kind: checked.kind,
            reason: checked.reason,
            hours: checked.hours,
            days: checked.days,
            created_at: now,
            expires_at: expiresAt,
            status: 'active',
            moderator_key: gate.key,
            moderator_username: gate.username,
            appeal_id: null,
          },
          now,
        ),
        notice: `${ACTION_LABELS[checked.kind]} saved for @${target.username}.`,
      },
      201,
    )
  })

  app.post('/api/moderation/actions/:id/lift', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const row = await (c.env.DB as D1Database).prepare('SELECT * FROM moderation_actions WHERE id = ?')
      .bind(c.req.param('id'))
      .first<ActionRow>()
    if (!row) return c.json({ error: 'Action not found.' }, 404)
    const body = await c.req.json<{ note?: string }>().catch(() => ({} as { note?: string }))
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, MAX_REASON) : ''
    await (c.env.DB as D1Database).prepare("UPDATE moderation_actions SET status = 'lifted' WHERE id = ?")
      .bind(row.id)
      .run()
    await audit(
      c.env.DB,
      gate.key,
      gate.username,
      'lifted',
      row.target_username,
      note || 'Action lifted by a moderator',
    )
    return c.json({ ok: true, notice: 'Action lifted.' })
  })

  app.post('/api/moderation/appeals/:id/decide', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const body = await c.req.json<{ accept?: boolean; note?: string }>().catch(() => ({} as { accept?: boolean; note?: string }))
    const problem = appealDecisionProblem(body)
    if (problem) return c.json({ error: problem }, 400)
    const appeal = await (c.env.DB as D1Database).prepare('SELECT * FROM moderation_appeals WHERE id = ?')
      .bind(c.req.param('id'))
      .first<AppealRow>()
    if (!appeal) return c.json({ error: 'Appeal not found.' }, 404)
    if (appeal.status !== 'open')
      return c.json({ error: 'This appeal already has a decision.' }, 409)
    const now = Date.now()
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, MAX_REASON) : ''
    await (c.env.DB as D1Database).prepare(
      'UPDATE moderation_appeals SET status = ?, note = ?, decided_at = ?, decided_by = ? WHERE id = ?',
    )
      .bind(body.accept ? 'accepted' : 'rejected', note || null, now, gate.username, appeal.id)
      .run()
    if (body.accept) {
      await (c.env.DB as D1Database).prepare("UPDATE moderation_actions SET status = 'lifted' WHERE id = ?")
        .bind(appeal.action_id)
        .run()
    }
    await audit(
      c.env.DB,
      gate.key,
      gate.username,
      body.accept ? 'appeal-accepted' : 'appeal-rejected',
      appeal.username,
      note || (body.accept ? 'Appeal accepted, action lifted' : 'Appeal rejected'),
    )
    return c.json({
      appeal: { ...appealView(appeal), status: body.accept ? 'accepted' : 'rejected', note, decidedAt: now, decidedBy: gate.username },
      notice: body.accept ? 'Appeal accepted. The action is lifted.' : 'Appeal rejected.',
    })
  })

  app.get('/api/moderation/audit', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const rows = await (c.env.DB as D1Database).prepare(
      'SELECT * FROM moderation_audit ORDER BY created_at DESC LIMIT 100',
    ).all<{
      id: string
      actor_username: string
      action: string
      target_username: string
      detail: string
      created_at: number
    }>()
    return c.json({
      entries: rows.results.map((row) => ({
        id: row.id,
        actor: row.actor_username,
        action: row.action,
        target: row.target_username,
        detail: row.detail,
        at: row.created_at,
      })),
    })
  })

  app.post('/api/moderation/role', async (c) => {
    const gate = await moderatorGate(c, c.env)
    if (!gate.ok) return c.json({ error: gate.error }, gate.status)
    const body = await c.req.json<{ username?: string }>().catch(() => ({} as { username?: string }))
    const target = await profileByUsername(c.env.DB, String(body.username ?? ''))
    if (!target) return c.json({ error: 'Player not found.' }, 404)
    await (c.env.DB as D1Database).prepare("UPDATE player_profiles SET role = 'moderator', updated_at = ? WHERE player_key = ?")
      .bind(Date.now(), target.player_key)
      .run()
    await audit(c.env.DB, gate.key, gate.username, 'role-granted', target.username, 'Made a moderator')
    return c.json({ ok: true, notice: `@${target.username} is now a moderator.` })
  })
}

/** Report, flag and action history for one account, used by a case view. */
export async function historyFor(
  db: D1Database,
  key: string,
  username: string,
) {
  const now = Date.now()
  const reports = await db
    .prepare(
      'SELECT id, reporter_username, reason, note, status, created_at FROM player_reports WHERE target_key = ? ORDER BY created_at DESC LIMIT 30',
    )
    .bind(key)
    .all<{
      id: string
      reporter_username: string
      reason: string
      note: string
      status: string
      created_at: number
    }>()
  const flags = await db
    .prepare(
      'SELECT id, game_id, band, score, reasons, status, created_at FROM fairplay_flags WHERE player_key = ? ORDER BY created_at DESC LIMIT 30',
    )
    .bind(key)
    .all<{
      id: string
      game_id: string
      band: string
      score: number
      reasons: string
      status: string
      created_at: number
    }>()
    .catch(() => ({ results: [] }))
  const actions = await actionsFor(db, key)
  return {
    username,
    reports: reports.results.map((row) => ({
      id: row.id,
      reporter: row.reporter_username,
      reason: row.reason,
      note: row.note,
      status: row.status,
      at: row.created_at,
    })),
    flags: flags.results.map((row) => ({
      id: row.id,
      gameId: row.game_id,
      band: row.band,
      score: row.score,
      reasons: JSON.parse(row.reasons) as string[],
      status: row.status,
      at: row.created_at,
    })),
    actions: actions.map((row) => actionView(row, now)),
    live: liveAction(actions.map(actionFromRow), now),
  }
}

export function appealFromRow(row: AppealRow): Appeal {
  return {
    id: row.id,
    actionId: row.action_id,
    targetKey: row.target_key,
    username: row.username,
    body: row.body,
    status: row.status as Appeal['status'],
    note: row.note,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by,
  }
}

/** Re-export so the worker can guard an action without another import. */
export { isActionLive }
