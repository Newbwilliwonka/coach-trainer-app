// The approval switch (public.app_settings.approval_removed) as the billing
// functions see it. db.approvalRemoved reads public.approval_removed().
// A missing reader or a failed read keeps the old approval gate.
export async function approvalRemoved(db) {
  if (!db || typeof db.approvalRemoved !== 'function') return false
  try {
    return (await db.approvalRemoved()) === true
  } catch (_err) {
    return false
  }
}

// While approval is required, an account that is not approved is blocked.
// Once approval is removed, anyone signed in may check out or manage billing.
export function waitingForApproval(profile, removed) {
  if (profile && profile.banned_at != null) return true
  if (removed === true) return false
  return !profile || profile.access_approved !== true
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
