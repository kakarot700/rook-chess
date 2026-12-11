import { useCallback, useEffect, useState } from 'react'
import { Check, Crown, LoaderCircle, Lock, Sparkles } from 'lucide-react'
import { PLANS, periodText, priceText, type Plan } from '../shared/plans'
import {
  TEST_PAYMENT_NOTICE,
  type Membership,
  type Receipt,
} from '../shared/membership'
import './upgrade.css'
import { useLang } from './i18n'
import { formatDate } from '../shared/i18n'
import { translateKey } from '../shared/i18n'

async function api<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(
    `/api${path}`,
    data === undefined
      ? { cache: 'no-store' }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        },
  )
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(body.error || '')
  return body as T
}

type Overview = {
  membership: Membership
  plan: Plan
  premium: boolean
  badge: string | null
  usage: { day: string; analysis: number; rush: number; lesson: number }
  limits: {
    analysisPerDay: number | null
    rushRunsPerDay: number | null
    lessonStartsPerDay: number | null
  }
  orders: Receipt[]
  canCancel: boolean
  notice: string
  period: string
}

type Checkout = {
  order: Receipt
  checkout: { url: string; testMode: true; amountCents: number; notice: string }
  plan: Plan
  price: string
  period: string
}

/** The badge shown next to a username. Null for Free accounts. */
export function PremiumBadge({ badge }: { badge?: string | null }) {
  const { t } = useLang()
  if (!badge) return null
  return (
    <span
      className={`premium-badge ${badge === 'Diamond' ? 'diamond' : 'gold'}`}
      title={t('upgrade.memberWord', { badge })}
    >
      {badge}
    </span>
  )
}


