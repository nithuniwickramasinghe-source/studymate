import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Eye,
  FileText,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  cancelFutureRenewal,
  fetchReceiptBlobUrl,
  fetchStudentBilling,
  generateUniquePaymentReference,
  markAllNotificationsRead,
  markNotificationRead,
  submitManualPayment,
  type StudentBillingPayload,
} from '../api';
import { UI_COPY } from '../i18n';
import type { PaymentRequestItem, PlanId, StudyLanguage, UserProfile } from '../types';

interface PricingUpgradeViewProps {
  user: UserProfile;
  language: StudyLanguage;
  externalBilling?: StudentBillingPayload | null;
  onBillingUpdated?: (billing: StudentBillingPayload) => void;
  onUsePlanFeature?: (tab: 'summarizer' | 'flashcards' | 'practice' | 'assistant') => void;
}

export const PricingUpgradeView: React.FC<PricingUpgradeViewProps> = ({
  user,
  language,
  externalBilling,
  onBillingUpdated,
  onUsePlanFeature,
}) => {
  const copy = UI_COPY[language];
  const [billing, setBilling] = useState<StudentBillingPayload | null>(externalBilling ?? null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // Payment submission form state
  const [selectedUpgradePlan, setSelectedUpgradePlan] = useState<'premium_monthly' | 'premium_yearly' | null>(null);
  const [fullName, setFullName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [paymentReference, setPaymentReference] = useState('');
  const [amountLkr, setAmountLkr] = useState<number>(500);
  const [transactionNote, setTransactionNote] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const [cancellingRenewal, setCancellingRenewal] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);

  // Secure receipt preview modal
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMime, setPreviewMime] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const loadBilling = async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const data = await fetchStudentBilling();
      setBilling((prev) => {
        const hadPending = prev?.paymentRequests.some((r) => r.status === 'PENDING');
        if (hadPending && data.subscription.tier === 'PREMIUM' && data.subscription.status === 'active') {
          setBannerMessage(
            `Payment Confirmed. Thanks for trusting us. Your ${data.subscription.planName} is now active and ready to use.`
          );
        }
        return data;
      });
      onBillingUpdated?.(data);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Unable to load subscription details.');
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    void loadBilling();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!externalBilling) return;
    setBilling((prev) => {
      const hadPending = prev?.paymentRequests.some((r) => r.status === 'PENDING');
      if (
        hadPending &&
        externalBilling.subscription.tier === 'PREMIUM' &&
        externalBilling.subscription.status === 'active'
      ) {
        setBannerMessage(
          `Payment Confirmed. Thanks for trusting us. Your ${externalBilling.subscription.planName} is now active and ready to use.`
        );
      }
      return externalBilling;
    });
  }, [externalBilling]);

  const hasPendingPayment = Boolean(
    billing?.paymentRequests.some((r) => r.status === 'PENDING')
  );

  useEffect(() => {
    const refreshSilently = () => {
      void loadBilling(true);
    };
    window.addEventListener('focus', refreshSilently);
    let interval: number | undefined;
    if (hasPendingPayment) {
      interval = window.setInterval(refreshSilently, 2500);
    }
    return () => {
      window.removeEventListener('focus', refreshSilently);
      if (interval !== undefined) {
        window.clearInterval(interval);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasPendingPayment]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const startUpgradeFlow = async (planId: 'premium_monthly' | 'premium_yearly') => {
    setError(null);
    setBannerMessage(null);
    setSelectedUpgradePlan(planId);
    setFullName(user.name);
    setEmail(user.email);
    setAmountLkr(planId === 'premium_yearly' ? 5000 : 500);
    setTransactionNote('');
    setReceiptFile(null);

    try {
      const ref = await generateUniquePaymentReference();
      setPaymentReference(ref);
    } catch {
      setPaymentReference(`SM-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 899999)}`);
    }
  };

  const handleRefreshRef = async () => {
    try {
      const ref = await generateUniquePaymentReference();
      setPaymentReference(ref);
      setCopiedRef(false);
    } catch {
      // ignore
    }
  };

  const handleCopyReference = async () => {
    if (!paymentReference) return;
    try {
      await navigator.clipboard.writeText(paymentReference);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUpgradePlan) return;
    setError(null);
    setBannerMessage(null);
    setSubmittingPayment(true);

    try {
      const formData = new FormData();
      formData.append('planId', selectedUpgradePlan);
      formData.append('fullName', fullName.trim());
      formData.append('email', email.trim());
      formData.append('amountLkr', String(amountLkr));
      formData.append('paymentReference', paymentReference.trim());
      formData.append('transactionNote', transactionNote.trim());
      if (receiptFile) {
        formData.append('receipt', receiptFile);
      }

      const res = await submitManualPayment(formData);
      setBilling(res.billing);
      onBillingUpdated?.(res.billing);
      setSelectedUpgradePlan(null);
      setReceiptFile(null);
      setTransactionNote('');
      setBannerMessage(res.message || copy.paymentPendingBanner);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit payment request.');
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleCancelRenewal = async () => {
    setCancellingRenewal(true);
    setError(null);
    try {
      const updated = await cancelFutureRenewal();
      setBilling(updated);
      onBillingUpdated?.(updated);
      setBannerMessage('Future renewal requests have been cancelled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel future renewal.');
    } finally {
      setCancellingRenewal(false);
    }
  };

  const handleOpenReceipt = async (item: PaymentRequestItem) => {
    setPreviewLoading(true);
    setError(null);
    try {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const blobUrl = await fetchReceiptBlobUrl(item.id, false);
      setPreviewUrl(blobUrl);
      setPreviewMime(item.receiptMimeType);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview receipt.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleMarkAllRead = async () => {
    await markAllNotificationsRead();
    await loadBilling();
  };

  const handleMarkRead = async (id: string) => {
    await markNotificationRead(id);
    await loadBilling();
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const formatLkr = (amount: number) => `Rs. ${amount.toLocaleString('en-LK')}`;

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center justify-center">
        <Loader2 className="w-7 h-7 text-blue-600 animate-spin mb-2" />
        <p className="text-sm text-slate-600">Loading subscription &amp; usage limits...</p>
      </div>
    );
  }

  if (!billing) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        {error || 'Unable to load subscription details.'}
      </div>
    );
  }

  const { subscription, usage, plans, paymentRequests, paymentHistory, notifications, unreadCount } = billing;
  const pendingRequest = paymentRequests.find((r) => r.status === 'PENDING') || null;
  const latestRejected =
    !pendingRequest && paymentRequests[0]?.status === 'REJECTED' ? paymentRequests[0] : null;

  const usageMeters = [
    {
      label: 'AI Note Summaries (Monthly)',
      used: usage.summariesUsed,
      limit: usage.summariesLimit,
    },
    {
      label: 'Flashcards Generated (Monthly)',
      used: usage.flashcardsUsed,
      limit: usage.flashcardsLimit,
    },
    {
      label: 'Practice Quizzes (Monthly)',
      used: usage.quizzesUsed,
      limit: usage.quizzesLimit,
    },
    {
      label: 'Saved Study Notes',
      used: usage.notesCount,
      limit: usage.notesLimit,
    },
  ];

  const displayPlanName = (id: PlanId, fallback: string) => {
    if (id === 'free') return copy.freePlanName;
    if (id === 'premium_monthly') return copy.premiumMonthlyName;
    if (id === 'premium_yearly') return copy.premiumYearlyName;
    return fallback;
  };

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-700 hover:text-red-900 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {bannerMessage && (
        <div role="status" className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 flex items-center gap-2.5">
          <Clock className="w-4 h-4 text-blue-600 shrink-0" />
          <span>{bannerMessage}</span>
        </div>
      )}

      {/* Expiry / Close-to-Expiry Warning */}
      {subscription.status === 'expired' && (
        <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-900">Your Premium subscription has expired</p>
              <p className="text-xs text-amber-800 mt-0.5">
                Your account automatically returned to the Free Plan while keeping all previously saved study materials safe.
              </p>
            </div>
          </div>
          {!pendingRequest && (
            <button
              type="button"
              onClick={() => startUpgradeFlow('premium_monthly')}
              className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 text-white text-xs font-semibold hover:from-blue-700 hover:to-violet-700 cursor-pointer"
            >
              {copy.upgradeToPremiumLabel}
            </button>
          )}
        </div>
      )}

      {subscription.tier === 'PREMIUM' &&
        subscription.daysRemaining !== null &&
        subscription.daysRemaining <= 3 && (
          <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <Clock className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-amber-900">
                  Subscription expires in {subscription.daysRemaining} day{subscription.daysRemaining === 1 ? '' : 's'}
                </p>
                <p className="text-xs text-amber-800 mt-0.5">
                  Expiry date: {formatDate(subscription.expiryDate)}. Submit a renewal payment anytime to keep Premium access uninterrupted.
                </p>
              </div>
            </div>
            {!pendingRequest && (
              <button
                type="button"
                onClick={() =>
                  startUpgradeFlow(
                    subscription.planId === 'premium_yearly' ? 'premium_yearly' : 'premium_monthly'
                  )
                }
                className="px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
              >
                Renew Now
              </button>
            )}
          </div>
        )}

      {/* Payment Pending Verification Page / Card */}
      {pendingRequest && (
        <section className="bg-white border border-violet-200 rounded-xl p-6 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-lg bg-violet-50 text-violet-700 flex items-center justify-center shrink-0">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  {copy.paymentPendingBanner}
                </h3>
                <p className="text-xs text-slate-600 mt-1 tabular-nums">
                  Reference: <strong className="font-mono text-slate-900">{pendingRequest.paymentReference}</strong> ·{' '}
                  {pendingRequest.planName} · {formatLkr(pendingRequest.amountLkr)} · Submitted{' '}
                  {formatDate(pendingRequest.submittedAt)}
                </p>
                <p className="text-xs text-slate-600 mt-1 font-medium">
                  {copy.paymentActivation24hNote}
                </p>
              </div>
            </div>

            {pendingRequest.hasReceipt && (
              <button
                type="button"
                onClick={() => handleOpenReceipt(pendingRequest)}
                disabled={previewLoading}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>View Uploaded Slip</span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* Active Paid Plan Confirmation & Quick Launch */}
      {subscription.tier === 'PREMIUM' && subscription.status === 'active' && (
        <section className="bg-gradient-to-r from-blue-50 via-violet-50 to-indigo-50 border border-violet-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-slate-900">
                {displayPlanName(subscription.planId, subscription.planName)} Active &amp; Ready to Use
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                Unlocked: {usage.summariesLimit} AI summaries, {usage.flashcardsLimit} flashcards, {usage.quizzesLimit} practice quizzes/month, unlimited saved notes, and the Advanced AI Tutor until {formatDate(subscription.expiryDate)}.
              </p>
            </div>
          </div>
          {onUsePlanFeature && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onUsePlanFeature('summarizer')}
                className="px-3 py-1.5 rounded-lg bg-white border border-violet-200 text-xs font-semibold text-violet-700 hover:bg-violet-50 cursor-pointer"
              >
                Use Summarizer
              </button>
              <button
                type="button"
                onClick={() => onUsePlanFeature('flashcards')}
                className="px-3 py-1.5 rounded-lg bg-white border border-violet-200 text-xs font-semibold text-violet-700 hover:bg-violet-50 cursor-pointer"
              >
                Create Flashcards
              </button>
              <button
                type="button"
                onClick={() => onUsePlanFeature('practice')}
                className="px-3 py-1.5 rounded-lg bg-white border border-violet-200 text-xs font-semibold text-violet-700 hover:bg-violet-50 cursor-pointer"
              >
                Start Quiz
              </button>
              <button
                type="button"
                onClick={() => onUsePlanFeature('assistant')}
                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 text-xs font-semibold text-white hover:from-blue-700 hover:to-violet-700 cursor-pointer"
              >
                Open Advanced AI Tutor
              </button>
            </div>
          )}
        </section>
      )}

      {/* Latest Rejected Notice */}
      {latestRejected && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-red-900">
                Previous payment ({latestRejected.paymentReference}) was rejected
              </p>
              <p className="text-xs text-red-800 mt-0.5">
                Reason: {latestRejected.rejectionReason || 'Verification failed'}. Your account remains on the Free Plan, and you can submit a new payment request.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              startUpgradeFlow(
                latestRejected.planId === 'premium_yearly' ? 'premium_yearly' : 'premium_monthly'
              )
            }
            className="px-3.5 py-2 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer"
          >
            Submit New Payment
          </button>
        </div>
      )}

      {/* Current Account Membership & Monthly Usage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <p className="text-xs font-medium text-slate-500 uppercase tracking-wider">
                {copy.currentPlanLabel}
              </p>
              <h2 className="font-display text-xl font-bold text-slate-900 mt-0.5">
                {displayPlanName(subscription.planId, subscription.planName)}
              </h2>
            </div>
            <span
              className={`text-xs font-bold uppercase tracking-wider ${
                subscription.tier === 'PREMIUM' ? 'text-violet-700' : 'text-blue-700'
              }`}
            >
              {subscription.tier} · {subscription.status}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <dt className="text-slate-500">Account Holder</dt>
              <dd className="font-semibold text-slate-900 mt-0.5 truncate">{user.name}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Payment Status</dt>
              <dd className="font-semibold text-slate-900 mt-0.5 capitalize">{subscription.paymentStatus}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Start Date</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">{formatDate(subscription.startDate)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Expiry Date</dt>
              <dd className="font-semibold text-slate-900 mt-0.5">
                {subscription.tier === 'PREMIUM' ? formatDate(subscription.expiryDate) : 'No expiry (Free)'}
              </dd>
            </div>
          </dl>

          {subscription.tier === 'PREMIUM' && (
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-600">
                {subscription.cancelAtPeriodEnd
                  ? `Renewal cancelled · Access ends ${formatDate(subscription.expiryDate)}`
                  : `${subscription.daysRemaining ?? 0} days remaining on active period`}
              </p>
              {!subscription.cancelAtPeriodEnd && (
                <button
                  type="button"
                  onClick={handleCancelRenewal}
                  disabled={cancellingRenewal}
                  className="text-xs font-medium text-slate-600 hover:text-red-700 underline underline-offset-2 cursor-pointer"
                >
                  {cancellingRenewal ? 'Updating...' : copy.cancelRenewalLabel}
                </button>
              )}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Monthly Plan Usage ({usage.periodYm})
            </h3>
            <span className="text-xs text-slate-500">Enforced on server</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {usageMeters.map((m) => {
              const isUnlimited = m.limit === -1;
              const pct = isUnlimited ? 100 : Math.min(100, Math.round((m.used / Math.max(1, m.limit)) * 100));
              const isNearLimit = !isUnlimited && m.used >= m.limit;
              return (
                <div key={m.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">{m.label}</span>
                    <span className={`font-mono font-semibold tabular-nums ${isNearLimit ? 'text-amber-700' : 'text-slate-900'}`}>
                      {isUnlimited ? `${m.used} · Unlimited` : `${m.used} / ${m.limit}`}
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        isUnlimited
                          ? 'bg-violet-600'
                          : isNearLimit
                            ? 'bg-amber-500'
                            : 'bg-blue-600'
                      }`}
                      style={{ width: `${isUnlimited ? 18 : Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Pricing Cards (Free Rs. 0/mo, Premium Rs. 500/mo, Premium Yearly Rs. 5,000/yr) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Choose Your StudyMate AI Plan
            </h2>
            <p className="text-xs text-slate-600">
              All membership prices are in Sri Lankan Rupees (LKR). Students worldwide are welcome.
            </p>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-900 flex items-center gap-2">
            <Clock className="w-4 h-4 text-blue-600 shrink-0" />
            <span>{copy.paymentActivation24hNote}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
          {plans.map((plan) => {
            const isCurrent = subscription.planId === plan.id && subscription.status === 'active';
            const isYearly = plan.id === 'premium_yearly';
            const isMonthly = plan.id === 'premium_monthly';
            const isSelectedForPayment = selectedUpgradePlan === plan.id;

            return (
              <div
                key={plan.id}
                className={`bg-white rounded-2xl p-6 flex flex-col justify-between transition-all ${
                  isMonthly
                    ? 'border-2 border-blue-600 shadow-sm'
                    : isYearly
                      ? 'border-2 border-violet-600 shadow-sm'
                      : 'border border-slate-200'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-violet-700">
                        {plan.tier}
                        {isYearly ? ' · Save Rs. 1,000' : isMonthly ? ' · Most Popular' : ''}
                      </p>
                      <h3 className="font-display text-xl font-bold text-slate-900 mt-1">
                        {displayPlanName(plan.id, plan.name)}
                      </h3>
                    </div>
                  </div>

                  <div className="flex items-baseline gap-1.5 border-b border-slate-100 pb-4">
                    <span className="font-mono text-3xl font-bold text-slate-900 tabular-nums">
                      Rs. {plan.priceLkr.toLocaleString('en-LK')}
                    </span>
                    <span className="text-sm text-slate-500">
                      /{plan.billingCycle === 'yearly' ? 'year' : 'month'}
                    </span>
                  </div>

                  <ul className="space-y-2.5 text-sm text-slate-700">
                    {plan.features.map((feat, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            plan.tier === 'PREMIUM' ? 'text-violet-600' : 'text-blue-600'
                          }`}
                        />
                        <span className="text-xs sm:text-sm leading-snug">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-6">
                  {plan.id === 'free' ? (
                    <div className="w-full py-2.5 px-4 rounded-lg border border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-600">
                      {isCurrent ? 'Active Free Membership' : 'Default Starter Tier'}
                    </div>
                  ) : pendingRequest ? (
                    <div className="w-full py-2.5 px-4 rounded-lg border border-violet-200 bg-violet-50 text-center text-xs font-semibold text-violet-700">
                      Payment Pending Verification
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startUpgradeFlow(plan.id as 'premium_monthly' | 'premium_yearly')}
                      className={`w-full py-2.5 px-4 rounded-lg text-sm font-semibold text-white transition-all flex items-center justify-center gap-2 cursor-pointer ${
                        isYearly
                          ? 'bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-700 hover:to-blue-700'
                          : 'bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700'
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>
                        {isSelectedForPayment
                          ? 'Selected Below'
                          : isCurrent
                            ? `Renew ${plan.name}`
                            : `${copy.upgradeToPremiumLabel} (${formatLkr(plan.priceLkr)})`}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Payment Proof Submission Form */}
      {selectedUpgradePlan && !pendingRequest && (
        <section className="bg-white border-2 border-blue-200 rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Submit Upgrade Payment —{' '}
                  {selectedUpgradePlan === 'premium_yearly'
                    ? `${copy.premiumYearlyName} (Rs. 5,000/year)`
                    : `${copy.premiumMonthlyName} (Rs. 500/month)`}
                </h3>
                <p className="text-xs text-slate-600">
                  Submit your payment details and receipt proof for administrator verification.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedUpgradePlan(null)}
              className="text-xs font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Close
            </button>
          </div>

          <form onSubmit={handlePaymentSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Selected Plan</label>
                <select
                  value={selectedUpgradePlan}
                  onChange={(e) => {
                    const nextPlan = e.target.value as 'premium_monthly' | 'premium_yearly';
                    setSelectedUpgradePlan(nextPlan);
                    setAmountLkr(nextPlan === 'premium_yearly' ? 5000 : 500);
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                >
                  <option value="premium_monthly">Premium Monthly (Rs. 500)</option>
                  <option value="premium_yearly">Premium Yearly (Rs. 5,000)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Amount Paid (LKR)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={amountLkr}
                  onChange={(e) => setAmountLkr(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">Payment Reference</label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyReference}
                      className="text-[11px] font-medium text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
                    >
                      {copiedRef ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedRef ? 'Copied' : 'Copy'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRefreshRef}
                      className="text-[11px] font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>New Ref</span>
                    </button>
                  </div>
                </div>
                <input
                  type="text"
                  required
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value.toUpperCase())}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Upload Bank Slip / Payment Receipt (PNG, JPG, WEBP, PDF)
              </label>
              <label className="flex items-center justify-between gap-3 px-4 py-2.5 border border-dashed border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer text-xs text-slate-700">
                <span className="flex items-center gap-2 truncate">
                  <Upload className="w-4 h-4 text-blue-600 shrink-0" />
                  <span className="truncate">
                    {receiptFile
                      ? receiptFile.name
                      : 'Choose bank slip image or PDF receipt (visible to admin)'}
                  </span>
                </span>
                <span className="font-semibold text-blue-700 shrink-0">Browse</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Transaction Proof / Reference Note
              </label>
              <textarea
                rows={2}
                value={transactionNote}
                onChange={(e) => setTransactionNote(e.target.value)}
                placeholder="Enter transaction reference ID or payment proof note"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-xs text-slate-600 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                <span>{copy.paymentActivation24hNote}</span>
              </p>
              <button
                type="submit"
                disabled={submittingPayment}
                className="px-5 py-2.5 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2 cursor-pointer"
              >
                {submittingPayment ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CreditCard className="w-4 h-4" />
                )}
                <span>{copy.submitPaymentLabel}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Notifications & Payment / Subscription History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-violet-600" />
              <span>{copy.notificationsTitle}</span>
            </h3>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
              >
                Mark all read ({unreadCount})
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">No notifications yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
              {notifications.map((n) => (
                <div key={n.id} className="py-3.5 first:pt-1 last:pb-1 space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className={`text-sm font-semibold ${n.isRead ? 'text-slate-700' : 'text-slate-900'}`}>
                      {!n.isRead && <span className="text-blue-600 mr-1.5">●</span>}
                      {n.title}
                    </p>
                    <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                      {formatDate(n.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{n.message}</p>
                  {!n.isRead && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleMarkRead(n.id)}
                        className="text-[11px] font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                      >
                        Mark read
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <FileText className="w-4 h-4 text-blue-600" />
              <span>{copy.paymentHistoryTitle}</span>
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">
              {paymentRequests.length} submissions · {paymentHistory.length} events
            </span>
          </div>

          {paymentRequests.length === 0 && paymentHistory.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              No payment submissions yet. You are currently studying on the Free Plan.
            </p>
          ) : (
            <div className="space-y-4">
              {paymentRequests.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3 font-medium">Reference</th>
                        <th className="py-2 pr-3 font-medium">Plan</th>
                        <th className="py-2 pr-3 font-medium">Amount</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 pr-3 font-medium">Submitted</th>
                        <th className="py-2 font-medium text-right">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {paymentRequests.map((req) => (
                        <tr key={req.id}>
                          <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900">
                            {req.paymentReference}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-700">{req.planName}</td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-900">
                            {formatLkr(req.amountLkr)}
                          </td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`font-semibold ${
                                req.status === 'APPROVED'
                                  ? 'text-emerald-700'
                                  : req.status === 'REJECTED'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {req.status}
                            </span>
                            {req.rejectionReason && (
                              <p className="text-[11px] text-red-700 mt-0.5">{req.rejectionReason}</p>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-500 tabular-nums">
                            {formatDate(req.submittedAt)}
                          </td>
                          <td className="py-2.5 text-right">
                            {req.hasReceipt ? (
                              <button
                                type="button"
                                onClick={() => handleOpenReceipt(req)}
                                className="text-blue-600 hover:text-blue-700 font-medium cursor-pointer"
                              >
                                View
                              </button>
                            ) : (
                              <span className="text-slate-400">Note only</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {paymentHistory.length > 0 && (
                <div className="pt-2 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-700 mb-2 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-slate-500" />
                    <span>Activity Ledger</span>
                  </p>
                  <div className="divide-y divide-slate-100 max-h-48 overflow-y-auto">
                    {paymentHistory.map((h) => (
                      <div key={h.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-800">
                            {h.eventType} · {h.status}
                            {h.amountLkr > 0 ? ` · ${formatLkr(h.amountLkr)}` : ''}
                          </p>
                          <p className="text-slate-500">{h.notes}</p>
                        </div>
                        <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                          {formatDate(h.createdAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Receipt Preview Modal */}
      {previewUrl && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="font-display text-sm font-semibold text-slate-900">
                Uploaded Payment Receipt
              </h4>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[70vh] overflow-auto flex items-center justify-center bg-slate-50 rounded-xl p-3">
              {previewMime === 'application/pdf' ? (
                <iframe
                  src={previewUrl}
                  title="Payment Receipt PDF"
                  className="w-full h-[60vh] rounded-lg border border-slate-200"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt="Uploaded payment slip"
                  className="max-h-[62vh] object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
