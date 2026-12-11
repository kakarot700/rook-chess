// The one seam where a payment provider plugs in.
//
// This build has no payment provider and no payment key, so `createCheckout`
// only builds a checkout that points at the app's own test page. Nothing is
// charged, no card data is read and no external request is made.
//
// A real implementation replaces this function body — and only this function
// body plus a webhook route — with these steps:
//
//   1. Create the provider session. Call the provider's API (for example
//      Stripe `POST /v1/checkout/sessions`) with the plan price id, the
//      account key as `client_reference_id`, the quantity 1, the mode
//      `subscription`, and `success_url` / `cancel_url` on this app. Return
//      the provider's `url` here instead of the local test path.
//   2. Record the provider ids. Store `session.id` and, when known, the
//      subscription id on the order row, next to `provider: 'stripe'`.
//   3. Confirm with a webhook, never with the browser redirect. Add
//      `POST /api/membership/webhook`, verify the provider signature, and on
//      `checkout.session.completed` / `invoice.paid` set the membership to the
//      paid tier with the period dates the provider sends.
//   4. Handle the other webhooks. `customer.subscription.updated` moves the
//      renewal date; `customer.subscription.deleted` ends the plan;
//      `charge.refunded` / `invoice.payment_failed` write a refund or a failed
//      payment to the audit trail. A refund is a new order state, not a
//      deletion of the old receipt.
//   5. Keep the test path. This module's test checkout stays behind a flag so
//      the preview keeps working without a provider.
//
// Until then the order is created by the worker, the buyer sees the plan, the
// price and the period, and the test page completes the order locally.

import { PLAN_PERIOD_DAYS, planById, type Plan } from '../shared/plans'

export type CheckoutAccount = { key: string; username: string }

export type CheckoutSession = {
  /** Where the buyer goes to pay. */
  url: string
  provider: 'test'
  testMode: true
  amountCents: number
  periodDays: number
  /** The words the checkout page must show. */
  notice: string
}

export const TEST_NOTICE = 'Test payment — no money is charged.'

/** Build a checkout for one plan and one account. No provider call is made. */
export function createCheckout(
  plan: Plan,
  account: CheckoutAccount,
  orderId: string,
): CheckoutSession {
  if (plan.id === 'free')
    throw new Error('The Free plan does not need a checkout.')
  if (!account.key) throw new Error('A checkout needs an account.')
  void planById(plan.id)
  return {
    url: `/upgrade?order=${encodeURIComponent(orderId)}`,
    provider: 'test',
    testMode: true,
    amountCents: Math.round(plan.priceUsd * 100),
    periodDays: PLAN_PERIOD_DAYS,
    notice: TEST_NOTICE,
  }
}