/** Memberships: the current plan, the plans, a test checkout and receipts. */
export function UpgradePanel({ reason }: { reason?: string }) {
  const { t, language } = useLang()
  const shortDate = (at: number | null) =>
    at === null
      ? t('upgrade.noRenewal')
      : formatDate(at, language, { day: 'numeric', month: 'short', year: 'numeric' })
  const statusLine = (membership: Membership): string => {
    if (membership.tier === 'free')
      return membership.status === 'canceled' && membership.canceledAt
        ? t('upgrade.cancelledOn', { date: shortDate(membership.canceledAt) })
        : t('upgrade.onFree')
    if (membership.status === 'canceled')
      return t('upgrade.cancelledEnd', { date: shortDate(membership.renewsAt) })
    return t('upgrade.activeRenews', { date: shortDate(membership.renewsAt) })
  }
  const planName = (plan: Plan) => translateKey(language, `plan.${plan.id}.name`)
  const period = () => t('plan.oneMonth')
  const [data, setData] = useState<Overview | null>(null)
  const [checkout, setCheckout] = useState<Checkout | null>(null)
  const [receipt, setReceipt] = useState<{
    orderId: string
    planName: string
    amountUsd: number
    periodDays: number
    paidAt: number
    renewal: number
    notice: string
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(reason ?? '')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      setData(await api<Overview>('/membership'))
      setError('')
    } catch (err) {
      setError((err as Error).message || t('upgrade.err2'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  // A checkout URL carries the order id, so a reload or a shared link still
  // shows the same plan, price and period.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('order')
    if (!id) return
    void (async () => {
      try {
        const body = await api<{ order: Receipt }>(`/membership/orders/${id}`)
        const plan = PLANS.find((entry) => entry.id === body.order.plan)
        if (!plan) return
        setCheckout({
          order: body.order,
          checkout: {
            url: `/upgrade?order=${id}`,
            testMode: true,
            amountCents: Math.round(plan.priceUsd * 100),
            notice: TEST_PAYMENT_NOTICE,
          },
          plan,
          price: priceText(plan),
          period: periodText(),
        })
      } catch (err) {
        setError((err as Error).message || t('upgrade.err2'))
      }
    })()
  }, [])

  const startCheckout = async (plan: Plan) => {
    setBusy(plan.id)
    setError('')
    setReceipt(null)
    try {
      const body = await api<Checkout>('/membership/orders', { plan: plan.id })
      setCheckout(body)
      setNotice('')
    } catch (err) {
      setError((err as Error).message || t('upgrade.err2'))
    } finally {
      setBusy('')
    }
  }

  const pay = async () => {
    if (!checkout) return
    setBusy('pay')
    setError('')
    try {
      const body = await api<{ receipt: any; notice: string }>(
        `/membership/orders/${checkout.order.orderId}/pay`,
        {},
      )
      setReceipt(body.receipt)
      setCheckout(null)
      setNotice(body.notice)
      await load()
    } catch (err) {
      setError((err as Error).message || t('upgrade.err2'))
    } finally {
      setBusy('')
    }
  }

  const cancel = async () => {
    setBusy('cancel')
    setError('')
    try {
      const body = await api<{ notice: string }>('/membership/cancel', {})
      setNotice(body.notice)
      setReceipt(null)
      await load()
    } catch (err) {
      setError((err as Error).message || t('upgrade.err2'))
    } finally {
      setBusy('')
    }
  }

  if (loading)
    return (
      <div className="upgrade-page">
        <p className="upgrade-empty">
          <LoaderCircle className="spin" size={16} /> {t('upgrade.loading')}
        </p>
      </div>
    )

  if (!data)
    return (
      <div className="upgrade-page">
        <div className="upgrade-error" role="alert">
          <span>{error || t('upgrade.loadErr')}</span>
          <button className="secondary-button" onClick={() => void load()}>
            {t('common.tryAgainWord')}
          </button>
        </div>
      </div>
    )

  const current = data.plan.id
  const usage = data.usage

  return (
    <div className="upgrade-page">
      <section className="upgrade-intro">
        <div>
          <span className="upgrade-eyebrow">{t('upgrade.eyebrow2')}</span>
          <h2>{t('upgrade.title2')}</h2>
          <p>{t('upgrade.intro')}</p>
        </div>
        <span className="upgrade-mark" aria-hidden="true">
          <Crown size={24} />
        </span>
      </section>

      {error && (
        <div className="upgrade-error" role="alert">
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <p className="upgrade-notice" role="status">
          <Check size={14} /> {notice}
        </p>
      )}

      <section className="upgrade-current">
        <div>
          <span className={`plan-pill ${current}`}>{planName(data.plan)}</span>
          <h3>
            {t('upgrade.yourPlan', { name: planName(data.plan) })}{' '}
            {data.badge && <PremiumBadge badge={data.badge} />}
          </h3>
          <p>{statusLine(data.membership)}</p>
        </div>
        <dl className="upgrade-usage">
          <div>
            <dt>{t('upgrade.analysesToday')}</dt>
            <dd>
              {usage.analysis}
              {data.limits.analysisPerDay === null
                ? t('upgrade.unlimited')
                 : t('upgrade.ofN', { n: data.limits.analysisPerDay })}
            </dd>
          </div>
          <div>
            <dt>{t('upgrade.rushToday')}</dt>
            <dd>
              {usage.rush}
              {data.limits.rushRunsPerDay === null
                ? t('upgrade.unlimited')
                 : t('upgrade.ofN', { n: data.limits.rushRunsPerDay })}
            </dd>
          </div>
          <div>
            <dt>{t('upgrade.lessonsToday')}</dt>
            <dd>
              {usage.lesson}
              {data.limits.lessonStartsPerDay === null
                ? t('upgrade.unlimited')
                 : t('upgrade.ofN', { n: data.limits.lessonStartsPerDay })}
            </dd>
          </div>
        </dl>
        {data.canCancel && (
          <button
            className="secondary-button"
            disabled={busy !== ''}
            onClick={() => void cancel()}
          >
            {busy === 'cancel' ? t('upgrade.cancelling') : t('upgrade.cancelPlan')}
          </button>
        )}
      </section>

      {checkout && (
        <section className="upgrade-checkout" aria-label={t('upgrade.checkout')}>
          <header>
            <span className="upgrade-eyebrow">{t('upgrade.checkout')}</span>
            <h3>
              {t('upgrade.forPeriod', { name: planName(checkout.plan), price: checkout.price, period: period() })}
            </h3>
          </header>
          <ul>
            <li>{t('upgrade.planLine', { name: planName(checkout.plan) })}</li>
            <li>{t('upgrade.priceLine', { price: checkout.price })}</li>
            <li>{t('upgrade.periodLine', { period: period() })}</li>
            <li>{t('upgrade.orderLine', { id: checkout.order.orderId.slice(0, 8) })}</li>
          </ul>
          <p className="upgrade-test" role="note">
            {t('upgrade.testNotice')}
          </p>
          <div className="upgrade-actions">
            <button
              className="primary-button"
              disabled={busy !== ''}
              onClick={() => void pay()}
            >
              {busy === 'pay' ? (
                <>
                  <LoaderCircle className="spin" size={14} /> {t('upgrade.completing')}
                </>
              ) : (
                <>
                  <Sparkles size={14} /> {t('upgrade.payTest')}
                </>
              )}
            </button>
            <button
              className="secondary-button"
              disabled={busy !== ''}
              onClick={() => {
                setCheckout(null)
                setNotice(t('upgrade.checkoutClosed'))
              }}
            >
              {t('upgrade.closeCheckout')}
            </button>
          </div>
        </section>
      )}

      {receipt && (
        <section className="upgrade-receipt" aria-label={t('upgrade.receipt')}>
          <h3>{t('upgrade.receipt')}</h3>
          <p>
            {t('upgrade.receiptLine', { name: receipt.planName, amount: receipt.amountUsd.toFixed(0), days: receipt.periodDays, date: shortDate(receipt.paidAt) })}
          </p>
          <p>{t('upgrade.paidUntil', { date: shortDate(receipt.renewal) })}</p>
          <p className="upgrade-test">{receipt.notice}</p>
        </section>
      )}

      <section className="upgrade-plans" aria-label={t('upgrade.plansWord')}>
        {PLANS.map((plan) => {
          const active = current === plan.id
          return (
            <article
              key={plan.id}
              className={`upgrade-plan ${active ? 'current' : ''} ${plan.id}`}
              style={{ borderTopColor: plan.colour }}
            >
              <header>
                <h3>
                  {planName(plan)} {plan.badge && <PremiumBadge badge={plan.badge} />}
                </h3>
                <p className="upgrade-price">
                  {priceText(plan)}
                  {plan.priceUsd > 0 && <span>{t('upgrade.perMonth')}</span>}
                </p>
                <p>{translateKey(language, `plan.${plan.id}.tagline`)}</p>
              </header>
              <ul>
                {plan.gives.map((line, gi) => (
                  <li key={line}>
                    <Check size={13} /> {translateKey(language, `plan.${plan.id}.give.${gi}`)}
                  </li>
                ))}
              </ul>
              {plan.id === 'free' ? (
                <span className="upgrade-plan-state">
                  {active ? t('upgrade.currentWord') : t('upgrade.includedWord')}
                </span>
              ) : (
                <button
                  className={active ? 'secondary-button' : 'primary-button'}
                  disabled={active || busy !== ''}
                  onClick={() => void startCheckout(plan)}
                >
                  {active ? (
                    t('upgrade.currentWord')
                  ) : busy === plan.id ? (
                    <>
                      <LoaderCircle className="spin" size={14} /> {t('upgrade.opening')}
                    </>
                  ) : (
                    <>
                      <Crown size={14} /> {t('upgrade.choosePlan', { name: planName(plan) })}
                    </>
                  )}
                </button>
              )}
            </article>
          )
        })}
      </section>

      <section className="upgrade-history">
        <header>
          <h3>{t('upgrade.receipts')}</h3>
          <p>{t('upgrade.receiptsSub')}</p>
        </header>
        {data.orders.length === 0 ? (
          <p className="upgrade-empty">{t('upgrade.noOrders')}</p>
        ) : (
          <ul>
            {data.orders.map((order) => (
              <li key={order.orderId}>
                <strong>
                  {order.planName} · US${order.amountUsd.toFixed(0)}
                </strong>
                <span>
                  {order.status === 'paid' ? t('upgrade.paid') : order.status} ·{' '}
                  {shortDate(order.paidAt ?? order.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="upgrade-lock-note">
        <Lock size={12} /> {t('upgrade.testNotice')}
      </p>
    </div>
  )
}
