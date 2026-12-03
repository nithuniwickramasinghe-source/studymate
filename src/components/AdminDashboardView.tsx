import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Phone,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCog,
  UserX,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  adminDeleteStudent,
  adminSetStudentAccountStatus,
  adminUpdateStudentProfile,
  approvePaymentRequest,
  bootstrapFirstAdmin,
  fetchAdminAuditLogs,
  fetchAdminMe,
  fetchAdminNotifications,
  fetchAdminOverview,
  fetchAdminPayments,
  fetchAdminStatus,
  fetchAdminUserDetails,
  fetchAdminUsers,
  fetchReceiptBlobUrl,
  getAdminToken,
  loginAdmin,
  logoutAdmin,
  markAdminNotificationRead,
  markAllAdminNotificationsRead,
  rejectPaymentRequest,
  simulateAdminUserExpiry,
  updateAdminUserSubscription,
} from '../api';
import { LANGUAGE_OPTIONS } from '../i18n';
import type {
  AccountStatus,
  AdminAuditLogRow,
  AdminNotificationItem,
  AdminOverviewStats,
  AdminProfile,
  AdminStudentRow,
  PaymentHistoryEntry,
  PaymentRequestItem,
  StudentActivityLogRow,
  StudentSubscriptionState,
  StudyLanguage,
  UserProfile,
} from '../types';

interface AdminDashboardViewProps {
  onBackToApp: () => void;
  initialTab?: 'overview' | 'students';
}

type AdminTab = 'overview' | 'payments' | 'users' | 'audit';
type PaymentFilter = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';
type UserScopeFilter = 'all' | 'active' | 'ever';
type PlanFilter = 'ALL' | 'FREE' | 'PREMIUM';
type AccountStatusFilter = 'ALL' | AccountStatus;
type StudentSortOrder = 'reg_desc' | 'reg_asc' | 'last_login';

interface SelectedUserDetailsState {
  user: UserProfile & {
    phone?: string;
    accountStatus?: AccountStatus;
    isSignedIn?: boolean;
    hasSignedIn?: boolean;
    lastSignInAt?: string | null;
    signInCount?: number;
    dailyStudyGoalMinutes?: number;
    todayStudyMinutes?: number;
    completedQuizzesCount?: number;
    averageQuizScorePercent?: number;
  };
  subscription: StudentSubscriptionState['subscription'];
  usage: StudentSubscriptionState['usage'];
  paymentRequests: PaymentRequestItem[];
  paymentHistory: PaymentHistoryEntry[];
  activityLogs: StudentActivityLogRow[];
  auditLogs: AdminAuditLogRow[];
}

function formatPlanDisplay(tier: 'FREE' | 'PREMIUM', planName?: string | null): string {
  if (tier === 'FREE') {
    return 'Free';
  }
  return planName || 'Premium Plan';
}

function getAccountStatusBadgeClass(status: AccountStatus): string {
  if (status === 'suspended') return 'bg-red-50 text-red-700 border-red-200';
  if (status === 'pending') return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-emerald-50 text-emerald-700 border-emerald-200';
}

interface FrozenAdminSnapshot {
  token: string;
  admin: AdminProfile;
  overview: AdminOverviewStats | null;
  allPayments: PaymentRequestItem[];
  allUsers: AdminStudentRow[];
  auditLogs: AdminAuditLogRow[];
  adminNotifications: AdminNotificationItem[];
  detailsCache: Record<string, SelectedUserDetailsState>;
  slipUrls: Record<string, string>;
}

let frozenAdminSnapshot: FrozenAdminSnapshot | null = null;

