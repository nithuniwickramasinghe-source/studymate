import type {
  AccountStatus,
  AdminAuditLogRow,
  AdminNotificationItem,
  AdminOverviewStats,
  AdminProfile,
  AdminStudentRow,
  AppNotification,
  ChatMessage,
  DifficultyLevel,
  Flashcard,
  FlashcardCategory,
  FlashcardCollection,
  NoteSummary,
  PaymentHistoryEntry,
  PaymentRequestItem,
  PlanId,
  ProgressOverview,
  QuestionType,
  QuizEvaluationItem,
  StudentActivityLogRow,
  StudentSubscriptionState,
  StudyLanguage,
  StudyMaterial,
  StudyQuiz,
  StudyRecommendation,
  SubscriptionPlanInfo,
  SummaryLength,
  TutorMode,
  UserProfile,
} from './types';

let memoryToken: string | null = null;
let memoryAdminToken: string | null = null;

export class PlanLimitError extends Error {
  upgradeRequired = true;
  constructor(message: string) {
    super(message);
    this.name = 'PlanLimitError';
  }
}

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setAdminToken(token: string | null): void {
  memoryAdminToken = token;
}

export function getAdminToken(): string | null {
  return memoryAdminToken;
}

async function apiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const payload = data as { error?: string; upgradeRequired?: boolean; code?: string };
    const msg = payload.error || `Request failed (${res.status})`;
    if (res.status === 402 || payload.upgradeRequired || payload.code === 'PLAN_LIMIT_REACHED') {
      throw new PlanLimitError(msg);
    }
    throw new Error(msg);
  }
  return data as T;
}

async function adminApiRequest<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (memoryAdminToken) {
    headers.set('Authorization', `Bearer ${memoryAdminToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Admin request failed (${res.status})`);
  }
  return data as T;
}

export async function registerStudent(payload: {
  name: string;
  email: string;
  phone?: string;
  password: string;
  preferredLanguage: StudyLanguage;
}): Promise<{ ok: boolean; user: UserProfile }> {
  return apiRequest<{ ok: boolean; user: UserProfile }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function loginStudent(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: UserProfile }> {
  const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(res.token);
  return res;
}

export async function loginWithFirebaseGoogle(payload: {
  idToken: string;
  preferredLanguage?: StudyLanguage;
}): Promise<{ token: string; user: UserProfile }> {
  const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/firebase-google', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAuthToken(res.token);
  return res;
}

export async function logoutStudent(): Promise<void> {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } finally {
    setAuthToken(null);
  }
}

export async function fetchMyProfile(): Promise<{
  user: UserProfile;
  subscription: StudentSubscriptionState['subscription'];
  activityLogs: StudentActivityLogRow[];
}> {
  return apiRequest('/api/profile');
}

