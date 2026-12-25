// Billing access after sign-up approval was removed.
// A banned account is blocked. Anyone else signed in may check out or manage billing.
// Profile reads fail closed in the Edge Function before this check runs.

export function bannedAccount(profile) {
  return !!(profile && profile.banned_at != null)
}

const COUPON = /^[A-Za-z0-9_-]{1,200}$/

// The private test discount. db.testCoupon reads public.billing_test_coupon,
// which is set only for an allowlisted test account. Anyone else, a missing
// reader, or a failed read gets no discount.
export async function testCoupon(db, userId) {
  if (!db || typeof db.testCoupon !== 'function' || !userId) return null
  try {
    const coupon = await db.testCoupon(userId)
    return typeof coupon === 'string' && COUPON.test(coupon) ? coupon : null
  } catch (_err) {
    return null
  }
}