function clearFrozenAdminSnapshot(): void {
  if (frozenAdminSnapshot) {
    for (const url of Object.values(frozenAdminSnapshot.slipUrls)) {
      URL.revokeObjectURL(url);
    }
    frozenAdminSnapshot = null;
  }
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  onBackToApp,
  initialTab = 'overview',
}) => {
  const initialToken = getAdminToken();
  const initialFrozen =
    initialToken && frozenAdminSnapshot && frozenAdminSnapshot.token === initialToken
      ? frozenAdminSnapshot
      : null;

  const [admin, setAdmin] = useState<AdminProfile | null>(initialFrozen?.admin ?? null);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(!initialFrozen);

  // Admin confirmation auth state
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Frozen Admin Portal state (never refreshes automatically or on navigation)
  const [activeTab, setActiveTab] = useState<AdminTab>(
    initialTab === 'students' ? 'users' : 'overview'
  );
  const [overview, setOverview] = useState<AdminOverviewStats | null>(initialFrozen?.overview ?? null);
  const [allPayments, setAllPayments] = useState<PaymentRequestItem[]>(initialFrozen?.allPayments ?? []);
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('PENDING');
  const [allUsers, setAllUsers] = useState<AdminStudentRow[]>(initialFrozen?.allUsers ?? []);
  const [showLiveRoster, setShowLiveRoster] = useState(true);
  const [userSearch, setUserSearch] = useState('');
  const [userScopeFilter, setUserScopeFilter] = useState<UserScopeFilter>('all');
  const [planFilter, setPlanFilter] = useState<PlanFilter>('ALL');
  const [accountStatusFilter, setAccountStatusFilter] = useState<AccountStatusFilter>('ALL');
  const [studentSortOrder, setStudentSortOrder] = useState<StudentSortOrder>('reg_desc');
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRow[]>(initialFrozen?.auditLogs ?? []);
  const [adminNotifications, setAdminNotifications] = useState<AdminNotificationItem[]>(
    initialFrozen?.adminNotifications ?? []
  );
  const [loadingData, setLoadingData] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  // Reject reason modal
  const [rejectTarget, setRejectTarget] = useState<PaymentRequestItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [processingPaymentId, setProcessingPaymentId] = useState<string | null>(null);

  // User details modal + session cache + student management state
  const [detailsCache, setDetailsCache] = useState<Record<string, SelectedUserDetailsState>>(
    initialFrozen?.detailsCache ?? {}
  );
  const [selectedUserDetails, setSelectedUserDetails] = useState<SelectedUserDetailsState | null>(null);
  const [manageNote, setManageNote] = useState('Verified subscription update');
  const [extendDays, setExtendDays] = useState(30);
  const [updatingUserSub, setUpdatingUserSub] = useState(false);

  // Student profile edit & lifecycle controls inside details modal
  const [editStudentName, setEditStudentName] = useState('');
  const [editStudentPhone, setEditStudentPhone] = useState('');
  const [editStudentLang, setEditStudentLang] = useState<StudyLanguage>('en');
  const [statusReason, setStatusReason] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [savingStudentAction, setSavingStudentAction] = useState(false);

  // Bank slip blob preview cache + active modal preview
  const [slipUrls, setSlipUrls] = useState<Record<string, string>>(initialFrozen?.slipUrls ?? {});
  const slipUrlsRef = useRef<Record<string, string>>(initialFrozen?.slipUrls ?? {});
  const slipRequestedRef = useRef<Set<string>>(new Set(Object.keys(initialFrozen?.slipUrls ?? {})));
  const [previewPayment, setPreviewPayment] = useState<PaymentRequestItem | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    const token = getAdminToken();
    if (!token) {
      clearFrozenAdminSnapshot();
    }
    if (token && frozenAdminSnapshot && frozenAdminSnapshot.token === token) {
      setCheckingStatus(false);
      return;
    }

    const check = async () => {
      setCheckingStatus(true);
      try {
        const status = await fetchAdminStatus();
        setNeedsBootstrap(status.needsBootstrap);
        if (getAdminToken()) {
          const restoredAdmin = await fetchAdminMe().catch(() => null);
          if (restoredAdmin) {
            setAdmin(restoredAdmin);
          }
        }
      } catch {
        // ignore
      } finally {
        setCheckingStatus(false);
      }
    };
    void check();
  }, []);

  // Keep frozen session snapshot synced when in-place admin updates occur
  useEffect(() => {
    const token = getAdminToken();
    if (admin && token && overview !== null) {
      frozenAdminSnapshot = {
        token,
        admin,
        overview,
        allPayments,
        allUsers,
        auditLogs,
        adminNotifications,
        detailsCache,
        slipUrls,
      };
    }
  }, [admin, overview, allPayments, allUsers, auditLogs, adminNotifications, detailsCache, slipUrls]);

  const ensureSlipLoaded = useCallback(async (payment: PaymentRequestItem) => {
    if (!payment.hasReceipt) return null;
    if (slipUrlsRef.current[payment.id]) {
      return slipUrlsRef.current[payment.id];
    }
    if (slipRequestedRef.current.has(payment.id)) {
      return null;
    }
    slipRequestedRef.current.add(payment.id);
    try {
      const url = await fetchReceiptBlobUrl(payment.id, true);
      slipUrlsRef.current = { ...slipUrlsRef.current, [payment.id]: url };
      setSlipUrls((prev) => ({ ...prev, [payment.id]: url }));
      return url;
    } catch {
      slipRequestedRef.current.delete(payment.id);
      return null;
    }
  }, []);

  const loadInitialAdminData = useCallback(async (currentAdmin: AdminProfile) => {
    const token = getAdminToken();
    if (!token) return;
    if (frozenAdminSnapshot && frozenAdminSnapshot.token === token && frozenAdminSnapshot.overview) {
      return;
    }

    setLoadingData(true);
    setActionError(null);
    try {
      const [ov, payList, userList, logs, notifPayload] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminPayments('ALL'),
        fetchAdminUsers('', false, 'all'),
        fetchAdminAuditLogs(),
        fetchAdminNotifications(),
      ]);
      setDetailsCache({});
      setSelectedUserDetails(null);
      setOverview(ov);
      setAllPayments(payList);
      setAllUsers(userList);
      setAuditLogs(logs);
      setAdminNotifications(notifPayload.notifications);
      frozenAdminSnapshot = {
        token,
        admin: currentAdmin,
        overview: ov,
        allPayments: payList,
        allUsers: userList,
        auditLogs: logs,
        adminNotifications: notifPayload.notifications,
        detailsCache: {},
        slipUrls: slipUrlsRef.current,
      };

      // Preload bank slip thumbnails for uploaded slips so they are immediately visible
      for (const p of payList) {
        if (p.hasReceipt && (p.status === 'PENDING' || p.receiptMimeType?.startsWith('image/'))) {
          void ensureSlipLoaded(p);
        }
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load administrator data.');
    } finally {
      setLoadingData(false);
    }
  }, [ensureSlipLoaded]);

  // Load admin portal data ONCE on initial admin login (never refreshes again)
  const adminId = admin?.id ?? null;
  useEffect(() => {
    if (admin && adminId) {
      void loadInitialAdminData(admin);
    }
  }, [admin, adminId, loadInitialAdminData]);

  // Derived in-memory lists (zero network requests on filter/search/tab switches)
  const signedInRoster = useMemo(
    () => allUsers.filter((u) => u.hasSignedIn),
    [allUsers]
  );

  const unreadAdminNotifications = useMemo(
    () => adminNotifications.filter((n) => !n.isRead).length,
    [adminNotifications]
  );

  const pendingPaymentsList = useMemo(
    () => allPayments.filter((p) => p.status === 'PENDING'),
    [allPayments]
  );

  const filteredPayments = useMemo(() => {
    if (paymentFilter === 'ALL') return allPayments;
    return allPayments.filter((p) => p.status === paymentFilter);
  }, [allPayments, paymentFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = allUsers.filter((u) => {
      if (userScopeFilter === 'active' && !u.isSignedIn) return false;
      if (userScopeFilter === 'ever' && !u.hasSignedIn) return false;
      if (planFilter !== 'ALL' && u.tier !== planFilter) return false;
      if (accountStatusFilter !== 'ALL' && u.accountStatus !== accountStatusFilter) return false;
      if (q) {
        return (
          u.name.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.id.toLowerCase().includes(q) ||
          (u.phone && u.phone.toLowerCase().includes(q))
        );
      }
      return true;
    });

    const sorted = [...list];
    if (studentSortOrder === 'reg_asc') {
      sorted.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    } else if (studentSortOrder === 'last_login') {
      sorted.sort((a, b) => {
        const aTime = a.lastSignInAt ? new Date(a.lastSignInAt).getTime() : 0;
        const bTime = b.lastSignInAt ? new Date(b.lastSignInAt).getTime() : 0;
        return bTime - aTime;
      });
    } else {
      sorted.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    return sorted;
  }, [
    allUsers,
    userScopeFilter,
    planFilter,
    accountStatusFilter,
    studentSortOrder,
    userSearch,
  ]);

  const latestSlipByUserId = useMemo(() => {
    const map = new Map<string, PaymentRequestItem>();
    for (const p of allPayments) {
      if (!p.hasReceipt) continue;
      const existing = map.get(p.userId);
      if (!existing || (existing.status !== 'PENDING' && p.status === 'PENDING')) {
        map.set(p.userId, p);
      }
    }
    return map;
  }, [allPayments]);

  const pendingPaymentByUserId = useMemo(() => {
    const map = new Map<string, PaymentRequestItem>();
    for (const p of allPayments) {
      if (p.status === 'PENDING' && !map.has(p.userId)) {
        map.set(p.userId, p);
      }
    }
    return map;
  }, [allPayments]);

  const handleBootstrapOrLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const normalizedEmail = authEmail.trim().toLowerCase();
      if (needsBootstrap) {
        const res = await bootstrapFirstAdmin({
          email: normalizedEmail,
          password: authPassword,
        });
        setAdmin(res.admin);
        setNeedsBootstrap(false);
      } else {
        const res = await loginAdmin({
          email: normalizedEmail,
          password: authPassword,
        });
        setAdmin(res.admin);
      }
      setAuthPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Administrator authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleAdminLogout = async () => {
    await logoutAdmin();
    clearFrozenAdminSnapshot();
    for (const url of Object.values(slipUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }
    slipUrlsRef.current = {};
    slipRequestedRef.current = new Set();
    setSlipUrls({});
    setPreviewUrl(null);
    setPreviewPayment(null);
    setAdmin(null);
    setOverview(null);
    setAllPayments([]);
    setAllUsers([]);
    setAuditLogs([]);
    setAdminNotifications([]);
    setDetailsCache({});
    setSelectedUserDetails(null);
  };

  const handleMarkAdminNotificationRead = async (id: string) => {
    try {
      await markAdminNotificationRead(id);
      setAdminNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
      );
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              unreadAdminNotifications: Math.max(0, (prev.unreadAdminNotifications ?? 1) - 1),
            }
          : prev
      );
    } catch {
      // non-blocking
    }
  };

  const handleMarkAllAdminNotificationsRead = async () => {
    try {
      await markAllAdminNotificationsRead();
      setAdminNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setOverview((prev) => (prev ? { ...prev, unreadAdminNotifications: 0 } : prev));
    } catch {
      // non-blocking
    }
  };

  const recomputePlanCountsInPlace = useCallback(
    (updatedUsers: AdminStudentRow[], prevOverview: AdminOverviewStats | null): AdminOverviewStats | null => {
      if (!prevOverview) return prevOverview;
      let totalFreeUsers = 0;
      let totalPremiumUsers = 0;
      let activeSubscriptions = 0;
      let expiredSubscriptions = 0;
      let freeSignedIn = 0;
      let monthlySignedIn = 0;
      let yearlySignedIn = 0;

      for (const u of updatedUsers) {
        if (u.tier === 'PREMIUM') totalPremiumUsers += 1;
        else totalFreeUsers += 1;
        if (u.subscriptionStatus === 'active') activeSubscriptions += 1;
        if (u.subscriptionStatus === 'expired') expiredSubscriptions += 1;
        if (u.isSignedIn) {
          if (u.planId === 'premium_monthly') monthlySignedIn += 1;
          else if (u.planId === 'premium_yearly') yearlySignedIn += 1;
          else freeSignedIn += 1;
        }
      }

      return {
        ...prevOverview,
        totalFreeUsers,
        totalPremiumUsers,
        activeSubscriptions,
        expiredSubscriptions,
        signedInPlanBreakdown: {
          free: freeSignedIn,
          premiumMonthly: monthlySignedIn,
          premiumYearly: yearlySignedIn,
        },
      };
    },
    []
  );

  const handleApprove = async (payment: PaymentRequestItem) => {
    setProcessingPaymentId(payment.id);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await approvePaymentRequest(payment.id);

      // Update payments list in-place
      setAllPayments((prev) =>
        prev.map((item) =>
          item.id === payment.id
            ? {
                ...item,
                status: 'APPROVED',
                rejectionReason: null,
                reviewedByAdminEmail: res.payment.reviewedByAdminEmail,
                reviewedAt: res.payment.reviewedAt,
              }
            : item
        )
      );

      // Update student subscription in-place
      const updatedUsersSnapshot = allUsers.map((u) =>
        u.id === res.subscription.userId
          ? {
              ...u,
              planId: res.subscription.planId,
              planName: res.subscription.planName,
              tier: 'PREMIUM' as const,
              subscriptionStatus: 'active',
              paymentStatus: 'approved',
              startDate: res.subscription.startDate,
              expiryDate: res.subscription.expiryDate,
              cancelAtPeriodEnd: false,
            }
          : u
      );
      setAllUsers(updatedUsersSnapshot);

      // Update overview stats in-place
      setOverview((prev) => {
        const synced = recomputePlanCountsInPlace(updatedUsersSnapshot, prev);
        if (!synced) return synced;
        const nowYm = new Date().toISOString().slice(0, 7);
        const paymentMonth = res.payment.reviewedAt.slice(0, 7);
        return {
          ...synced,
          pendingPayments: Math.max(0, synced.pendingPayments - 1),
          approvedPayments: synced.approvedPayments + 1,
          monthlyRevenueLkr:
            synced.monthlyRevenueLkr + (paymentMonth === nowYm ? res.payment.amountLkr : 0),
          totalRevenueLkr: synced.totalRevenueLkr + res.payment.amountLkr,
        };
      });

      // Mark matching notification read in-place
      setAdminNotifications((prev) =>
        prev.map((n) => (n.paymentRequestId === payment.id ? { ...n, isRead: true } : n))
      );

      // Update cached/open user details in-place
      const patchUserDetails = (curr: SelectedUserDetailsState): SelectedUserDetailsState => ({
        ...curr,
        subscription: {
          ...curr.subscription,
          planId: res.subscription.planId,
          planName: res.subscription.planName,
          tier: 'PREMIUM',
          status: 'active',
          paymentStatus: 'approved',
          startDate: res.subscription.startDate,
          expiryDate: res.subscription.expiryDate,
          cancelAtPeriodEnd: false,
        },
        paymentRequests: curr.paymentRequests.map((pr) =>
          pr.id === payment.id
            ? {
                ...pr,
                status: 'APPROVED',
                rejectionReason: null,
                reviewedByAdminEmail: res.payment.reviewedByAdminEmail,
                reviewedAt: res.payment.reviewedAt,
              }
            : pr
        ),
        paymentHistory: [
          {
            id: `local-${Date.now()}`,
            userId: res.subscription.userId,
            paymentRequestId: payment.id,
            planId: res.subscription.planId,
            amountLkr: res.payment.amountLkr,
            paymentReference: payment.paymentReference,
            eventType: 'APPROVED',
            status: 'APPROVED',
            notes: `Verified and approved by ${res.payment.reviewedByAdminEmail}. ${res.subscription.planName} active until ${res.expiryDate.slice(0, 10)}.`,
            createdAt: res.payment.reviewedAt,
          },
          ...curr.paymentHistory,
        ],
      });

      setDetailsCache((prev) =>
        prev[res.subscription.userId]
          ? { ...prev, [res.subscription.userId]: patchUserDetails(prev[res.subscription.userId]) }
          : prev
      );
      setSelectedUserDetails((prev) =>
        prev && prev.user.id === res.subscription.userId ? patchUserDetails(prev) : prev
      );

      // Update preview modal if open for this payment
      setPreviewPayment((prev) =>
        prev && prev.id === payment.id
          ? {
              ...prev,
              status: 'APPROVED',
              reviewedByAdminEmail: res.payment.reviewedByAdminEmail,
              reviewedAt: res.payment.reviewedAt,
            }
          : prev
      );

      // Prepend audit log in-place
      setAuditLogs((prev) => [
        {
          id: `audit-${Date.now()}`,
          adminId: admin?.id ?? 'admin',
          adminEmail: res.payment.reviewedByAdminEmail,
          actionType: 'APPROVE_PAYMENT',
          targetUserId: res.subscription.userId,
          targetUserEmail: payment.email,
          targetPaymentRequestId: payment.id,
          details: {
            planId: res.subscription.planId,
            planName: res.subscription.planName,
            amountLkr: res.payment.amountLkr,
            paymentReference: payment.paymentReference,
            expiryDate: res.expiryDate,
          },
          createdAt: res.payment.reviewedAt,
        },
        ...prev,
      ]);

      setActionNotice(
        `Approved bank slip ${payment.paymentReference} for ${payment.email}. Granted ${res.subscription.planName} until ${new Date(res.expiryDate).toLocaleDateString('en-LK')}.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to approve payment.');
    } finally {
      setProcessingPaymentId(null);
    }
  };

  const handleRejectConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget) return;
    const target = rejectTarget;
    setProcessingPaymentId(target.id);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await rejectPaymentRequest(target.id, rejectReason.trim());

      setAllPayments((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? {
                ...item,
                status: 'REJECTED',
                rejectionReason: res.payment.rejectionReason,
                reviewedByAdminEmail: res.payment.reviewedByAdminEmail,
                reviewedAt: res.payment.reviewedAt,
              }
            : item
        )
      );

      setAllUsers((prev) =>
        prev.map((u) =>
          u.id === target.userId ? { ...u, paymentStatus: 'rejected' } : u
        )
      );

      setOverview((prev) =>
        prev
          ? {
              ...prev,
              pendingPayments: Math.max(0, prev.pendingPayments - 1),
              rejectedPayments: prev.rejectedPayments + 1,
            }
          : prev
      );

      setAdminNotifications((prev) =>
        prev.map((n) => (n.paymentRequestId === target.id ? { ...n, isRead: true } : n))
      );

      const patchRejected = (curr: SelectedUserDetailsState): SelectedUserDetailsState => ({
        ...curr,
        subscription: { ...curr.subscription, paymentStatus: 'rejected' },
        paymentRequests: curr.paymentRequests.map((pr) =>
          pr.id === target.id
            ? {
                ...pr,
                status: 'REJECTED',
                rejectionReason: res.payment.rejectionReason,
                reviewedByAdminEmail: res.payment.reviewedByAdminEmail,
                reviewedAt: res.payment.reviewedAt,
              }
            : pr
        ),
        paymentHistory: [
          {
            id: `local-${Date.now()}`,
            userId: target.userId,
            paymentRequestId: target.id,
            planId: target.planId,
            amountLkr: target.amountLkr,
            paymentReference: target.paymentReference,
            eventType: 'REJECTED',
            status: 'REJECTED',
            notes: `Rejected by ${res.payment.reviewedByAdminEmail}: ${res.payment.rejectionReason}`,
            createdAt: res.payment.reviewedAt,
          },
          ...curr.paymentHistory,
        ],
      });

      setDetailsCache((prev) =>
        prev[target.userId] ? { ...prev, [target.userId]: patchRejected(prev[target.userId]) } : prev
      );
      setSelectedUserDetails((prev) =>
        prev && prev.user.id === target.userId ? patchRejected(prev) : prev
      );
      setPreviewPayment((prev) =>
        prev && prev.id === target.id
          ? {
              ...prev,
              status: 'REJECTED',
              rejectionReason: res.payment.rejectionReason,
              reviewedByAdminEmail: res.payment.reviewedByAdminEmail,
              reviewedAt: res.payment.reviewedAt,
            }
          : prev
      );

      setAuditLogs((prev) => [
        {
          id: `audit-${Date.now()}`,
          adminId: admin?.id ?? 'admin',
          adminEmail: res.payment.reviewedByAdminEmail,
          actionType: 'REJECT_PAYMENT',
          targetUserId: target.userId,
          targetUserEmail: target.email,
          targetPaymentRequestId: target.id,
          details: {
            planId: target.planId,
            paymentReference: target.paymentReference,
            reason: res.payment.rejectionReason,
          },
          createdAt: res.payment.reviewedAt,
        },
        ...prev,
      ]);

      setActionNotice(`Rejected ${target.paymentReference}. Student remains on the Free Plan.`);
      setRejectTarget(null);
      setRejectReason('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to reject payment.');
    } finally {
      setProcessingPaymentId(null);
    }
  };

  const handleViewReceipt = async (p: PaymentRequestItem) => {
    setActionError(null);
    try {
      const url = (await ensureSlipLoaded(p)) || (await fetchReceiptBlobUrl(p.id, true));
      setPreviewPayment(p);
      setPreviewUrl(url);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not load uploaded bank slip.');
    }
  };

  const handleSearchUsers = (e: React.FormEvent) => {
    e.preventDefault();
    // In-memory filtering only; never refreshes data during the month
  };

  const populateModalEditors = (details: SelectedUserDetailsState) => {
    setEditStudentName(details.user.name);
    setEditStudentPhone(details.user.phone || '');
    setEditStudentLang(details.user.preferredLanguage);
    setStatusReason('');
    setDeleteReason('');
    setConfirmDeleteOpen(false);
  };

  const openUserDetails = async (userId: string) => {
    setActionError(null);
    const cached = detailsCache[userId];
    if (cached) {
      setSelectedUserDetails(cached);
      populateModalEditors(cached);
      for (const p of cached.paymentRequests) {
        if (p.hasReceipt) void ensureSlipLoaded(p);
      }
      return;
    }
    try {
      const details = await fetchAdminUserDetails(userId);
      setDetailsCache((prev) => ({ ...prev, [userId]: details }));
      setSelectedUserDetails(details);
      populateModalEditors(details);
      for (const p of details.paymentRequests) {
        if (p.hasReceipt) void ensureSlipLoaded(p);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load user details.');
    }
  };

  const applySubscriptionStateInPlace = (
    userId: string,
    userEmail: string,
    nextState: StudentSubscriptionState,
    actionLabel: string
  ) => {
    const updatedUsersSnapshot = allUsers.map((u) =>
      u.id === userId
        ? {
            ...u,
            planId: nextState.subscription.planId,
            planName: nextState.subscription.planName,
            tier: nextState.subscription.tier,
            subscriptionStatus: nextState.subscription.status,
            paymentStatus: nextState.subscription.paymentStatus,
            startDate: nextState.subscription.startDate,
            expiryDate: nextState.subscription.expiryDate,
            cancelAtPeriodEnd: nextState.subscription.cancelAtPeriodEnd,
          }
        : u
    );
    setAllUsers(updatedUsersSnapshot);
    setOverview((prev) => recomputePlanCountsInPlace(updatedUsersSnapshot, prev));

    const nowIso = new Date().toISOString();
    const patchDetails = (curr: SelectedUserDetailsState): SelectedUserDetailsState => ({
      ...curr,
      subscription: nextState.subscription,
      usage: nextState.usage,
      paymentHistory: [
        {
          id: `local-${Date.now()}`,
          userId,
          paymentRequestId: null,
          planId: nextState.subscription.planId,
          amountLkr: 0,
          paymentReference: null,
          eventType: actionLabel,
          status: nextState.subscription.tier === 'PREMIUM' ? 'ACTIVE' : 'FREE',
          notes: manageNote.trim() || `${actionLabel} by administrator`,
          createdAt: nowIso,
        },
        ...curr.paymentHistory,
      ],
      auditLogs: [
        {
          id: `audit-${Date.now()}`,
          adminId: admin?.id ?? 'admin',
          adminEmail: admin?.email ?? 'admin',
          actionType: actionLabel,
          targetUserId: userId,
          targetPaymentRequestId: null,
          details: {
            planId: nextState.subscription.planId,
            tier: nextState.subscription.tier,
            expiryDate: nextState.subscription.expiryDate,
          },
          createdAt: nowIso,
        },
        ...curr.auditLogs,
      ],
    });

    setDetailsCache((prev) =>
      prev[userId] ? { ...prev, [userId]: patchDetails(prev[userId]) } : prev
    );
    setSelectedUserDetails((prev) =>
      prev && prev.user.id === userId ? patchDetails(prev) : prev
    );

    setAuditLogs((prev) => [
      {
        id: `audit-${Date.now()}`,
        adminId: admin?.id ?? 'admin',
        adminEmail: admin?.email ?? 'admin',
        actionType: actionLabel,
        targetUserId: userId,
        targetUserEmail: userEmail,
        targetPaymentRequestId: null,
        details: {
          planId: nextState.subscription.planId,
          tier: nextState.subscription.tier,
          expiryDate: nextState.subscription.expiryDate,
        },
        createdAt: nowIso,
      },
      ...prev,
    ]);
  };

  const handleUserSubAction = async (
    action: 'activate_monthly' | 'activate_yearly' | 'deactivate_free' | 'extend_days'
  ) => {
    if (!selectedUserDetails) return;
    setUpdatingUserSub(true);
    setActionError(null);
    try {
      const res = await updateAdminUserSubscription(selectedUserDetails.user.id, {
        action,
        days: extendDays,
        note: manageNote.trim() || 'Administrator update',
      });
      applySubscriptionStateInPlace(
        selectedUserDetails.user.id,
        selectedUserDetails.user.email,
        res.state,
        action.toUpperCase()
      );
      setActionNotice(
        `Updated subscription for ${selectedUserDetails.user.email} to ${formatPlanDisplay(
          res.state.subscription.tier,
          res.state.subscription.planName
        )}.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Subscription update failed.');
    } finally {
      setUpdatingUserSub(false);
    }
  };

  const handleSimulateExpiry = async () => {
    if (!selectedUserDetails) return;
    setUpdatingUserSub(true);
    setActionError(null);
    try {
      const res = await simulateAdminUserExpiry(selectedUserDetails.user.id);
      applySubscriptionStateInPlace(
        selectedUserDetails.user.id,
        selectedUserDetails.user.email,
        res.state,
        'SIMULATE_EXPIRY'
      );
      setActionNotice(
        `Simulated subscription expiry for ${selectedUserDetails.user.email}. Account automatically returned to Free Plan with study notes preserved.`
      );
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not simulate expiry.');
    } finally {
      setUpdatingUserSub(false);
    }
  };

  const handleSaveStudentProfileByAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserDetails) return;
    const targetId = selectedUserDetails.user.id;
    setSavingStudentAction(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await adminUpdateStudentProfile(targetId, {
        name: editStudentName.trim(),
        phone: editStudentPhone.trim(),
        preferredLanguage: editStudentLang,
        note: 'Profile details updated by administrator',
      });
      const nowIso = new Date().toISOString();

      setAllUsers((prev) =>
        prev.map((u) =>
          u.id === targetId
            ? {
                ...u,
                name: res.user.name,
                phone: res.user.phone,
                preferredLanguage: res.user.preferredLanguage,
              }
            : u
        )
      );

      setOverview((prev) =>
        prev
          ? {
              ...prev,
              recentStudents: prev.recentStudents?.map((rs) =>
                rs.id === targetId
                  ? { ...rs, name: res.user.name, phone: res.user.phone }
                  : rs
              ),
            }
          : prev
      );

      const newActivity: StudentActivityLogRow = {
        id: `act-${Date.now()}`,
        userId: targetId,
        action: 'ADMIN_UPDATED_PROFILE',
        details: { name: res.user.name, phone: res.user.phone, preferredLanguage: res.user.preferredLanguage },
        createdAt: nowIso,
      };
      const newAudit: AdminAuditLogRow = {
        id: `audit-${Date.now()}`,
        adminId: admin?.id ?? 'admin',
        adminEmail: admin?.email ?? 'admin',
        actionType: 'UPDATE_STUDENT_PROFILE',
        targetUserId: targetId,
        targetUserEmail: res.user.email,
        targetPaymentRequestId: null,
        details: { name: res.user.name, phone: res.user.phone, preferredLanguage: res.user.preferredLanguage },
        createdAt: nowIso,
      };

      const patchStudent = (curr: SelectedUserDetailsState): SelectedUserDetailsState => ({
        ...curr,
        user: {
          ...curr.user,
          name: res.user.name,
          phone: res.user.phone,
          preferredLanguage: res.user.preferredLanguage,
        },
        activityLogs: [newActivity, ...(curr.activityLogs ?? [])],
        auditLogs: [newAudit, ...curr.auditLogs],
      });

      setDetailsCache((prev) =>
        prev[targetId] ? { ...prev, [targetId]: patchStudent(prev[targetId]) } : prev
      );
      setSelectedUserDetails((prev) =>
        prev && prev.user.id === targetId ? patchStudent(prev) : prev
      );
      setAuditLogs((prev) => [newAudit, ...prev]);
      setActionNotice(`Updated student profile for ${res.user.email}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update student details.');
    } finally {
      setSavingStudentAction(false);
    }
  };

  const handleSetStudentAccountStatus = async (nextStatus: AccountStatus) => {
    if (!selectedUserDetails) return;
    const targetId = selectedUserDetails.user.id;
    const targetEmail = selectedUserDetails.user.email;
    setSavingStudentAction(true);
    setActionError(null);
    setActionNotice(null);
    try {
      const reason =
        statusReason.trim() || `Administrator changed account status to ${nextStatus}`;
      await adminSetStudentAccountStatus(targetId, {
        accountStatus: nextStatus,
        reason,
      });
      const nowIso = new Date().toISOString();

      const updatedUsersSnapshot = allUsers.map((u) =>
        u.id === targetId
          ? {
              ...u,
              accountStatus: nextStatus,
              isSignedIn: nextStatus === 'suspended' ? false : u.isSignedIn,
              activeSessionsCount: nextStatus === 'suspended' ? 0 : u.activeSessionsCount,
            }
          : u
      );
      setAllUsers(updatedUsersSnapshot);

      setOverview((prev) => {
        if (!prev) return prev;
        let activeAccounts = 0;
        let suspendedAccounts = 0;
        let pendingAccounts = 0;
        let signedInUsers = 0;
        for (const u of updatedUsersSnapshot) {
          if (u.accountStatus === 'suspended') suspendedAccounts += 1;
          else if (u.accountStatus === 'pending') pendingAccounts += 1;
          else activeAccounts += 1;
          if (u.isSignedIn) signedInUsers += 1;
        }
        return {
          ...prev,
          activeAccounts,
          suspendedAccounts,
          pendingAccounts,
          signedInUsers,
          recentStudents: prev.recentStudents?.map((rs) =>
            rs.id === targetId ? { ...rs, accountStatus: nextStatus } : rs
          ),
        };
      });

      const actionType =
        nextStatus === 'suspended'
          ? 'SUSPEND_STUDENT'
          : nextStatus === 'pending'
            ? 'SET_STUDENT_PENDING'
            : 'REACTIVATE_STUDENT';

      const newActivity: StudentActivityLogRow = {
        id: `act-${Date.now()}`,
        userId: targetId,
        action: actionType,
        details: { accountStatus: nextStatus, reason },
        createdAt: nowIso,
      };
      const newAudit: AdminAuditLogRow = {
        id: `audit-${Date.now()}`,
        adminId: admin?.id ?? 'admin',
        adminEmail: admin?.email ?? 'admin',
        actionType,
        targetUserId: targetId,
        targetUserEmail: targetEmail,
        targetPaymentRequestId: null,
        details: { accountStatus: nextStatus, reason },
        createdAt: nowIso,
      };

      const patchStatus = (curr: SelectedUserDetailsState): SelectedUserDetailsState => ({
        ...curr,
        user: {
          ...curr.user,
          accountStatus: nextStatus,
          isSignedIn: nextStatus === 'suspended' ? false : curr.user.isSignedIn,
        },
        activityLogs: [newActivity, ...(curr.activityLogs ?? [])],
        auditLogs: [newAudit, ...curr.auditLogs],
      });

      setDetailsCache((prev) =>
        prev[targetId] ? { ...prev, [targetId]: patchStatus(prev[targetId]) } : prev
      );
      setSelectedUserDetails((prev) =>
        prev && prev.user.id === targetId ? patchStatus(prev) : prev
      );
      setAuditLogs((prev) => [newAudit, ...prev]);
      setStatusReason('');
      setActionNotice(`Student account (${targetEmail}) updated to ${nextStatus.toUpperCase()}.`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to change account status.');
    } finally {
      setSavingStudentAction(false);
    }
  };

  const handleDeleteStudentAccount = async () => {
    if (!selectedUserDetails) return;
    const targetId = selectedUserDetails.user.id;
    const targetEmail = selectedUserDetails.user.email;
    const targetName = selectedUserDetails.user.name;
    const reason = deleteReason.trim();
    if (reason.length < 3) {
      setActionError('Please enter a deletion reason for the administrator audit log.');
      return;
    }

    setSavingStudentAction(true);
    setActionError(null);
    setActionNotice(null);
    try {
      await adminDeleteStudent(targetId, reason);
      const nowIso = new Date().toISOString();

      const remainingUsers = allUsers.filter((u) => u.id !== targetId);
      setAllUsers(remainingUsers);
      setAllPayments((prev) => prev.filter((p) => p.userId !== targetId));
      setDetailsCache((prev) => {
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
      setSelectedUserDetails(null);
      setConfirmDeleteOpen(false);
      setDeleteReason('');

      setOverview((prev) => {
        const synced = recomputePlanCountsInPlace(remainingUsers, prev);
        if (!synced) return synced;
        let activeAccounts = 0;
        let suspendedAccounts = 0;
        let pendingAccounts = 0;
        let signedInUsers = 0;
        let everSignedInUsers = 0;
        for (const u of remainingUsers) {
          if (u.accountStatus === 'suspended') suspendedAccounts += 1;
          else if (u.accountStatus === 'pending') pendingAccounts += 1;
          else activeAccounts += 1;
          if (u.isSignedIn) signedInUsers += 1;
          if (u.hasSignedIn) everSignedInUsers += 1;
        }
        return {
          ...synced,
          totalUsers: remainingUsers.length,
          activeAccounts,
          suspendedAccounts,
          pendingAccounts,
          signedInUsers,
          everSignedInUsers,
          recentStudents: synced.recentStudents?.filter((rs) => rs.id !== targetId),
        };
      });

      setAuditLogs((prev) => [
        {
          id: `audit-${Date.now()}`,
          adminId: admin?.id ?? 'admin',
          adminEmail: admin?.email ?? 'admin',
          actionType: 'DELETE_STUDENT',
          targetUserId: targetId,
          targetUserEmail: targetEmail,
          targetPaymentRequestId: null,
          details: { deletedEmail: targetEmail, deletedName: targetName, reason },
          createdAt: nowIso,
        },
        ...prev,
      ]);

      setActionNotice(`Permanently deleted student account ${targetEmail} (recorded in audit log).`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete student account.');
    } finally {
      setSavingStudentAction(false);
    }
  };

  const formatLkr = (n: number) => `Rs. ${n.toLocaleString('en-LK')}`;
  const formatDate = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const renderBankSlipInline = (p: PaymentRequestItem, compact = false) => {
    if (!p.hasReceipt) {
      return <span className="text-[11px] text-slate-400">Text proof only (no slip file)</span>;
    }
    const blobUrl = slipUrls[p.id];
    const isPdf = p.receiptMimeType === 'application/pdf';

    return (
      <div className={`flex items-center gap-2 ${compact ? '' : 'flex-wrap'}`}>
        {!isPdf && blobUrl ? (
          <button
            type="button"
            onClick={() => void handleViewReceipt(p)}
            className="group relative rounded-lg overflow-hidden border border-slate-200 hover:border-blue-500 bg-slate-50 shrink-0 cursor-pointer"
            title={`Inspect bank slip: ${p.receiptFilename || 'bank-slip'}`}
          >
            <img
              src={blobUrl}
              alt={`Bank slip for ${p.fullName}`}
              className={compact ? 'w-12 h-9 object-cover' : 'w-20 h-14 object-cover'}
            />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleViewReceipt(p)}
            className="px-2.5 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            {isPdf ? <FileText className="w-3.5 h-3.5" /> : <ImageIcon className="w-3.5 h-3.5" />}
            <span>{isPdf ? 'PDF Bank Slip' : 'Load Bank Slip'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => void handleViewReceipt(p)}
          className="text-blue-600 hover:text-blue-800 text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{compact ? 'View Slip' : 'Inspect Full Slip'}</span>
        </button>
      </div>
    );
  };

  if (checkingStatus) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="w-7 h-7 text-blue-600 animate-spin" />
      </div>
    );
  }

  if (!admin) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between">
          <button
            type="button"
            onClick={onBackToApp}
            className="flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to StudyMate AI</span>
          </button>
          <span className="text-xs font-semibold text-violet-700 uppercase tracking-wider">
            Administrator Access
          </span>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-7 space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-display text-xl font-bold text-slate-900">
                  Confirm Administrator Access
                </h1>
                <p className="text-xs text-slate-600">
                  Enter the authorized administrator email and password to access admin features.
                </p>
              </div>
            </div>

            {authError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
                {authError}
              </div>
            )}

            <form onSubmit={handleBootstrapOrLogin} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Administrator Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder="nimal@example.com"
                    className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    minLength={needsBootstrap ? 8 : 1}
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder={needsBootstrap ? 'Enter password (at least 8 characters)' : 'Enter your password'}
                    className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-2.5 px-4 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60"
              >
                {authLoading ? 'Confirming...' : 'Confirm & Open Admin Dashboard'}
              </button>
            </form>

            <div className="pt-4 border-t border-slate-100 text-xs text-slate-500 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <span>
                Admin access is restricted to the authorized administrator account and verified on every server request.
              </span>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 lg:px-8 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBackToApp}
            className="flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Student App</span>
          </button>
          <div className="h-5 w-px bg-slate-200" />
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-violet-700" />
            <span className="font-display text-lg font-bold text-slate-900">
              StudyMate AI · Admin Dashboard
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5"
            title="Admin portal data never refreshes automatically."
          >
            <Lock className="w-3.5 h-3.5 text-blue-600" />
            <span>
              {loadingData ? 'Loading Portal Data...' : 'Static Admin View · Never Refreshes'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              setPaymentFilter('PENDING');
              setActiveTab(unreadAdminNotifications > 0 ? 'overview' : 'payments');
            }}
            className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              unreadAdminNotifications > 0
                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                : 'border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>
              {unreadAdminNotifications > 0
                ? `${unreadAdminNotifications} Purchase Alert${unreadAdminNotifications === 1 ? '' : 's'}`
                : 'Alerts'}
            </span>
          </button>
          <span className="text-xs text-slate-600">
            {admin.name} · <strong className="text-slate-900">{admin.email}</strong>
          </span>
          <button
            type="button"
            onClick={handleAdminLogout}
            className="px-3 py-1.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <div className="bg-white border-b border-slate-200 px-6 lg:px-8">
        <nav className="flex items-center gap-2 overflow-x-auto py-2">
          {(
            [
              { id: 'overview', label: 'Dashboard Overview', icon: <Activity className="w-4 h-4" /> },
              {
                id: 'users',
                label: `Student Management /admin/students (${overview?.totalUsers ?? 0})`,
                icon: <Users className="w-4 h-4" />,
              },
              {
                id: 'payments',
                label: `Payment Approvals & Bank Slips (${overview?.pendingPayments ?? 0} pending)`,
                icon: <Clock className="w-4 h-4" />,
              },
              { id: 'audit', label: 'Audit Logs & Testing', icon: <ClipboardList className="w-4 h-4" /> },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                activeTab === t.id
                  ? 'bg-gradient-to-r from-blue-50 to-violet-50 text-blue-700'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-6 py-6 space-y-6">
        {actionError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {actionError}
          </div>
        )}
        {actionNotice && (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{actionNotice}</span>
          </div>
        )}

        {/* ALWAYS-VISIBLE SIGNED-IN STUDENT DETAILS PANEL ACROSS THE ADMIN PORTAL */}
        <section className="bg-white border border-emerald-200 rounded-xl overflow-hidden shadow-xs">
          <div className="px-5 py-3.5 bg-gradient-to-r from-emerald-50/80 via-blue-50/50 to-violet-50/50 border-b border-emerald-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Users className="w-4 h-4 text-emerald-700 shrink-0" />
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Signed-In Student Details (Always Visible to Admin)
                </h2>
                <p className="text-[11px] text-slate-600 tabular-nums">
                  {signedInRoster.filter((s) => s.isSignedIn).length} active right now · {signedInRoster.length} student
                  {signedInRoster.length === 1 ? '' : 's'} signed in to StudyMate AI
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setUserScopeFilter('ever');
                  setActiveTab('users');
                }}
                className="px-2.5 py-1 rounded-lg border border-blue-200 bg-white hover:bg-blue-50 text-xs font-semibold text-blue-700 cursor-pointer"
              >
                Open in User Management
              </button>
              <button
                type="button"
                onClick={() => setShowLiveRoster((prev) => !prev)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1 cursor-pointer"
              >
                {showLiveRoster ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Minimize</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Show ({signedInRoster.length})</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {showLiveRoster && (
            <div className="p-4">
              {signedInRoster.length === 0 ? (
                <p className="text-xs text-slate-500 py-3 text-center">
                  No students have signed in to StudyMate AI yet. As soon as a student signs in, their full account, sign-in plan (Free until Premium is purchased), and uploaded bank slip details appear here.
                </p>
              ) : (
                <div className="overflow-x-auto max-h-80 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3 font-medium">Student &amp; Language</th>
                        <th className="py-2 pr-3 font-medium">Sign-In Status</th>
                        <th className="py-2 pr-3 font-medium">Sign-In Plan</th>
                        <th className="py-2 pr-3 font-medium">Bank Slip &amp; Requested Plan</th>
                        <th className="py-2 pr-3 font-medium">Study Activity &amp; Goal</th>
                        <th className="py-2 font-medium text-right">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {signedInRoster.map((s) => {
                        const slipPayment = latestSlipByUserId.get(s.id);
                        const pendingReq = pendingPaymentByUserId.get(s.id);
                        return (
                          <tr key={`live-${s.id}`} className="align-top hover:bg-slate-50/70">
                            <td className="py-2.5 pr-3">
                              <p className="font-semibold text-slate-900">{s.name}</p>
                              <p className="text-slate-600">{s.email}</p>
                              <p className="text-[11px] text-slate-400 uppercase mt-0.5">
                                Lang: {s.preferredLanguage} · Joined {formatDate(s.createdAt)}
                              </p>
                            </td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={`inline-flex items-center gap-1 font-semibold ${
                                  s.isSignedIn ? 'text-emerald-700' : 'text-slate-600'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    s.isSignedIn ? 'bg-emerald-500' : 'bg-slate-400'
                                  }`}
                                />
                                <span>{s.isSignedIn ? 'Signed In Now' : 'Previously Signed In'}</span>
                              </span>
                              <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                                {s.lastSignInAt
                                  ? `Last: ${new Date(s.lastSignInAt).toLocaleString()} (${s.signInCount}x)`
                                  : 'Active session'}
                              </p>
                            </td>
                            <td className="py-2.5 pr-3">
                              {s.tier === 'FREE' ? (
                                <>
                                  <p className="font-semibold text-blue-700">
                                    Sign-In Plan: Free
                                  </p>
                                  <p className="text-[11px] text-slate-500">
                                    Free Plan (Rs. 0/mo) until Premium is purchased
                                  </p>
                                </>
                              ) : (
                                <>
                                  <p className="font-semibold text-violet-700">
                                    {s.planName} (PREMIUM)
                                  </p>
                                  <p className="text-[11px] text-slate-500 capitalize">
                                    Status: {s.subscriptionStatus} · Pay: {s.paymentStatus}
                                  </p>
                                </>
                              )}
                              <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                                {s.tier === 'PREMIUM' && s.expiryDate
                                  ? `Expires ${formatDate(s.expiryDate)}`
                                  : `Started ${formatDate(s.startDate)}`}
                              </p>
                            </td>
                            <td className="py-2.5 pr-3 space-y-1.5">
                              {pendingReq ? (
                                <p className="text-[11px] font-semibold text-amber-800">
                                  Requested: {pendingReq.planName} ({formatLkr(pendingReq.amountLkr)})
                                </p>
                              ) : (
                                <p className="text-[11px] text-slate-400">No pending plan upgrade</p>
                              )}
                              {slipPayment ? renderBankSlipInline(slipPayment, true) : null}
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-700 tabular-nums space-y-0.5">
                              <p>
                                {s.notesCount} notes · {s.summariesUsed} summaries · {s.totalFlashcardsCount} cards
                              </p>
                              <p>
                                {s.completedQuizzesCount} quizzes ({s.averageQuizScorePercent}% avg) · Goal{' '}
                                {s.todayStudyMinutes}/{s.dailyStudyGoalMinutes}m
                              </p>
                            </td>
                            <td className="py-2.5 text-right space-y-1.5">
                              <button
                                type="button"
                                onClick={() => void openUserDetails(s.id)}
                                className="px-2.5 py-1 rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-50 font-semibold cursor-pointer"
                              >
                                Full Details
                              </button>
                              {pendingReq && (
                                <div>
                                  <button
                                    type="button"
                                    disabled={processingPaymentId === pendingReq.id}
                                    onClick={() => void handleApprove(pendingReq)}
                                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] disabled:opacity-50 cursor-pointer"
                                  >
                                    Give {pendingReq.planName}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Total Registered Students</p>
                <p className="font-mono text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                  {overview.totalUsers}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">New This Month</p>
                <p className="font-mono text-2xl font-bold text-blue-700 mt-1 tabular-nums">
                  {overview.newRegistrationsThisMonth ?? 0}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Total Free Accounts</p>
                <p className="font-mono text-2xl font-bold text-blue-700 mt-1 tabular-nums">
                  {overview.totalFreeUsers}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Total Premium Accounts</p>
                <p className="font-mono text-2xl font-bold text-violet-700 mt-1 tabular-nums">
                  {overview.totalPremiumUsers}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Active Accounts</p>
                <p className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                  {overview.activeAccounts ?? overview.totalUsers}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Suspended Accounts</p>
                <p className="font-mono text-2xl font-bold text-red-700 mt-1 tabular-nums">
                  {overview.suspendedAccounts ?? 0}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Signed-In Users (Active)</p>
                <p className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                  {overview.signedInUsers}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {overview.everSignedInUsers} total signed in
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Pending Bank Slips</p>
                <p className="font-mono text-2xl font-bold text-amber-700 mt-1 tabular-nums">
                  {overview.pendingPayments}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Monthly Revenue (LKR)</p>
                <p className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                  {formatLkr(overview.monthlyRevenueLkr)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Approved Payments</p>
                <p className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                  {overview.approvedPayments}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Expired Subscriptions</p>
                <p className="font-mono text-2xl font-bold text-slate-700 mt-1 tabular-nums">
                  {overview.expiredSubscriptions}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs font-medium text-slate-500">Total Verified Revenue</p>
                <p className="font-mono text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                  {formatLkr(overview.totalRevenueLkr)}
                </p>
              </div>
            </div>

            {/* RECENTLY REGISTERED STUDENTS */}
            <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Recently Registered Students
                  </h3>
                  <p className="text-xs text-slate-500">
                    Permanent student profiles preserved across logins, sessions, and subscription renewals.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('users')}
                  className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Open Student Management ({overview.totalUsers})
                </button>
              </div>

              {allUsers.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">No students registered yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {[...allUsers]
                    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                    .slice(0, 6)
                    .map((rs) => (
                      <div
                        key={`recent-${rs.id}`}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="font-semibold text-slate-900 truncate">{rs.name}</p>
                          <p className="text-slate-600 truncate">{rs.email}</p>
                          <p className="text-[11px] text-slate-500">
                            {rs.phone || 'No phone'} · {formatDate(rs.createdAt)}
                          </p>
                          <div className="flex items-center gap-1.5 pt-0.5">
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold uppercase ${getAccountStatusBadgeClass(
                                rs.accountStatus
                              )}`}
                            >
                              {rs.accountStatus}
                            </span>
                            <span className="font-semibold text-blue-700">
                              {formatPlanDisplay(rs.tier, rs.planName)}
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void openUserDetails(rs.id)}
                          className="px-2.5 py-1 rounded-lg border border-blue-200 bg-white text-blue-700 hover:bg-blue-50 font-semibold shrink-0 cursor-pointer"
                        >
                          Profile
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </section>

            {/* UPLOADED BANK SLIPS & REQUESTED PREMIUM PLANS QUEUE */}
            {pendingPaymentsList.length > 0 && (
              <section className="bg-white border-2 border-blue-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      Uploaded Bank Slips &amp; Requested Premium Plans ({pendingPaymentsList.length})
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Inspect each student&apos;s bank slip, verify the requested plan and amount paid, then approve to grant the Premium plan they requested.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentFilter('PENDING');
                      setActiveTab('payments');
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Open Full Approvals Table
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {pendingPaymentsList.map((p) => {
                    const busy = processingPaymentId === p.id;
                    return (
                      <div
                        key={`pending-slip-${p.id}`}
                        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-bold text-slate-900">{p.fullName}</p>
                            <p className="text-xs text-slate-600">{p.email}</p>
                            <p className="text-xs font-semibold text-violet-700 mt-1">
                              Requested Plan: {p.planName} ({formatLkr(p.amountLkr)})
                            </p>
                            <p className="text-[11px] font-mono text-slate-600 mt-0.5">
                              Ref: {p.paymentReference} · Submitted {formatDate(p.submittedAt)}
                            </p>
                          </div>
                          <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
                            PENDING
                          </span>
                        </div>

                        {p.transactionNote && (
                          <p className="text-xs text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2">
                            {p.transactionNote}
                          </p>
                        )}

                        <div className="bg-white border border-slate-200 rounded-lg p-2.5">
                          <p className="text-[11px] font-semibold text-slate-500 mb-1.5">
                            Student Uploaded Bank Slip
                          </p>
                          {renderBankSlipInline(p)}
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setRejectTarget(p);
                              setRejectReason('');
                            }}
                            className="px-3 py-1.5 rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApprove(p)}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            {busy ? 'Activating...' : `Approve & Give ${p.planName}`}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {adminNotifications.length > 0 && (
              <section
                className={`rounded-xl border p-5 space-y-3 ${
                  unreadAdminNotifications > 0
                    ? 'border-amber-300 bg-amber-50/70'
                    : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Bell
                      className={`w-4 h-4 ${
                        unreadAdminNotifications > 0 ? 'text-amber-700' : 'text-blue-600'
                      }`}
                    />
                    <h3 className="font-display text-sm font-bold text-slate-900">
                      Paid Plan Purchase Notifications
                    </h3>
                    {unreadAdminNotifications > 0 && (
                      <span className="text-xs font-semibold text-amber-800">
                        · {unreadAdminNotifications} new awaiting review
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {unreadAdminNotifications > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleMarkAllAdminNotificationsRead()}
                        className="px-3 py-1 rounded-lg border border-amber-300 bg-white hover:bg-amber-50 text-xs font-medium text-amber-900 cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPaymentFilter('PENDING');
                        setActiveTab('payments');
                      }}
                      className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Open Payment Approvals
                    </button>
                  </div>
                </div>

                <div className="divide-y divide-slate-200/70 bg-white rounded-lg border border-slate-200 px-4 max-h-64 overflow-y-auto">
                  {adminNotifications.slice(0, 8).map((n) => (
                    <div
                      key={n.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className={`font-semibold ${n.isRead ? 'text-slate-600' : 'text-slate-900'}`}>
                          {!n.isRead && <span className="text-amber-600 mr-1.5">●</span>}
                          {n.title}
                        </p>
                        <p className="text-slate-600">{n.message}</p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          {new Date(n.createdAt).toLocaleString()}
                          {n.amountLkr ? ` · ${formatLkr(n.amountLkr)}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (!n.isRead) void handleMarkAdminNotificationRead(n.id);
                            setPaymentFilter('PENDING');
                            setActiveTab('payments');
                          }}
                          className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                        >
                          Review Bank Slip
                        </button>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => void handleMarkAdminNotificationRead(n.id)}
                            className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 font-medium cursor-pointer"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Plans Used by Signed-In Users (Admin Only)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Signed-in users stay on the <strong>Free</strong> plan until they purchase a Premium plan and you approve it.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setUserScopeFilter('active');
                    setActiveTab('users');
                  }}
                  className="px-4 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer"
                >
                  View Signed-In Users &amp; Plans ({overview.signedInUsers})
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-xs font-medium text-slate-500">Free Sign-In Plan (Rs. 0/mo)</p>
                  <p className="font-mono text-2xl font-bold text-blue-700 mt-1 tabular-nums">
                    {overview.signedInPlanBreakdown?.free ?? 0}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Signed-in Free users</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-xs font-medium text-slate-500">Premium Plan (Rs. 500/mo)</p>
                  <p className="font-mono text-2xl font-bold text-violet-700 mt-1 tabular-nums">
                    {overview.signedInPlanBreakdown?.premiumMonthly ?? 0}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Signed-in Monthly subscribers</p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                  <p className="text-xs font-medium text-slate-500">Premium Yearly (Rs. 5,000/yr)</p>
                  <p className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                    {overview.signedInPlanBreakdown?.premiumYearly ?? 0}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">Signed-in Yearly subscribers</p>
                </div>
              </div>
            </section>

            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-semibold text-slate-900">
                  Verification &amp; Signed-In Users Queue
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Always verify the uploaded bank slip and match the payment reference against bank settlement records before granting the requested Premium plan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setUserScopeFilter('ever');
                    setActiveTab('users');
                  }}
                  className="px-4 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold cursor-pointer"
                >
                  All Signed-In History ({overview.everSignedInUsers})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentFilter('PENDING');
                    setActiveTab('payments');
                  }}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Review Pending Bank Slips ({overview.pendingPayments})
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PAYMENT APPROVALS TAB */}
        {activeTab === 'payments' && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Payment Approval Management &amp; Bank Slips
                </h2>
                <p className="text-xs text-slate-500">
                  Check each student&apos;s uploaded bank slip and requested Premium plan, then grant the requested plan.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setPaymentFilter(status)}
                    className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer ${
                      paymentFilter === status
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
            </div>

            {filteredPayments.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                No {paymentFilter === 'ALL' ? '' : paymentFilter.toLowerCase()} payment requests found.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 pr-3 font-medium">Student</th>
                      <th className="py-2.5 pr-3 font-medium">Requested Plan &amp; Amount</th>
                      <th className="py-2.5 pr-3 font-medium">Reference &amp; Proof</th>
                      <th className="py-2.5 pr-3 font-medium">Uploaded Bank Slip</th>
                      <th className="py-2.5 pr-3 font-medium">Submitted</th>
                      <th className="py-2.5 pr-3 font-medium">Status</th>
                      <th className="py-2.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredPayments.map((p) => {
                      const busy = processingPaymentId === p.id;
                      return (
                        <tr key={p.id} className="align-top">
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-slate-900">{p.fullName}</p>
                            <p className="text-slate-500">{p.email}</p>
                          </td>
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-violet-700">{p.planName}</p>
                            <p className="font-mono font-semibold text-blue-700 tabular-nums">
                              {formatLkr(p.amountLkr)}
                            </p>
                          </td>
                          <td className="py-3 pr-3 max-w-xs">
                            <p className="font-mono font-semibold text-slate-900">{p.paymentReference}</p>
                            {p.transactionNote && (
                              <p className="text-slate-600 mt-0.5 break-words">{p.transactionNote}</p>
                            )}
                          </td>
                          <td className="py-3 pr-3">
                            {renderBankSlipInline(p)}
                            {p.receiptFilename && (
                              <p className="text-[11px] text-slate-400 mt-1 truncate max-w-[160px]">
                                {p.receiptFilename}
                              </p>
                            )}
                          </td>
                          <td className="py-3 pr-3 text-slate-500 tabular-nums">
                            {formatDate(p.submittedAt)}
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`font-semibold ${
                                p.status === 'APPROVED'
                                  ? 'text-emerald-700'
                                  : p.status === 'REJECTED'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }`}
                            >
                              {p.status}
                            </span>
                            {p.reviewedByAdminEmail && (
                              <p className="text-[11px] text-slate-400 mt-0.5">
                                By {p.reviewedByAdminEmail}
                              </p>
                            )}
                            {p.rejectionReason && (
                              <p className="text-[11px] text-red-700 mt-0.5">{p.rejectionReason}</p>
                            )}
                          </td>
                          <td className="py-3 text-right">
                            {p.status === 'PENDING' ? (
                              <div className="flex flex-wrap items-center justify-end gap-2">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleApprove(p)}
                                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
                                >
                                  {busy ? 'Activating...' : `Approve & Give ${p.planName}`}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setRejectTarget(p);
                                    setRejectReason('');
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold disabled:opacity-50 cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">Locked ({p.status})</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* STUDENT MANAGEMENT (/admin/students) TAB */}
        {activeTab === 'users' && (
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Student Management Directory (/admin/students)
                </h2>
                <p className="text-xs text-slate-500">
                  Permanent student records sorted and filtered strictly in-memory. Free accounts display Free until Premium is approved.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <form onSubmit={handleSearchUsers} className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search name, email, phone, or ID..."
                      className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 w-56"
                    />
                  </div>
                </form>

                <select
                  aria-label="Filter by plan"
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value as PlanFilter)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
                >
                  <option value="ALL">All Plans</option>
                  <option value="FREE">Free Plan</option>
                  <option value="PREMIUM">Premium Plans</option>
                </select>

                <select
                  aria-label="Filter by account status"
                  value={accountStatusFilter}
                  onChange={(e) => setAccountStatusFilter(e.target.value as AccountStatusFilter)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
                >
                  <option value="ALL">All Account Statuses</option>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                  <option value="pending">Pending</option>
                </select>

                <select
                  aria-label="Sort students"
                  value={studentSortOrder}
                  onChange={(e) => setStudentSortOrder(e.target.value as StudentSortOrder)}
                  className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-700"
                >
                  <option value="reg_desc">Registered: Newest First</option>
                  <option value="reg_asc">Registered: Oldest First</option>
                  <option value="last_login">Last Login: Most Recent</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setUserScopeFilter('all')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    userScopeFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All Students ({overview?.totalUsers ?? allUsers.length})
                </button>
                <button
                  type="button"
                  onClick={() => setUserScopeFilter('ever')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    userScopeFilter === 'ever'
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Signed-In History ({overview?.everSignedInUsers ?? signedInRoster.length})
                </button>
                <button
                  type="button"
                  onClick={() => setUserScopeFilter('active')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    userScopeFilter === 'active'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Active Sessions ({overview?.signedInUsers ?? 0})
                </button>
              </div>

              <span className="text-slate-500 tabular-nums">
                Showing {filteredUsers.length} of {allUsers.length} permanent student records
              </span>
            </div>

            {filteredUsers.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center">
                No student accounts match the selected filters.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2.5 pr-3 font-medium">Student ID</th>
                      <th className="py-2.5 pr-3 font-medium">Full Name &amp; Contact</th>
                      <th className="py-2.5 pr-3 font-medium">Registered</th>
                      <th className="py-2.5 pr-3 font-medium">Last Login</th>
                      <th className="py-2.5 pr-3 font-medium">Subscription Plan</th>
                      <th className="py-2.5 pr-3 font-medium">Payment &amp; Slip</th>
                      <th className="py-2.5 pr-3 font-medium">Expiry Date</th>
                      <th className="py-2.5 pr-3 font-medium">Account Status</th>
                      <th className="py-2.5 font-medium text-right">Manage</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUsers.map((u) => {
                      const slipPayment = latestSlipByUserId.get(u.id);
                      const pendingReq = pendingPaymentByUserId.get(u.id);
                      return (
                        <tr key={u.id} className="align-top hover:bg-slate-50/70">
                          <td className="py-3 pr-3 font-mono text-[11px] text-slate-600">
                            <span title={u.id}>{u.id.slice(0, 8)}...</span>
                          </td>
                          <td className="py-3 pr-3">
                            <p className="font-semibold text-slate-900">{u.name}</p>
                            <p className="text-slate-600">{u.email}</p>
                            <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                              <Phone className="w-3 h-3 text-slate-400" />
                              <span>{u.phone || '—'}</span>
                              <span className="uppercase text-slate-400">· {u.preferredLanguage}</span>
                            </p>
                          </td>
                          <td className="py-3 pr-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDate(u.createdAt)}
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`font-semibold ${
                                u.isSignedIn
                                  ? 'text-emerald-700'
                                  : u.hasSignedIn
                                    ? 'text-blue-700'
                                    : 'text-slate-500'
                              }`}
                            >
                              {u.isSignedIn
                                ? 'Active Now'
                                : u.hasSignedIn
                                  ? 'Signed In Previously'
                                  : 'Never Logged In'}
                            </span>
                            <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                              {u.lastSignInAt
                                ? `${formatDate(u.lastSignInAt)} (${u.signInCount}x)`
                                : '—'}
                            </p>
                          </td>
                          <td className="py-3 pr-3">
                            {u.tier === 'FREE' ? (
                              <>
                                <p className="font-semibold text-blue-700">Free</p>
                                <p className="text-[11px] text-slate-500">Free Plan</p>
                              </>
                            ) : (
                              <>
                                <p className="font-semibold text-violet-700">{u.planName}</p>
                                <p className="text-[11px] text-slate-500 uppercase">{u.subscriptionStatus}</p>
                              </>
                            )}
                          </td>
                          <td className="py-3 pr-3 space-y-1">
                            <p className="capitalize font-medium text-slate-800">{u.paymentStatus}</p>
                            {pendingReq && (
                              <p className="text-[11px] font-semibold text-amber-800">
                                Req: {pendingReq.planName}
                              </p>
                            )}
                            {slipPayment && renderBankSlipInline(slipPayment, true)}
                          </td>
                          <td className="py-3 pr-3 text-slate-600 tabular-nums whitespace-nowrap">
                            {u.tier === 'PREMIUM' ? formatDate(u.expiryDate) : '—'}
                          </td>
                          <td className="py-3 pr-3">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[11px] font-semibold uppercase ${getAccountStatusBadgeClass(
                                u.accountStatus
                              )}`}
                            >
                              {u.accountStatus}
                            </span>
                          </td>
                          <td className="py-3 text-right space-y-1.5">
                            <button
                              type="button"
                              onClick={() => void openUserDetails(u.id)}
                              className="px-3 py-1.5 rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-50 font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Profile &amp; Controls
                            </button>
                            {pendingReq && (
                              <div>
                                <button
                                  type="button"
                                  disabled={processingPaymentId === pendingReq.id}
                                  onClick={() => void handleApprove(pendingReq)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                >
                                  Give {pendingReq.planName}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* AUDIT LOGS & TEST SCENARIOS TAB */}
        {activeTab === 'audit' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
                Administrator Audit Logs
              </h2>
              {auditLogs.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">No audit records logged yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                  {auditLogs.map((log) => (
                    <div key={log.id} className="py-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-violet-700">{log.actionType}</span>
                        <span className="text-slate-400 tabular-nums">
                          {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-slate-700">
                        Admin: <strong>{log.adminEmail}</strong>
                        {log.targetUserEmail ? ` · Student: ${log.targetUserEmail}` : ''}
                      </p>
                      <p className="text-slate-500 font-mono text-[11px] break-all">
                        {JSON.stringify(log.details)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="font-display text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
                End-to-End Verification Checklist
              </h3>
              <ol className="space-y-3 text-xs text-slate-700 list-decimal pl-4 leading-relaxed">
                <li>
                  <strong>Test Free Plan:</strong> Register a new student account and sign in with email &amp; password. Confirm Sign-In Plan displays Free (Rs. 0/mo) automatically with 5 summaries, 20 flashcards, and 3 quizzes/month enforced by the server.
                </li>
                <li>
                  <strong>Test Bank Slip Upload:</strong> Open Plans &amp; Billing, select Premium Monthly (Rs. 500) or Yearly (Rs. 5,000), upload a bank slip image or PDF with your unique reference, and verify the student stays Free while status shows PENDING.
                </li>
                <li>
                  <strong>Test Admin Verification &amp; Grant:</strong> Sign into this Admin Dashboard, inspect the student&apos;s uploaded bank slip directly in Overview, Payment Approvals, or User Details, verify the requested plan, and click Approve &amp; Give Plan.
                </li>
                <li>
                  <strong>Test Payment Rejection:</strong> Submit a second student bank slip and click Reject with a reason. Confirm the student remains Free, sees the rejection reason notification, and can submit again.
                </li>
                <li>
                  <strong>Test Subscription Expiry:</strong> Under User Management, open an active Premium student and click Simulate Expiry (Test). Confirm automatic downgrade to Free while preserving saved notes.
                </li>
              </ol>
            </aside>
          </div>
        )}
      </main>

      {/* Reject Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleRejectConfirm}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
                <XCircle className="w-5 h-5 text-red-600" />
                <span>Reject Payment {rejectTarget.paymentReference}</span>
              </h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Student: {rejectTarget.fullName} ({rejectTarget.email}) · {rejectTarget.planName} ·{' '}
              {formatLkr(rejectTarget.amountLkr)}
            </p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Required Rejection Reason (sent to student)
              </label>
              <textarea
                required
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Example: Bank transfer slip amount or reference did not match our settlement statement."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={processingPaymentId === rejectTarget.id}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}

      {/* User Management & Student Lifecycle Modal */}
      {selectedUserDetails && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full p-6 space-y-5 my-8 max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-display text-lg font-bold text-slate-900">
                    {selectedUserDetails.user.name}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded border text-[11px] font-semibold uppercase ${getAccountStatusBadgeClass(
                      selectedUserDetails.user.accountStatus ?? 'active'
                    )}`}
                  >
                    {selectedUserDetails.user.accountStatus ?? 'active'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  ID: <span className="font-mono">{selectedUserDetails.user.id}</span> · {selectedUserDetails.user.email} ·{' '}
                  {selectedUserDetails.user.phone || 'No phone'}
                </p>
                <p className="text-xs text-slate-600 mt-0.5">
                  Sign-In Plan:{' '}
                  <strong className={selectedUserDetails.subscription.tier === 'FREE' ? 'text-blue-700' : 'text-violet-700'}>
                    {selectedUserDetails.subscription.tier === 'FREE'
                      ? 'Free (Free Plan · Rs. 0/mo)'
                      : `${selectedUserDetails.subscription.planName} (PREMIUM)`}
                  </strong>{' '}
                  · Subscription Status: {selectedUserDetails.subscription.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedUserDetails(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-xl p-4">
              <div>
                <span className="text-slate-500">Sign-In Status</span>
                <p className={`font-semibold mt-0.5 ${selectedUserDetails.user.isSignedIn ? 'text-emerald-700' : 'text-slate-700'}`}>
                  {selectedUserDetails.user.isSignedIn
                    ? 'Signed In (Active)'
                    : selectedUserDetails.user.hasSignedIn
                      ? 'Previously Signed In'
                      : 'Never Signed In'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Last Login</span>
                <p className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {selectedUserDetails.user.lastSignInAt
                    ? `${new Date(selectedUserDetails.user.lastSignInAt).toLocaleString()} (${selectedUserDetails.user.signInCount ?? 0}x)`
                    : 'Never signed in'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Language &amp; Registered</span>
                <p className="font-semibold text-slate-900 mt-0.5 uppercase">
                  {selectedUserDetails.user.preferredLanguage} ·{' '}
                  <span className="normal-case font-normal text-slate-600">
                    {formatDate(selectedUserDetails.user.createdAt)}
                  </span>
                </p>
              </div>
              <div>
                <span className="text-slate-500">Daily Study Goal</span>
                <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {selectedUserDetails.user.todayStudyMinutes ?? 0} /{' '}
                  {selectedUserDetails.user.dailyStudyGoalMinutes ?? 30} min today
                </p>
              </div>
              <div>
                <span className="text-slate-500">Start Date</span>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {formatDate(selectedUserDetails.subscription.startDate)}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Expiry Date</span>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {selectedUserDetails.subscription.tier === 'PREMIUM'
                    ? formatDate(selectedUserDetails.subscription.expiryDate)
                    : 'Free (No expiry)'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Monthly Usage</span>
                <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {selectedUserDetails.usage.summariesUsed}S · {selectedUserDetails.usage.flashcardsUsed}FC ·{' '}
                  {selectedUserDetails.usage.quizzesUsed}Q
                </p>
              </div>
              <div>
                <span className="text-slate-500">Notes &amp; Quiz Avg</span>
                <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {selectedUserDetails.usage.notesCount} notes ·{' '}
                  {selectedUserDetails.user.averageQuizScorePercent ?? 0}% (
                  {selectedUserDetails.user.completedQuizzesCount ?? 0} quizzes)
                </p>
              </div>
            </div>

            {/* Edit Permitted Info & Account Lifecycle Controls (Suspend / Reactivate / Delete) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <form
                onSubmit={handleSaveStudentProfileByAdmin}
                className="border border-slate-200 rounded-xl p-4 space-y-3 text-xs"
              >
                <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <UserCog className="w-4 h-4 text-blue-600" />
                  <span>Edit Student Information</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={editStudentName}
                      onChange={(e) => setEditStudentName(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Phone Number
                    </label>
                    <input
                      type="tel"
                      value={editStudentPhone}
                      onChange={(e) => setEditStudentPhone(e.target.value)}
                      placeholder="+94 77 123 4567"
                      className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <select
                    aria-label="Student language"
                    value={editStudentLang}
                    onChange={(e) => setEditStudentLang(e.target.value as StudyLanguage)}
                    className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs"
                  >
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.nativeLabel} ({opt.code.toUpperCase()})
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={savingStudentAction}
                    className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {savingStudentAction ? 'Saving...' : 'Save Student Details'}
                  </button>
                </div>
              </form>

              <div className="border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-violet-600" />
                  <span>Account Status &amp; Deletion Controls</span>
                </p>
                <input
                  type="text"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="Audit note / reason for status change"
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
                />
                <div className="flex flex-wrap items-center gap-2">
                  {selectedUserDetails.user.accountStatus !== 'active' && (
                    <button
                      type="button"
                      disabled={savingStudentAction}
                      onClick={() => void handleSetStudentAccountStatus('active')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Reactivate Account</span>
                    </button>
                  )}
                  {selectedUserDetails.user.accountStatus !== 'suspended' && (
                    <button
                      type="button"
                      disabled={savingStudentAction}
                      onClick={() => void handleSetStudentAccountStatus('suspended')}
                      className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <UserX className="w-3.5 h-3.5" />
                      <span>Suspend Account</span>
                    </button>
                  )}
                  {selectedUserDetails.user.accountStatus !== 'pending' && (
                    <button
                      type="button"
                      disabled={savingStudentAction}
                      onClick={() => void handleSetStudentAccountStatus('pending')}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800 hover:bg-amber-50 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Mark Pending
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={savingStudentAction}
                    onClick={() => setConfirmDeleteOpen((prev) => !prev)}
                    className="px-3 py-1.5 rounded-lg border border-red-300 bg-red-50 text-red-700 hover:bg-red-100 font-semibold flex items-center gap-1 cursor-pointer ml-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete Account</span>
                  </button>
                </div>

                {confirmDeleteOpen && (
                  <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2">
                    <p className="font-semibold text-red-900">
                      Permanent Account Deletion ({selectedUserDetails.user.email})
                    </p>
                    <input
                      type="text"
                      value={deleteReason}
                      onChange={(e) => setDeleteReason(e.target.value)}
                      placeholder="Required privacy/deletion request reason"
                      className="w-full px-2.5 py-1.5 border border-red-300 bg-white rounded-lg text-xs"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOpen(false)}
                        className="px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingStudentAction || deleteReason.trim().length < 3}
                        onClick={() => void handleDeleteStudentAccount()}
                        className="px-3 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        Confirm Permanent Delete
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Uploaded Bank Slips & Plan Requests inside Student Details Modal */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-3">
              <p className="text-xs font-semibold text-slate-900">
                Uploaded Bank Slips &amp; Plan Requests
              </p>
              {selectedUserDetails.paymentRequests.length === 0 ? (
                <p className="text-xs text-slate-500">
                  This student has not uploaded any bank slip or paid plan request yet.
                </p>
              ) : (
                <div className="space-y-3 max-h-60 overflow-y-auto">
                  {selectedUserDetails.paymentRequests.map((pr) => {
                    const busy = processingPaymentId === pr.id;
                    return (
                      <div
                        key={`modal-pr-${pr.id}`}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-1">
                          <p className="font-semibold text-slate-900">
                            {pr.planName || pr.planId} · {formatLkr(pr.amountLkr)} ·{' '}
                            <span
                              className={
                                pr.status === 'APPROVED'
                                  ? 'text-emerald-700'
                                  : pr.status === 'REJECTED'
                                    ? 'text-red-700'
                                    : 'text-amber-700'
                              }
                            >
                              {pr.status}
                            </span>
                          </p>
                          <p className="font-mono text-[11px] text-slate-600">
                            Ref: {pr.paymentReference} · Submitted {formatDate(pr.submittedAt)}
                          </p>
                          {pr.transactionNote && (
                            <p className="text-[11px] text-slate-600">{pr.transactionNote}</p>
                          )}
                          {pr.rejectionReason && (
                            <p className="text-[11px] text-red-700">Reason: {pr.rejectionReason}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          {renderBankSlipInline(pr, true)}
                          {pr.status === 'PENDING' && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleApprove(pr)}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                {busy ? 'Activating...' : `Approve & Give ${pr.planName || 'Premium'}`}
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setRejectTarget(pr);
                                  setRejectReason('');
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-red-200 bg-white text-red-700 hover:bg-red-50 font-semibold disabled:opacity-50 cursor-pointer"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-3 border border-slate-200 rounded-xl p-4">
              <p className="text-xs font-semibold text-slate-900">
                Privileged Subscription Controls (Audit-Logged)
              </p>
              <input
                type="text"
                value={manageNote}
                onChange={(e) => setManageNote(e.target.value)}
                placeholder="Audit reason / reference note"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={updatingUserSub}
                  onClick={() => void handleUserSubAction('activate_monthly')}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Give Premium Plan (Rs. 500/mo · 30d)
                </button>
                <button
                  type="button"
                  disabled={updatingUserSub}
                  onClick={() => void handleUserSubAction('activate_yearly')}
                  className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Give Premium Yearly (Rs. 5,000/yr · 365d)
                </button>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={extendDays}
                    onChange={(e) => setExtendDays(Number(e.target.value) || 30)}
                    className="w-16 px-2 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={updatingUserSub}
                    onClick={() => void handleUserSubAction('extend_days')}
                    className="px-3 py-1.5 rounded-lg border border-blue-200 text-blue-700 hover:bg-blue-50 text-xs font-semibold cursor-pointer"
                  >
                    Extend Days
                  </button>
                </div>
                <button
                  type="button"
                  disabled={updatingUserSub}
                  onClick={() => void handleUserSubAction('deactivate_free')}
                  className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                >
                  Deactivate to Free
                </button>
                {selectedUserDetails.subscription.tier === 'PREMIUM' && (
                  <button
                    type="button"
                    disabled={updatingUserSub}
                    onClick={() => void handleSimulateExpiry()}
                    className="px-3 py-1.5 rounded-lg border border-amber-300 text-amber-800 hover:bg-amber-50 text-xs font-semibold cursor-pointer"
                  >
                    Simulate Expiry (Test)
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="border border-slate-200 rounded-xl p-4 space-y-2 max-h-56 overflow-y-auto">
                <p className="font-semibold text-slate-900">Payment &amp; Subscription History</p>
                {selectedUserDetails.paymentHistory.length === 0 ? (
                  <p className="text-slate-500">No events recorded.</p>
                ) : (
                  selectedUserDetails.paymentHistory.map((h) => (
                    <div key={h.id} className="border-t border-slate-100 pt-2">
                      <p className="font-medium text-slate-800">
                        {h.eventType} · {h.status} · {formatDate(h.createdAt)}
                      </p>
                      <p className="text-slate-500">{h.notes}</p>
                    </div>
                  ))
                )}
              </div>

              <div className="border border-slate-200 rounded-xl p-4 space-y-2 max-h-56 overflow-y-auto">
                <p className="font-semibold text-slate-900">Account Activity History</p>
                {(selectedUserDetails.activityLogs ?? []).length === 0 ? (
                  <p className="text-slate-500">No account activity recorded yet.</p>
                ) : (
                  (selectedUserDetails.activityLogs ?? []).map((act) => (
                    <div key={act.id} className="border-t border-slate-100 pt-2">
                      <p className="font-mono font-semibold text-blue-700">
                        {act.action} · {formatDate(act.createdAt)}
                      </p>
                      <p className="text-slate-500 text-[11px]">
                        {new Date(act.createdAt).toLocaleTimeString()}
                      </p>
                    </div>
                  ))
                )}
              </div>

              <div className="border border-slate-200 rounded-xl p-4 space-y-2 max-h-56 overflow-y-auto">
                <p className="font-semibold text-slate-900">Admin Audit History</p>
                {selectedUserDetails.auditLogs.length === 0 ? (
                  <p className="text-slate-500">No admin actions recorded for this student.</p>
                ) : (
                  selectedUserDetails.auditLogs.map((l) => (
                    <div key={l.id} className="border-t border-slate-100 pt-2">
                      <p className="font-mono font-semibold text-violet-700">
                        {l.actionType} · {formatDate(l.createdAt)}
                      </p>
                      <p className="text-slate-500">By {l.adminEmail}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Secure Bank Slip Verification Modal */}
      {previewUrl && previewPayment && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h4 className="font-display text-sm font-semibold text-slate-900">
                  Bank Slip &amp; Plan Verification — {previewPayment.fullName}
                </h4>
                <p className="text-xs text-slate-600 mt-0.5">
                  {previewPayment.email} · Requested: <strong>{previewPayment.planName}</strong> ({formatLkr(previewPayment.amountLkr)}) · Ref:{' '}
                  <span className="font-mono">{previewPayment.paymentReference}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreviewUrl(null);
                  setPreviewPayment(null);
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-[62vh] overflow-auto flex items-center justify-center bg-slate-50 rounded-xl p-3">
              {previewPayment.receiptMimeType === 'application/pdf' ? (
                <iframe
                  src={previewUrl}
                  title="Student Bank Slip PDF"
                  className="w-full h-[55vh] rounded-lg border border-slate-200"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt="Student uploaded bank slip"
                  className="max-h-[58vh] object-contain rounded-lg"
                />
              )}
            </div>
            {previewPayment.status === 'PENDING' && (
              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={processingPaymentId === previewPayment.id}
                  onClick={() => {
                    const target = previewPayment;
                    setPreviewUrl(null);
                    setPreviewPayment(null);
                    setRejectTarget(target);
                    setRejectReason('');
                  }}
                  className="px-3.5 py-2 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                >
                  Reject Bank Slip
                </button>
                <button
                  type="button"
                  disabled={processingPaymentId === previewPayment.id}
                  onClick={() => void handleApprove(previewPayment)}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {processingPaymentId === previewPayment.id
                    ? 'Activating...'
                    : `Approve & Give ${previewPayment.planName}`}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