export async function updateMyProfile(payload: {
  name: string;
  phone: string;
  preferredLanguage: StudyLanguage;
}): Promise<UserProfile> {
  const res = await apiRequest<{ user: UserProfile }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function updatePreferredLanguage(language: StudyLanguage): Promise<void> {
  await apiRequest('/api/profile/language', {
    method: 'PATCH',
    body: JSON.stringify({ language }),
  });
}

export async function fetchMaterials(): Promise<StudyMaterial[]> {
  const res = await apiRequest<{ materials: StudyMaterial[] }>('/api/materials');
  return res.materials;
}

export async function uploadMaterial(formData: FormData): Promise<{
  material: StudyMaterial;
  initialSummary: NoteSummary | null;
  initialCollectionId?: string | null;
  initialFlashcardsCount?: number;
}> {
  return apiRequest<{
    material: StudyMaterial;
    initialSummary: NoteSummary | null;
    initialCollectionId?: string | null;
    initialFlashcardsCount?: number;
  }>('/api/materials/upload', {
    method: 'POST',
    body: formData,
  });
}

export async function createSampleMaterial(language: StudyLanguage): Promise<StudyMaterial> {
  const res = await apiRequest<{ material: StudyMaterial }>('/api/materials/sample', {
    method: 'POST',
    body: JSON.stringify({ language }),
  });
  return res.material;
}

export async function deleteMaterial(id: string): Promise<void> {
  await apiRequest(`/api/materials/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchMaterialFileBlobUrl(id: string): Promise<string> {
  const headers = new Headers();
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }
  const res = await fetch(`/api/materials/${encodeURIComponent(id)}/file`, { headers });
  if (!res.ok) {
    throw new Error('Could not load uploaded file preview.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function summarizeMaterial(
  materialId: string,
  payload: { language: StudyLanguage; lengthMode: SummaryLength; forceRegenerate?: boolean }
): Promise<NoteSummary> {
  const res = await apiRequest<{ summary: NoteSummary }>(
    `/api/materials/${encodeURIComponent(materialId)}/summarize`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
  return res.summary;
}

export async function fetchCollections(): Promise<FlashcardCollection[]> {
  const res = await apiRequest<{ collections: FlashcardCollection[] }>('/api/collections');
  return res.collections;
}

export async function createCollection(payload: {
  title: string;
  subject: string;
  language: StudyLanguage;
}): Promise<FlashcardCollection> {
  const res = await apiRequest<{ collection: FlashcardCollection }>('/api/collections', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.collection;
}

export async function deleteCollection(id: string): Promise<void> {
  await apiRequest(`/api/collections/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchFlashcards(collectionId?: string): Promise<Flashcard[]> {
  const qs = collectionId ? `?collectionId=${encodeURIComponent(collectionId)}` : '';
  const res = await apiRequest<{ flashcards: Flashcard[] }>(`/api/flashcards${qs}`);
  return res.flashcards;
}

export async function generateFlashcards(payload: {
  materialId: string;
  language: StudyLanguage;
  count: number;
  collectionId?: string | null;
  newCollectionTitle?: string;
}): Promise<{ flashcards: Flashcard[]; collectionId: string | null }> {
  return apiRequest<{ flashcards: Flashcard[]; collectionId: string | null }>(
    '/api/flashcards/generate',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function createManualFlashcard(payload: {
  question: string;
  answer: string;
  topic: string;
  cardType?: FlashcardCategory;
  collectionId?: string | null;
  language: StudyLanguage;
}): Promise<Flashcard> {
  const res = await apiRequest<{ flashcard: Flashcard }>('/api/flashcards', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.flashcard;
}

export async function updateFlashcard(
  id: string,
  payload: {
    question?: string;
    answer?: string;
    topic?: string;
    cardType?: FlashcardCategory;
    masteryLevel?: number;
    reviewed?: boolean;
    collectionId?: string | null;
  }
): Promise<Flashcard> {
  const res = await apiRequest<{ flashcard: Flashcard }>(
    `/api/flashcards/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }
  );
  return res.flashcard;
}

export async function deleteFlashcard(id: string): Promise<void> {
  await apiRequest(`/api/flashcards/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchQuizzes(): Promise<StudyQuiz[]> {
  const res = await apiRequest<{ quizzes: StudyQuiz[] }>('/api/quizzes');
  return res.quizzes;
}

export async function generateQuiz(payload: {
  materialId?: string;
  subject?: string;
  language: StudyLanguage;
  difficulty: DifficultyLevel;
  questionTypes: QuestionType[];
  count: number;
  focusTopic?: string;
}): Promise<StudyQuiz> {
  const res = await apiRequest<{ quiz: StudyQuiz }>('/api/quizzes/generate', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return res.quiz;
}

export async function submitQuiz(
  quizId: string,
  answers: Record<string, string>
): Promise<{
  userAnswers: Record<string, string>;
  evaluation: Record<string, QuizEvaluationItem>;
  scorePercent: number;
  overallFeedback: string;
  revisionTopics: string[];
  completedAt: string;
}> {
  return apiRequest(`/api/quizzes/${encodeURIComponent(quizId)}/submit`, {
    method: 'POST',
    body: JSON.stringify({ answers }),
  });
}

export async function deleteQuiz(id: string): Promise<void> {
  await apiRequest(`/api/quizzes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fetchChatHistory(materialId: string): Promise<ChatMessage[]> {
  const res = await apiRequest<{ messages: ChatMessage[] }>(
    `/api/materials/${encodeURIComponent(materialId)}/chat`
  );
  return res.messages;
}

export async function sendChatMessage(
  materialId: string,
  payload: { question: string; language: StudyLanguage; tutorMode?: TutorMode }
): Promise<{ userMessage: ChatMessage; assistantMessage: ChatMessage }> {
  return apiRequest(`/api/materials/${encodeURIComponent(materialId)}/chat`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function translateChatMessage(
  messageId: string,
  targetLanguage: StudyLanguage
): Promise<{
  messageId: string;
  targetLanguage: StudyLanguage;
  translatedText: string;
  translations: Partial<Record<StudyLanguage, string>>;
}> {
  return apiRequest(`/api/chat/${encodeURIComponent(messageId)}/translate`, {
    method: 'POST',
    body: JSON.stringify({ targetLanguage }),
  });
}

export async function clearChatHistory(materialId: string): Promise<void> {
  await apiRequest(`/api/materials/${encodeURIComponent(materialId)}/chat`, { method: 'DELETE' });
}

function getLocalTodayDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function fetchProgress(): Promise<ProgressOverview> {
  const today = encodeURIComponent(getLocalTodayDate());
  return apiRequest<ProgressOverview>(`/api/progress?today=${today}`);
}

export async function updateDailyStudyGoal(goalMinutes: number): Promise<ProgressOverview> {
  const res = await apiRequest<{ ok: boolean; overview: ProgressOverview }>(
    '/api/progress/daily-goal',
    {
      method: 'PUT',
      body: JSON.stringify({ goalMinutes, today: getLocalTodayDate() }),
    }
  );
  return res.overview;
}

export async function logDailyStudyMinutes(payload: {
  minutes: number;
  mode?: 'add' | 'set';
  date?: string;
}): Promise<ProgressOverview> {
  const res = await apiRequest<{ ok: boolean; overview: ProgressOverview }>(
    '/api/progress/daily-goal/log',
    {
      method: 'POST',
      body: JSON.stringify({
        minutes: payload.minutes,
        mode: payload.mode ?? 'add',
        date: payload.date ?? getLocalTodayDate(),
      }),
    }
  );
  return res.overview;
}

export async function markMaterialReviewed(materialId: string): Promise<ProgressOverview> {
  const res = await apiRequest<{ ok: boolean; overview: ProgressOverview }>(
    `/api/progress/materials/${encodeURIComponent(materialId)}/review`,
    {
      method: 'POST',
      body: JSON.stringify({ today: getLocalTodayDate() }),
    }
  );
  return res.overview;
}

export async function fetchStudyRecommendations(
  language: StudyLanguage
): Promise<StudyRecommendation[]> {
  const res = await apiRequest<{ recommendations: StudyRecommendation[] }>(
    '/api/progress/recommendations',
    {
      method: 'POST',
      body: JSON.stringify({ language }),
    }
  );
  return res.recommendations;
}

// ============================================================================
// Subscription, Manual Payment, Notifications & Receipt Helpers
// ============================================================================

export interface StudentBillingPayload extends StudentSubscriptionState {
  plans: SubscriptionPlanInfo[];
  paymentRequests: PaymentRequestItem[];
  paymentHistory: PaymentHistoryEntry[];
  notifications: AppNotification[];
  unreadCount: number;
}

export async function fetchPublicPlans(): Promise<SubscriptionPlanInfo[]> {
  const res = await apiRequest<{ plans: SubscriptionPlanInfo[] }>('/api/plans');
  return res.plans;
}

export async function fetchStudentBilling(): Promise<StudentBillingPayload> {
  return apiRequest<StudentBillingPayload>('/api/subscription');
}

export async function generateUniquePaymentReference(): Promise<string> {
  const res = await apiRequest<{ paymentReference: string }>('/api/subscription/reference');
  return res.paymentReference;
}

export async function submitManualPayment(formData: FormData): Promise<{
  message: string;
  billing: StudentBillingPayload;
}> {
  return apiRequest<{ message: string; billing: StudentBillingPayload }>(
    '/api/subscription/payments',
    {
      method: 'POST',
      body: formData,
    }
  );
}

export async function cancelFutureRenewal(): Promise<StudentBillingPayload> {
  const res = await apiRequest<{ ok: boolean; billing: StudentBillingPayload }>(
    '/api/subscription/cancel-renewal',
    { method: 'POST' }
  );
  return res.billing;
}

export async function markNotificationRead(id: string): Promise<void> {
  await apiRequest(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
}

export async function markAllNotificationsRead(): Promise<void> {
  await apiRequest('/api/notifications/read-all', { method: 'POST' });
}

export async function fetchReceiptBlobUrl(
  paymentRequestId: string,
  useAdminToken = false
): Promise<string> {
  const token = useAdminToken ? memoryAdminToken : memoryToken;
  const res = await fetch(`/api/receipts/${encodeURIComponent(paymentRequestId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || 'Unable to load payment receipt.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

// ============================================================================
// Administrator Portal API Helpers
// ============================================================================

export async function fetchAdminStatus(): Promise<{
  needsBootstrap: boolean;
  envAdminConfigured: boolean;
}> {
  return adminApiRequest('/api/admin/status');
}

export async function bootstrapFirstAdmin(payload: {
  name?: string;
  email: string;
  password: string;
}): Promise<{ token: string; admin: AdminProfile }> {
  const res = await adminApiRequest<{ token: string; admin: AdminProfile }>('/api/admin/bootstrap', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAdminToken(res.token);
  return res;
}

export async function loginAdmin(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; admin: AdminProfile }> {
  const res = await adminApiRequest<{ token: string; admin: AdminProfile }>('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setAdminToken(res.token);
  return res;
}

export async function fetchAdminMe(): Promise<AdminProfile> {
  const res = await adminApiRequest<{ admin: AdminProfile }>('/api/admin/me');
  return res.admin;
}

export async function logoutAdmin(): Promise<void> {
  try {
    if (memoryAdminToken) {
      await adminApiRequest('/api/admin/logout', { method: 'POST' });
    }
  } finally {
    setAdminToken(null);
  }
}

export async function fetchAdminOverview(): Promise<AdminOverviewStats> {
  const res = await adminApiRequest<{ overview: AdminOverviewStats }>('/api/admin/overview');
  return res.overview;
}

export async function fetchAdminPayments(
  status?: 'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'
): Promise<PaymentRequestItem[]> {
  const query = status && status !== 'ALL' ? `?status=${encodeURIComponent(status)}` : '';
  const res = await adminApiRequest<{ payments: PaymentRequestItem[] }>(`/api/admin/payments${query}`);
  return res.payments;
}

export async function approvePaymentRequest(paymentId: string): Promise<{
  ok: boolean;
  expiryDate: string;
  startDate: string;
  payment: {
    id: string;
    userId: string;
    planId: PlanId;
    planName: string;
    amountLkr: number;
    status: 'APPROVED';
    reviewedByAdminEmail: string;
    reviewedAt: string;
  };
  subscription: {
    userId: string;
    planId: PlanId;
    planName: string;
    tier: 'PREMIUM';
    status: 'active';
    paymentStatus: 'approved';
    startDate: string;
    expiryDate: string;
    cancelAtPeriodEnd: boolean;
  };
}> {
  return adminApiRequest(`/api/admin/payments/${encodeURIComponent(paymentId)}/approve`, {
    method: 'POST',
  });
}

export async function rejectPaymentRequest(
  paymentId: string,
  reason: string
): Promise<{
  ok: boolean;
  payment: {
    id: string;
    userId: string;
    status: 'REJECTED';
    rejectionReason: string;
    reviewedByAdminEmail: string;
    reviewedAt: string;
  };
  subscription: {
    userId: string;
    paymentStatus: 'rejected';
  };
}> {
  return adminApiRequest(`/api/admin/payments/${encodeURIComponent(paymentId)}/reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function fetchAdminUsers(
  searchQuery = '',
  signedInOnly = false,
  signedInScope?: 'all' | 'active' | 'ever'
): Promise<AdminStudentRow[]> {
  const params = new URLSearchParams();
  if (searchQuery.trim()) params.set('q', searchQuery.trim());
  const scope = signedInScope ?? (signedInOnly ? 'active' : 'all');
  if (scope !== 'all') {
    params.set('signedInScope', scope);
  }
  const qs = params.toString();
  const res = await adminApiRequest<{ users: AdminStudentRow[] }>(`/api/admin/users${qs ? `?${qs}` : ''}`);
  return res.users;
}

export async function fetchAdminUserDetails(userId: string): Promise<{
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
}> {
  return adminApiRequest(`/api/admin/users/${encodeURIComponent(userId)}/details`);
}

export async function adminUpdateStudentProfile(
  userId: string,
  payload: {
    name: string;
    phone: string;
    preferredLanguage: StudyLanguage;
    note?: string;
  }
): Promise<{
  ok: boolean;
  user: {
    id: string;
    name: string;
    email: string;
    phone: string;
    preferredLanguage: StudyLanguage;
  };
}> {
  return adminApiRequest(`/api/admin/students/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function adminSetStudentAccountStatus(
  userId: string,
  payload: {
    accountStatus: AccountStatus;
    reason?: string;
  }
): Promise<{ ok: boolean; accountStatus: AccountStatus }> {
  return adminApiRequest(`/api/admin/students/${encodeURIComponent(userId)}/status`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function adminDeleteStudent(
  userId: string,
  reason: string
): Promise<{ ok: boolean; deletedUserId: string; deletedEmail: string }> {
  return adminApiRequest(`/api/admin/students/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    body: JSON.stringify({ reason }),
  });
}

export async function updateAdminUserSubscription(
  userId: string,
  payload: {
    action: 'activate_monthly' | 'activate_yearly' | 'deactivate_free' | 'extend_days';
    days?: number;
    note: string;
  }
): Promise<{ ok: boolean; state: StudentSubscriptionState }> {
  return adminApiRequest(`/api/admin/users/${encodeURIComponent(userId)}/subscription`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function simulateAdminUserExpiry(
  userId: string
): Promise<{ ok: boolean; state: StudentSubscriptionState }> {
  return adminApiRequest(`/api/admin/users/${encodeURIComponent(userId)}/simulate-expiry`, {
    method: 'POST',
  });
}

export async function fetchAdminAuditLogs(): Promise<AdminAuditLogRow[]> {
  const res = await adminApiRequest<{ logs: AdminAuditLogRow[] }>('/api/admin/audit-logs');
  return res.logs;
}

export async function fetchAdminNotifications(): Promise<{
  notifications: AdminNotificationItem[];
  unreadCount: number;
}> {
  return adminApiRequest('/api/admin/notifications');
}

export async function markAdminNotificationRead(id: string): Promise<void> {
  await adminApiRequest(`/api/admin/notifications/${encodeURIComponent(id)}/read`, {
    method: 'POST',
  });
}

export async function markAllAdminNotificationsRead(): Promise<void> {
  await adminApiRequest('/api/admin/notifications/read-all', { method: 'POST' });
}

export type { PlanId };

