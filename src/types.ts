export type StudyLanguage = 'en' | 'si' | 'ta';

export type SummaryLength = 'short' | 'medium' | 'detailed';

export type QuestionType = 'mcq' | 'short' | 'long' | 'structured' | 'true_false' | 'fill_blank';

export type DifficultyLevel = 'easy' | 'medium' | 'hard';

export type SourceType = 'pdf' | 'docx' | 'pptx' | 'image' | 'handwritten' | 'text';

export type AccountStatus = 'active' | 'suspended' | 'pending';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone?: string;
  preferredLanguage: StudyLanguage;
  accountStatus?: AccountStatus;
  lastSignInAt?: string | null;
  signInCount?: number;
  createdAt: string;
}

export interface StudentActivityLogRow {
  id: string;
  userId: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface DocumentSectionItem {
  section: string;
  keyTakeaway: string;
}

export interface StudyMaterial {
  id: string;
  userId: string;
  title: string;
  subject: string;
  primaryTopic: string;
  sourceType: SourceType;
  originalFilename: string | null;
  mimeType: string | null;
  hasFile: boolean;
  extractedText: string;
  language: StudyLanguage;
  topics: string[];
  structure: DocumentSectionItem[];
  createdAt: string;
}

export interface KeyDefinition {
  term: string;
  definition: string;
  originalTerm?: string;
}

export interface DateFormulaFact {
  category: 'date' | 'formula' | 'fact';
  label: string;
  detail: string;
}

export interface NoteSummary {
  id: string;
  materialId: string;
  language: StudyLanguage;
  lengthMode: SummaryLength;
  identifiedSubject: string;
  identifiedTopic: string;
  structureOutline: DocumentSectionItem[];
  summaryText: string;
  importantPoints: string[];
  definitions: KeyDefinition[];
  datesFormulasFacts: DateFormulaFact[];
  createdAt: string;
}

export interface FlashcardCollection {
  id: string;
  userId: string;
  title: string;
  subject: string;
  language: StudyLanguage;
  cardCount?: number;
  masteredCount?: number;
  createdAt: string;
}

export type FlashcardCategory = 'definition' | 'concept' | 'fact' | 'formula' | 'event';

export interface Flashcard {
  id: string;
  userId: string;
  collectionId: string | null;
  materialId: string | null;
  language: StudyLanguage;
  cardType: FlashcardCategory;
  question: string;
  answer: string;
  topic: string;
  masteryLevel: number; // 0 = new, 1 = need practice, 2 = know
  timesReviewed: number;
  intervalDays?: number;
  nextReviewAt?: string | null;
  lastReviewedAt?: string | null;
  createdAt: string;
}

export interface QuizQuestion {
  id: string;
  type: QuestionType;
  topic: string;
  question: string;
  options?: string[];
  correctAnswer: string;
  explanation: string;
  beyondUploadedNotes?: boolean;
  noteGroundingNote?: string;
  sourceNoteTitle?: string;
}

export interface QuizEvaluationItem {
  isCorrect: boolean;
  score: number; // 0 to 1
  feedback: string;
  mistakeExplanation?: string;
}

export interface StudyQuiz {
  id: string;
  userId: string;
  materialId: string | null;
  subject?: string;
  topicFilter?: string | null;
  title: string;
  language: StudyLanguage;
  difficulty: DifficultyLevel;
  questions: QuizQuestion[];
  userAnswers: Record<string, string> | null;
  evaluation: Record<string, QuizEvaluationItem> | null;
  overallFeedback?: string | null;
  revisionTopics?: string[];
  scorePercent: number | null;
  completedAt: string | null;
  createdAt: string;
}

export interface TopicProgressItem {
  id: string;
  materialId: string | null;
  materialTitle?: string;
  topic: string;
  attempts: number;
  correctCount: number;
  lastScore: number;
  accuracyPercent: number;
  needsRevision: boolean;
  updatedAt: string;
}

export interface StudyRecommendation {
  topic: string;
  reason: string;
  suggestedAction: string;
  priority: 'high' | 'medium' | 'low';
}

export interface SpacedRepetitionReminder {
  materialId: string;
  title: string;
  subject: string;
  primaryTopic: string;
  reviewStage: number;
  intervalDays: number;
  dueCardsCount: number;
  needPracticeCardsCount: number;
  nextReviewAt: string;
  lastReviewedAt: string | null;
  isDueNow: boolean;
  urgency: 'due_now' | 'upcoming';
}

export interface RevisionScheduleItem {
  id: string;
  dayBucket: 'today' | 'tomorrow' | 'upcoming';
  scheduledDate: string;
  title: string;
  subject: string;
  topic: string;
  materialId: string | null;
  actionType: 'flashcards' | 'quiz' | 'summary';
  reason: string;
  intervalLabel: string;
  priority: 'high' | 'medium' | 'low';
}

export interface DailyStudyGoalDay {
  date: string;
  minutesStudied: number;
  goalMinutes: number;
  goalMet: boolean;
}

export interface DailyStudyGoalStats {
  goalMinutes: number;
  todayMinutes: number;
  todayDate: string;
  completionPercent: number;
  remainingMinutes: number;
  streakDays: number;
  weeklyTotalMinutes: number;
  weeklyGoalMetDays: number;
  history: DailyStudyGoalDay[];
}

export interface ProgressOverview {
  totalMaterials: number;
  completedSummaries: number;
  totalFlashcards: number;
  studiedFlashcards: number;
  flashcardReviews: number;
  masteredFlashcards: number;
  dueFlashcardsCount: number;
  questionsAnswered: number;
  quizzesCompleted: number;
  averageScorePercent: number;
  topicProgress: TopicProgressItem[];
  weakTopics: TopicProgressItem[];
  spacedReminders: SpacedRepetitionReminder[];
  revisionSchedule: RevisionScheduleItem[];
  recommendations: StudyRecommendation[];
  recentQuizzes: Array<{
    id: string;
    title: string;
    difficulty: DifficultyLevel;
    language: StudyLanguage;
    scorePercent: number;
    completedAt: string;
  }>;
  dailyStudyGoal: DailyStudyGoalStats;
}

export type TutorMode = 'balanced' | 'simple' | 'step_by_step' | 'example';

export interface ChatMessage {
  id: string;
  materialId: string;
  role: 'user' | 'assistant';
  language: StudyLanguage;
  content: string;
  translations?: Partial<Record<StudyLanguage, string>>;
  createdAt: string;
}

export type MembershipTier = 'FREE' | 'PREMIUM';
export type PlanId = 'free' | 'premium_monthly' | 'premium_yearly';
export type PaymentRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface SubscriptionPlanInfo {
  id: PlanId;
  code: string;
  name: string;
  tier: MembershipTier;
  billingCycle: 'monthly' | 'yearly';
  priceLkr: number;
  durationDays: number;
  summariesLimit: number;
  flashcardsLimit: number;
  quizzesLimit: number;
  notesLimit: number;
  assistantMode: 'basic' | 'advanced';
  priorityProcessing: boolean;
  features: string[];
}

export interface StudentSubscriptionState {
  subscription: {
    id: string;
    userId: string;
    planId: PlanId;
    planName: string;
    tier: MembershipTier;
    status: 'active' | 'expired' | 'cancelled';
    paymentStatus: 'none' | 'pending' | 'approved' | 'rejected';
    startDate: string;
    expiryDate: string | null;
    cancelAtPeriodEnd: boolean;
    daysRemaining: number | null;
  };
  plan: Omit<SubscriptionPlanInfo, 'durationDays' | 'features'>;
  usage: {
    periodYm: string;
    summariesUsed: number;
    summariesLimit: number;
    flashcardsUsed: number;
    flashcardsLimit: number;
    quizzesUsed: number;
    quizzesLimit: number;
    notesCount: number;
    notesLimit: number;
  };
}

export interface PaymentRequestItem {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  planId: PlanId;
  planName?: string;
  amountLkr: number;
  paymentReference: string;
  transactionNote: string;
  receiptFilename: string | null;
  receiptMimeType: string | null;
  hasReceipt: boolean;
  status: PaymentRequestStatus;
  rejectionReason: string | null;
  reviewedByAdminEmail: string | null;
  reviewedAt: string | null;
  submittedAt: string;
}

export interface PaymentHistoryEntry {
  id: string;
  userId: string;
  paymentRequestId: string | null;
  planId: string;
  amountLkr: number;
  paymentReference: string | null;
  eventType: string;
  status: string;
  notes: string;
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface AdminProfile {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface AdminRecentStudentSummary {
  id: string;
  name: string;
  email: string;
  phone: string;
  accountStatus: AccountStatus;
  tier: MembershipTier;
  planName: string;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface AdminOverviewStats {
  totalUsers: number;
  newRegistrationsThisMonth: number;
  signedInUsers: number;
  everSignedInUsers: number;
  totalFreeUsers: number;
  totalPremiumUsers: number;
  activeAccounts: number;
  suspendedAccounts: number;
  pendingAccounts: number;
  pendingPayments: number;
  approvedPayments: number;
  rejectedPayments: number;
  activeSubscriptions: number;
  expiredSubscriptions: number;
  monthlyRevenueLkr: number;
  totalRevenueLkr: number;
  signedInPlanBreakdown?: {
    free: number;
    premiumMonthly: number;
    premiumYearly: number;
  };
  recentStudents?: AdminRecentStudentSummary[];
  unreadAdminNotifications?: number;
}

export interface AdminNotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  userId: string | null;
  paymentRequestId: string | null;
  planId: string | null;
  amountLkr: number;
  isRead: boolean;
  createdAt: string;
}

export interface AdminStudentRow {
  id: string;
  name: string;
  email: string;
  phone: string;
  accountStatus: AccountStatus;
  preferredLanguage: StudyLanguage;
  createdAt: string;
  isSignedIn: boolean;
  hasSignedIn: boolean;
  activeSessionsCount: number;
  lastSignInAt: string | null;
  signInCount: number;
  planId: PlanId;
  planName: string;
  tier: MembershipTier;
  subscriptionStatus: string;
  paymentStatus: string;
  startDate: string;
  expiryDate: string | null;
  cancelAtPeriodEnd: boolean;
  summariesUsed: number;
  flashcardsUsed: number;
  quizzesUsed: number;
  notesCount: number;
  dailyStudyGoalMinutes: number;
  todayStudyMinutes: number;
  completedQuizzesCount: number;
  averageQuizScorePercent: number;
  totalFlashcardsCount: number;
}

export interface AdminAuditLogRow {
  id: string;
  adminId: string;
  adminEmail: string;
  actionType: string;
  targetUserId: string | null;
  targetUserEmail?: string | null;
  targetPaymentRequestId: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

