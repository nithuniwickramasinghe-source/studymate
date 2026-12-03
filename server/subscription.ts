import crypto from 'node:crypto';
import path from 'node:path';
import { db, RECEIPTS_ROOT } from './db.ts';

export type MembershipTier = 'FREE' | 'PREMIUM';
export type PlanId = 'free' | 'premium_monthly' | 'premium_yearly';
export type UsageMetric = 'summaries' | 'flashcards' | 'quizzes' | 'notes';

export interface SubscriptionPlanRow {
  id: PlanId;
  code: string;
  name: string;
  tier: MembershipTier;
  billing_cycle: 'monthly' | 'yearly';
  price_lkr: number;
  duration_days: number;
  summaries_limit: number;
  flashcards_limit: number;
  quizzes_limit: number;
  notes_limit: number;
  assistant_mode: 'basic' | 'advanced';
  priority_processing: number;
  features_json: string;
}

export interface SubscriptionRow {
  id: string;
  user_id: string;
  plan_id: PlanId;
  tier: MembershipTier;
  status: 'active' | 'expired' | 'cancelled';
  payment_status: 'none' | 'pending' | 'approved' | 'rejected';
  start_date: string;
  expiry_date: string | null;
  cancel_at_period_end: number;
  expiry_warning_notified_at: string | null;
  expired_notified_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface UsageRecordRow {
  id: string;
  user_id: string;
  period_ym: string;
  summaries_used: number;
  flashcards_used: number;
  quizzes_used: number;
  updated_at: string;
}

export function getCurrentPeriodYm(now = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function createUserNotification(
  userId: string,
  type:
    | 'payment_submitted'
    | 'payment_approved'
    | 'payment_rejected'
    | 'premium_activated'
    | 'expiry_warning'
    | 'subscription_expired'
    | 'renewal_cancelled'
    | 'admin_update',
  title: string,
  message: string
): void {
  db.prepare(
    `INSERT INTO notifications (id, user_id, type, title, message, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  ).run(crypto.randomUUID(), userId, type, title, message, new Date().toISOString());
}

export function createAdminNotification(params: {
  type: 'paid_plan_purchase' | 'renewal_cancelled';
  title: string;
  message: string;
  userId?: string | null;
  paymentRequestId?: string | null;
  planId?: string | null;
  amountLkr?: number;
}): void {
  db.prepare(
    `INSERT INTO admin_notifications
     (id, type, title, message, user_id, payment_request_id, plan_id, amount_lkr, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    crypto.randomUUID(),
    params.type,
    params.title,
    params.message,
    params.userId ?? null,
    params.paymentRequestId ?? null,
    params.planId ?? null,
    params.amountLkr ?? 0,
    new Date().toISOString()
  );
}

export function recordPaymentHistory(params: {
  userId: string;
  paymentRequestId?: string | null;
  planId: string;
  amountLkr: number;
  paymentReference?: string | null;
  eventType:
    | 'SUBMITTED'
    | 'APPROVED'
    | 'REJECTED'
    | 'MANUAL_ACTIVATE'
    | 'MANUAL_DEACTIVATE'
    | 'EXTENDED'
    | 'CANCELLED_RENEWAL'
    | 'EXPIRED';
  status: string;
  notes?: string;
  actorAdminId?: string | null;
}): void {
  db.prepare(
    `INSERT INTO payment_history
     (id, user_id, payment_request_id, plan_id, amount_lkr, payment_reference, event_type, status, notes, actor_admin_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    crypto.randomUUID(),
    params.userId,
    params.paymentRequestId ?? null,
    params.planId,
    params.amountLkr,
    params.paymentReference ?? null,
    params.eventType,
    params.status,
    params.notes ?? '',
    params.actorAdminId ?? null,
    new Date().toISOString()
  );
}

export function ensureUserSubscription(userId: string): SubscriptionRow {
  const existing = db
    .prepare('SELECT * FROM subscriptions WHERE user_id = ?')
    .get(userId) as SubscriptionRow | undefined;

  if (existing) return existing;

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO subscriptions
     (id, user_id, plan_id, tier, status, payment_status, start_date, expiry_date, cancel_at_period_end, created_at, updated_at)
     VALUES (?, ?, 'free', 'FREE', 'active', 'none', ?, NULL, 0, ?, ?)`
  ).run(id, userId, now, now, now);

  return db
    .prepare('SELECT * FROM subscriptions WHERE user_id = ?')
    .get(userId) as SubscriptionRow;
}

export function ensureMonthlyUsage(userId: string, periodYm = getCurrentPeriodYm()): UsageRecordRow {
  const existing = db
    .prepare('SELECT * FROM usage_records WHERE user_id = ? AND period_ym = ?')
    .get(userId, periodYm) as UsageRecordRow | undefined;

  if (existing) return existing;

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO usage_records
     (id, user_id, period_ym, summaries_used, flashcards_used, quizzes_used, updated_at)
     VALUES (?, ?, ?, 0, 0, 0, ?)`
  ).run(id, userId, periodYm, now);

  return db
    .prepare('SELECT * FROM usage_records WHERE user_id = ? AND period_ym = ?')
    .get(userId, periodYm) as UsageRecordRow;
}

export function getPlanById(planId: string): SubscriptionPlanRow | undefined {
  return db
    .prepare('SELECT * FROM subscription_plans WHERE id = ?')
    .get(planId) as SubscriptionPlanRow | undefined;
}

export function getAllPlans() {
  const rows = db
    .prepare('SELECT * FROM subscription_plans WHERE is_active = 1 ORDER BY price_lkr ASC')
    .all() as SubscriptionPlanRow[];

  return rows.map((p) => ({
    id: p.id,
    code: p.code,
    name: p.name,
    tier: p.tier,
    billingCycle: p.billing_cycle,
    priceLkr: p.price_lkr,
    durationDays: p.duration_days,
    summariesLimit: p.summaries_limit,
    flashcardsLimit: p.flashcards_limit,
    quizzesLimit: p.quizzes_limit,
    notesLimit: p.notes_limit,
    assistantMode: p.assistant_mode,
    priorityProcessing: Boolean(p.priority_processing),
    features: JSON.parse(p.features_json || '[]') as string[],
  }));
}

export function syncAndGetSubscriptionState(userId: string) {
  let sub = ensureUserSubscription(userId);
  const now = new Date();
  const nowIso = now.toISOString();

  if (sub.tier === 'PREMIUM' && sub.expiry_date) {
    const expiryMs = new Date(sub.expiry_date).getTime();
    if (!Number.isNaN(expiryMs) && expiryMs <= now.getTime()) {
      // Automatically downgrade expired Premium subscription back to Free while preserving study materials
      const previousPlanId = sub.plan_id;
      db.prepare(
        `UPDATE subscriptions
         SET plan_id = 'free',
             tier = 'FREE',
             status = 'expired',
             cancel_at_period_end = 0,
             expired_notified_at = ?,
             updated_at = ?
         WHERE user_id = ?`
      ).run(nowIso, nowIso, userId);

      if (!sub.expired_notified_at) {
        createUserNotification(
          userId,
          'subscription_expired',
          'Premium Subscription Expired',
          'Your Premium plan has expired and your account has returned to the Free plan. Your saved study materials remain safe—upgrade anytime to unlock Premium limits again.'
        );
        recordPaymentHistory({
          userId,
          planId: previousPlanId,
          amountLkr: 0,
          eventType: 'EXPIRED',
          status: 'EXPIRED',
          notes: 'Premium subscription reached expiry date and reverted to Free plan.',
        });
      }

      sub = db
        .prepare('SELECT * FROM subscriptions WHERE user_id = ?')
        .get(userId) as SubscriptionRow;
    } else if (!Number.isNaN(expiryMs)) {
      const msLeft = expiryMs - now.getTime();
      const daysLeft = Math.ceil(msLeft / (24 * 60 * 60 * 1000));
      if (daysLeft <= 3 && !sub.expiry_warning_notified_at) {
        db.prepare(
          'UPDATE subscriptions SET expiry_warning_notified_at = ?, updated_at = ? WHERE user_id = ?'
        ).run(nowIso, nowIso, userId);

        const formattedDate = new Date(expiryMs).toLocaleDateString('en-LK', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        });

        createUserNotification(
          userId,
          'expiry_warning',
          'Subscription Expiring Soon',
          `Your Premium access expires on ${formattedDate} (${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining). Submit a renewal payment in Plans & Billing to avoid returning to Free limits.`
        );
        sub = db
          .prepare('SELECT * FROM subscriptions WHERE user_id = ?')
          .get(userId) as SubscriptionRow;
      }
    }
  }

  const effectivePlanId: PlanId = sub.tier === 'PREMIUM' ? sub.plan_id : 'free';
  const plan =
    getPlanById(effectivePlanId) ||
    (getPlanById('free') as SubscriptionPlanRow);

  const periodYm = getCurrentPeriodYm(now);
  const usage = ensureMonthlyUsage(userId, periodYm);
  const notesCountRow = db
    .prepare('SELECT COUNT(*) as c FROM materials WHERE user_id = ?')
    .get(userId) as { c: number };

  const daysRemaining =
    sub.tier === 'PREMIUM' && sub.expiry_date
      ? Math.max(
          0,
          Math.ceil((new Date(sub.expiry_date).getTime() - now.getTime()) / (24 * 60 * 60 * 1000))
        )
      : null;

  return {
    subscription: {
      id: sub.id,
      userId: sub.user_id,
      planId: sub.plan_id,
      planName: plan.name,
      tier: sub.tier,
      status: sub.status,
      paymentStatus: sub.payment_status,
      startDate: sub.start_date,
      expiryDate: sub.expiry_date,
      cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
      daysRemaining,
    },
    plan: {
      id: plan.id,
      code: plan.code,
      name: plan.name,
      tier: plan.tier,
      billingCycle: plan.billing_cycle,
      priceLkr: plan.price_lkr,
      summariesLimit: plan.summaries_limit,
      flashcardsLimit: plan.flashcards_limit,
      quizzesLimit: plan.quizzes_limit,
      notesLimit: plan.notes_limit,
      assistantMode: plan.assistant_mode,
      priorityProcessing: Boolean(plan.priority_processing),
    },
    usage: {
      periodYm,
      summariesUsed: usage.summaries_used,
      summariesLimit: plan.summaries_limit,
      flashcardsUsed: usage.flashcards_used,
      flashcardsLimit: plan.flashcards_limit,
      quizzesUsed: usage.quizzes_used,
      quizzesLimit: plan.quizzes_limit,
      notesCount: notesCountRow.c || 0,
      notesLimit: plan.notes_limit,
    },
  };
}

export function runSubscriptionExpirySweep(): number {
  const nowIso = new Date().toISOString();
  const expiredUsers = db
    .prepare(
      `SELECT user_id FROM subscriptions
       WHERE tier = 'PREMIUM' AND expiry_date IS NOT NULL AND expiry_date <= ?`
    )
    .all(nowIso) as Array<{ user_id: string }>;

  for (const row of expiredUsers) {
    syncAndGetSubscriptionState(row.user_id);
  }
  return expiredUsers.length;
}

export function checkFeatureQuota(
  userId: string,
  metric: UsageMetric,
  requestedAmount = 1
): {
  allowed: boolean;
  tier: MembershipTier;
  planName: string;
  used: number;
  limit: number;
  error?: string;
} {
  const state = syncAndGetSubscriptionState(userId);
  const { usage, plan } = state;

  if (metric === 'summaries') {
    if (usage.summariesUsed + requestedAmount > plan.summariesLimit) {
      return {
        allowed: false,
        tier: plan.tier,
        planName: plan.name,
        used: usage.summariesUsed,
        limit: plan.summariesLimit,
        error: `Monthly limit reached (${usage.summariesUsed}/${plan.summariesLimit} AI summaries used on ${plan.name}). Upgrade to Premium for 100 summaries/month.`,
      };
    }
    return {
      allowed: true,
      tier: plan.tier,
      planName: plan.name,
      used: usage.summariesUsed,
      limit: plan.summariesLimit,
    };
  }

  if (metric === 'flashcards') {
    if (usage.flashcardsUsed >= plan.flashcardsLimit) {
      return {
        allowed: false,
        tier: plan.tier,
        planName: plan.name,
        used: usage.flashcardsUsed,
        limit: plan.flashcardsLimit,
        error: `Monthly limit reached (${usage.flashcardsUsed}/${plan.flashcardsLimit} flashcards generated on ${plan.name}). Upgrade to Premium for 300 flashcards/month.`,
      };
    }
    return {
      allowed: true,
      tier: plan.tier,
      planName: plan.name,
      used: usage.flashcardsUsed,
      limit: plan.flashcardsLimit,
    };
  }

  if (metric === 'quizzes') {
    if (usage.quizzesUsed + requestedAmount > plan.quizzesLimit) {
      return {
        allowed: false,
        tier: plan.tier,
        planName: plan.name,
        used: usage.quizzesUsed,
        limit: plan.quizzesLimit,
        error: `Monthly limit reached (${usage.quizzesUsed}/${plan.quizzesLimit} practice quizzes used on ${plan.name}). Upgrade to Premium for 30 quizzes/month.`,
      };
    }
    return {
      allowed: true,
      tier: plan.tier,
      planName: plan.name,
      used: usage.quizzesUsed,
      limit: plan.quizzesLimit,
    };
  }

  // notes
  if (plan.notesLimit !== -1 && usage.notesCount + requestedAmount > plan.notesLimit) {
    return {
      allowed: false,
      tier: plan.tier,
      planName: plan.name,
      used: usage.notesCount,
      limit: plan.notesLimit,
      error: `Library storage limit reached (${usage.notesCount}/${plan.notesLimit} notes on ${plan.name}). Upgrade to Premium for unlimited saved study materials.`,
    };
  }

  return {
    allowed: true,
    tier: plan.tier,
    planName: plan.name,
    used: usage.notesCount,
    limit: plan.notesLimit,
  };
}

export function incrementUsageMetric(
  userId: string,
  metric: 'summaries' | 'flashcards' | 'quizzes',
  amount = 1
): void {
  const periodYm = getCurrentPeriodYm();
  ensureMonthlyUsage(userId, periodYm);
  const now = new Date().toISOString();

  if (metric === 'summaries') {
    db.prepare(
      'UPDATE usage_records SET summaries_used = summaries_used + ?, updated_at = ? WHERE user_id = ? AND period_ym = ?'
    ).run(amount, now, userId, periodYm);
  } else if (metric === 'flashcards') {
    db.prepare(
      'UPDATE usage_records SET flashcards_used = flashcards_used + ?, updated_at = ? WHERE user_id = ? AND period_ym = ?'
    ).run(amount, now, userId, periodYm);
  } else if (metric === 'quizzes') {
    db.prepare(
      'UPDATE usage_records SET quizzes_used = quizzes_used + ?, updated_at = ? WHERE user_id = ? AND period_ym = ?'
    ).run(amount, now, userId, periodYm);
  }
}

export function generatePaymentReference(): string {
  const year = new Date().getUTCFullYear();
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `SM-${year}-${code}`;
}

export function resolveSafeReceiptPath(userId: string, filename: string): string {
  const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUserId) {
    throw new Error('Invalid user identifier');
  }
  const userDir = path.resolve(RECEIPTS_ROOT, safeUserId);
  const safeFile = path.basename(filename);
  const resolved = path.resolve(userDir, safeFile);
  if (!resolved.startsWith(userDir + path.sep)) {
    throw new Error('Unsafe receipt file path rejected');
  }
  return resolved;
}

export function verifyStoredReceiptPath(userId: string, storedPath: string): string {
  const safeUserId = userId.replace(/[^a-zA-Z0-9_-]/g, '');
  const userDir = path.resolve(RECEIPTS_ROOT, safeUserId);
  const resolved = path.resolve(storedPath);
  if (!resolved.startsWith(userDir + path.sep)) {
    throw new Error('Unauthorized receipt file path');
  }
  return resolved;
}
