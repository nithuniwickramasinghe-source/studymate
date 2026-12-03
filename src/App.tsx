import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  FileText,
  Globe,
  Layers,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  Phone,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  createSampleMaterial,
  deleteMaterial,
  fetchMaterials,
  fetchMyProfile,
  fetchStudentBilling,
  logoutAdmin,
  logoutStudent,
  markNotificationRead,
  updateMyProfile,
  updatePreferredLanguage,
  type StudentBillingPayload,
} from './api';
import { AuthScreen } from './components/AuthScreen';
import { UploadPanel } from './components/UploadPanel';
import { SummarizerView } from './components/SummarizerView';
import { FlashcardsView } from './components/FlashcardsView';
import { QuizView } from './components/QuizView';
import { AssistantView } from './components/AssistantView';
import { ProgressView } from './components/ProgressView';
import { PricingUpgradeView } from './components/PricingUpgradeView';
import { useFirebase } from './components/FirebaseProvider';
import { AdminDashboardView } from './components/AdminDashboardView';
import { LANGUAGE_OPTIONS, UI_COPY } from './i18n';
import type {
  NoteSummary,
  StudentActivityLogRow,
  StudyLanguage,
  StudyMaterial,
  UserProfile,
} from './types';

function isAdminPath(pathname: string): boolean {
  return (
    pathname === '/admin/students' ||
    pathname.startsWith('/admin/students/') ||
    pathname === '/admin'
  );
}

type WorkspaceTab =
  | 'library'
  | 'summarizer'
  | 'flashcards'
  | 'practice'
  | 'assistant'
  | 'progress'
  | 'plans';

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [language, setLanguage] = useState<StudyLanguage>('en');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('library');
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [selectedMaterialId, setSelectedMaterialId] = useState<string | null>(null);
  const [showUploadPanel, setShowUploadPanel] = useState(false);
  const [loadingMaterials, setLoadingMaterials] = useState(false);
  const [loadingSample, setLoadingSample] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [emptyBannerFailed, setEmptyBannerFailed] = useState(false);
  const [focusTopicForQuiz, setFocusTopicForQuiz] = useState<string | null>(null);
  const [preloadedSummary, setPreloadedSummary] = useState<NoteSummary | null>(null);
  const [preloadedCollectionId, setPreloadedCollectionId] = useState<string | null>(null);
  const [autoFlashcardNotice, setAutoFlashcardNotice] = useState<{
    materialId: string;
    collectionId: string;
    count: number;
  } | null>(null);
  const [billing, setBilling] = useState<StudentBillingPayload | null>(null);
  const [showAdminPortal, setShowAdminPortal] = useState(() =>
    typeof window !== 'undefined' ? isAdminPath(window.location.pathname) : false
  );
  const [adminInitialTab, setAdminInitialTab] = useState<'overview' | 'students'>(() =>
    typeof window !== 'undefined' && window.location.pathname.includes('/admin/students')
      ? 'students'
      : 'overview'
  );

  // Personal student profile modal state (only own permitted fields)
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileLang, setProfileLang] = useState<StudyLanguage>('en');
  const [profileLogs, setProfileLogs] = useState<StudentActivityLogRow[]>([]);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSavedNotice, setProfileSavedNotice] = useState<string | null>(null);

  const AUTHORIZED_ADMIN_EMAIL = 'nithuniwickramasinghe@gmail.com';
  const isAuthorizedAdminUser = Boolean(
    user && user.email.trim().toLowerCase() === AUTHORIZED_ADMIN_EMAIL
  );

  useEffect(() => {
    const onPopState = () => {
      const onAdmin = isAdminPath(window.location.pathname);
      setShowAdminPortal(onAdmin);
      if (window.location.pathname.includes('/admin/students')) {
        setAdminInitialTab('students');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openAdminPortalView = (tab: 'overview' | 'students' = 'students') => {
    setAdminInitialTab(tab);
    setShowAdminPortal(true);
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/admin/students')) {
      window.history.pushState({}, '', '/admin/students');
    }
  };

  const closeAdminPortalView = () => {
    setShowAdminPortal(false);
    if (typeof window !== 'undefined' && isAdminPath(window.location.pathname)) {
      window.history.pushState({}, '', '/');
    }
  };

  const copy = UI_COPY[language];

  const loadBilling = async () => {
    try {
      const data = await fetchStudentBilling();
      setBilling(data);
    } catch {
      // non-blocking
    }
  };

  const loadMaterials = async () => {
    setLoadingMaterials(true);
    try {
      const list = await fetchMaterials();
      setMaterials(list);
      if (list.length > 0 && !selectedMaterialId) {
        setSelectedMaterialId(list[0].id);
      }
    } catch {
      // handled gracefully
    } finally {
      setLoadingMaterials(false);
    }
  };

  useEffect(() => {
    if (user) {
      setLanguage(user.preferredLanguage);
      void loadMaterials();
      void loadBilling();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    if (!user || showAdminPortal) return;
    void loadBilling();
    const handleFocus = () => {
      void loadBilling();
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('focus', handleFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, activeTab, showAdminPortal]);

  const hasPendingStudentPayment = Boolean(
    billing?.subscription.paymentStatus === 'pending' ||
      billing?.paymentRequests.some((r) => r.status === 'PENDING')
  );

  useEffect(() => {
    if (!user || showAdminPortal || !hasPendingStudentPayment) return;
    const interval = window.setInterval(() => {
      void loadBilling();
    }, 2500);
    return () => {
      window.clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, showAdminPortal, hasPendingStudentPayment]);

  const { signOutFirebase, syncProfileToFirestore, syncStudyNoteToFirestore } = useFirebase();

  const handleLanguageChange = async (nextLang: StudyLanguage) => {
    setLanguage(nextLang);
    if (user) {
      setUser({ ...user, preferredLanguage: nextLang });
      try {
        await updatePreferredLanguage(nextLang);
        void syncProfileToFirestore({
          displayName: user.name,
          email: user.email,
          phone: user.phone || '',
          preferredLanguage: nextLang,
        }).catch(() => undefined);
      } catch {
        // non-blocking
      }
    }
  };

  const handleLogout = async () => {
    await logoutStudent();
    await logoutAdmin();
    await signOutFirebase().catch(() => undefined);
    setShowAdminPortal(false);
    setUser(null);
    setMaterials([]);
    setBilling(null);
    setSelectedMaterialId(null);
    setActiveTab('library');
  };

  const handleCreateSample = async () => {
    setLoadingSample(true);
    try {
      const created = await createSampleMaterial(language);
      setMaterials((prev) => [created, ...prev]);
      setSelectedMaterialId(created.id);
      void syncStudyNoteToFirestore({
        noteId: created.id,
        title: created.title,
        subject: created.subject,
        preferredLanguage: language,
      }).catch(() => undefined);
      void loadBilling();
    } finally {
      setLoadingSample(false);
    }
  };

  const handleDeleteMaterial = async (id: string) => {
    await deleteMaterial(id);
    const next = materials.filter((m) => m.id !== id);
    setMaterials(next);
    if (selectedMaterialId === id) {
      setSelectedMaterialId(next[0]?.id ?? null);
    }
    void loadBilling();
  };

  const openStudentProfileModal = async () => {
    if (!user) return;
    setProfileName(user.name);
    setProfilePhone(user.phone || '');
    setProfileLang(language);
    setProfileError(null);
    setProfileSavedNotice(null);
    setShowProfileModal(true);
    setLoadingProfile(true);
    try {
      const res = await fetchMyProfile();
      setUser(res.user);
      setProfileName(res.user.name);
      setProfilePhone(res.user.phone || '');
      setProfileLang(res.user.preferredLanguage);
      setProfileLogs(res.activityLogs);
    } catch {
      // keep current state gracefully
    } finally {
      setLoadingProfile(false);
    }
  };

  const handleSaveStudentProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileError(null);
    setProfileSavedNotice(null);
    try {
      const updated = await updateMyProfile({
        name: profileName.trim(),
        phone: profilePhone.trim(),
        preferredLanguage: profileLang,
      });
      setUser(updated);
      setLanguage(updated.preferredLanguage);
      void syncProfileToFirestore({
        displayName: updated.name,
        email: updated.email,
        phone: updated.phone || '',
        preferredLanguage: updated.preferredLanguage,
      }).catch(() => undefined);
      setProfileSavedNotice('Your profile has been permanently updated.');
      const res = await fetchMyProfile().catch(() => null);
      if (res) setProfileLogs(res.activityLogs);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  if (showAdminPortal && user && !isAuthorizedAdminUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-red-200 rounded-2xl p-7 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            Access Denied — Admin Only
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed">
            The <span className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">/admin/students</span> portal is strictly restricted to verified administrators. Ordinary student accounts cannot view other students or admin records.
          </p>
          <button
            type="button"
            onClick={closeAdminPortalView}
            className="w-full py-2.5 px-4 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white text-sm font-semibold cursor-pointer"
          >
            Return to My Student Workspace
          </button>
        </div>
      </div>
    );
  }

  if (showAdminPortal && (!user || isAuthorizedAdminUser)) {
    return (
      <AdminDashboardView
        initialTab={adminInitialTab}
        onBackToApp={() => {
          closeAdminPortalView();
          if (user) {
            void loadBilling();
          }
        }}
      />
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(u) => setUser(u)}
        onOpenAdmin={() => openAdminPortalView('students')}
      />
    );
  }

  const navItems: Array<{ id: WorkspaceTab; label: string; icon: React.ReactNode }> = [
    { id: 'library', label: copy.navLibrary, icon: <FileText className="w-4 h-4 shrink-0" /> },
    { id: 'summarizer', label: copy.navSummarizer, icon: <BookOpen className="w-4 h-4 shrink-0" /> },
    { id: 'flashcards', label: copy.navFlashcards, icon: <Layers className="w-4 h-4 shrink-0" /> },
    { id: 'practice', label: copy.navPractice, icon: <ClipboardCheck className="w-4 h-4 shrink-0" /> },
    { id: 'assistant', label: copy.navAssistant, icon: <MessageSquare className="w-4 h-4 shrink-0" /> },
    { id: 'progress', label: copy.navProgress, icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
    { id: 'plans', label: copy.navPlans, icon: <CreditCard className="w-4 h-4 shrink-0" /> },
  ];

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label ?? copy.navLibrary;

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 z-30">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-600 to-violet-600 flex items-center justify-center text-white shrink-0">
            <BookOpen className="w-4 h-4" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            {copy.appName}
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-blue-50 to-violet-50 text-blue-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1.5 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-blue-600" />
              <span>{copy.preferredLanguage}</span>
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => handleLanguageChange(opt.code)}
                  className={`py-1.5 px-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    language === opt.code
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.nativeLabel}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => void openStudentProfileModal()}
              className="min-w-0 text-left hover:bg-slate-50 p-1.5 -ml-1.5 rounded-lg transition-colors cursor-pointer flex-1"
              title="View and edit your personal student profile"
            >
              <p className="text-sm font-medium text-slate-900 truncate flex items-center gap-1.5">
                <UserIcon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span className="truncate">{user.name}</span>
              </p>
              <p className="text-xs text-slate-500 truncate">
                {billing?.subscription.tier === 'PREMIUM' ? billing.subscription.planName : 'Free'} ·{' '}
                {user.email}
              </p>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label={copy.signOut}
              title={copy.signOut}
              className="p-2 text-slate-400 hover:text-red-600 hover:bg-slate-50 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>

          {isAuthorizedAdminUser && (
            <button
              type="button"
              onClick={() => openAdminPortalView('students')}
              className="w-full py-2 px-3 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-violet-600" />
              <span>{copy.adminPortalLabel}</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-slate-200 z-10">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <span className="font-display text-lg font-bold text-slate-900">{copy.appName}</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 rounded-lg"
                aria-label="Close navigation menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium ${
                    activeTab === item.id
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
            <div className="p-4 border-t border-slate-200 space-y-3">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  void openStudentProfileModal();
                }}
                className="w-full px-2 py-1.5 text-left text-xs text-slate-600 hover:bg-slate-50 rounded-lg flex items-center justify-between"
              >
                <span className="truncate">
                  <span className="font-semibold text-slate-900">{user.name}</span> ·{' '}
                  <span className="font-medium text-blue-700">
                    {billing?.subscription.tier === 'PREMIUM' ? billing.subscription.planName : 'Free'}
                  </span>
                </span>
                <span className="text-[11px] text-blue-600 font-semibold shrink-0">My Profile</span>
              </button>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                {LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => handleLanguageChange(opt.code)}
                    className={`py-1.5 text-xs font-medium rounded-md ${
                      language === opt.code ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {opt.nativeLabel}
                  </button>
                ))}
              </div>
              {isAuthorizedAdminUser && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    openAdminPortalView('students');
                  }}
                  className="w-full py-2 px-3 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg flex items-center justify-center gap-2"
                >
                  <ShieldCheck className="w-4 h-4 text-violet-600" />
                  <span>{copy.adminPortalLabel}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="w-full py-2 px-3 text-sm font-medium text-red-700 bg-red-50 rounded-lg flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>{copy.signOut}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: [Brand/Breadcrumb] — [Language/Profile context] — [1 Primary CTA] */}
        <header className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:bg-slate-100 rounded-lg"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">{copy.appName}</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-display font-semibold text-slate-900 truncate">
                {activeNavLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setActiveTab('plans');
                void loadBilling();
              }}
              className="px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              title={copy.notificationsTitle}
            >
              <Bell className="w-3.5 h-3.5 text-violet-600" />
              <span>
                {billing?.subscription.tier === 'PREMIUM' ? billing.subscription.planName : 'Free'}
              </span>
              {(billing?.unreadCount ?? 0) > 0 && (
                <span className="font-mono font-bold text-blue-700 tabular-nums">
                  · {billing?.unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('library');
                setShowUploadPanel(true);
              }}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 rounded-lg transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{copy.uploadNote}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
          {billing?.notifications
            .filter((n) => n.type === 'payment_approved' && !n.isRead)
            .slice(0, 1)
            .map((n) => (
              <div
                key={n.id}
                role="status"
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 flex items-center justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="font-semibold text-emerald-900">{n.title}</p>
                    <p className="text-xs text-emerald-800 mt-0.5">{n.message}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBilling((prev) =>
                      prev
                        ? {
                            ...prev,
                            notifications: prev.notifications.map((item) =>
                              item.id === n.id ? { ...item, isRead: true } : item
                            ),
                            unreadCount: Math.max(0, prev.unreadCount - 1),
                          }
                        : prev
                    );
                    void markNotificationRead(n.id).catch(() => undefined);
                  }}
                  aria-label="Dismiss payment confirmation notification"
                  className="p-1.5 text-emerald-700 hover:text-emerald-900 rounded-lg shrink-0 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}

          {activeTab === 'library' && (
            <>
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-slate-900">
                    {copy.materialsTitle}
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">{copy.materialsSubtitle}</p>
                </div>
                {materials.length > 0 && !showUploadPanel && (
                  <button
                    type="button"
                    onClick={handleCreateSample}
                    disabled={loadingSample}
                    className="text-xs font-medium text-violet-700 hover:text-violet-800 whitespace-nowrap cursor-pointer"
                  >
                    {loadingSample ? 'Loading sample...' : `+ ${copy.loadSampleNote}`}
                  </button>
                )}
              </div>

              {showUploadPanel && (
                <UploadPanel
                  language={language}
                  onUploaded={({
                    material,
                    initialSummary,
                    initialCollectionId,
                    initialFlashcardsCount,
                  }) => {
                    setMaterials((prev) => [material, ...prev]);
                    setSelectedMaterialId(material.id);
                    void syncStudyNoteToFirestore({
                      noteId: material.id,
                      title: material.title,
                      subject: material.subject,
                      preferredLanguage: language,
                    }).catch(() => undefined);
                    setPreloadedSummary(initialSummary);
                    if (initialCollectionId && (initialFlashcardsCount ?? 0) > 0) {
                      setAutoFlashcardNotice({
                        materialId: material.id,
                        collectionId: initialCollectionId,
                        count: initialFlashcardsCount ?? 0,
                      });
                    } else {
                      setAutoFlashcardNotice(null);
                    }
                    setShowUploadPanel(false);
                    setActiveTab('summarizer');
                  }}
                  onCancel={() => setShowUploadPanel(false)}
                />
              )}

              {loadingMaterials ? (
                <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center justify-center">
                  <Loader2 className="w-7 h-7 text-blue-600 animate-spin mb-2" />
                  <p className="text-sm text-slate-600">Loading your study materials...</p>
                </div>
              ) : materials.length === 0 && !showUploadPanel ? (
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12 items-stretch">
                  <div className="md:col-span-6 p-8 flex flex-col justify-center space-y-4">
                    <h2 className="font-display text-xl font-semibold text-slate-900">
                      {copy.emptyLibraryTitle}
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {copy.emptyLibraryDesc}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowUploadPanel(true)}
                        className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        {copy.uploadNote}
                      </button>
                      <button
                        type="button"
                        onClick={handleCreateSample}
                        disabled={loadingSample}
                        className="px-4 py-2.5 text-sm font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        {loadingSample ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Sparkles className="w-4 h-4" />
                        )}
                        <span>{copy.loadSampleNote}</span>
                      </button>
                    </div>
                  </div>
                  <div className="md:col-span-6 bg-slate-100 min-h-[220px]">
                    {!emptyBannerFailed ? (
                      <img
                        src="/src/assets/images/empty_notebook_desk_1795834195062.jpg"
                        alt="Open study notebook with pens and bookmark on minimalist desk"
                        referrerPolicy="no-referrer"
                        onError={() => setEmptyBannerFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-blue-50 to-violet-50 flex items-center justify-center p-8">
                        <BookOpen className="w-12 h-12 text-blue-600" />
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {materials.map((mat) => (
                    <article
                      key={mat.id}
                      className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs text-slate-500">
                              {mat.subject} · {mat.primaryTopic} · {mat.sourceType.toUpperCase()} ·{' '}
                              {LANGUAGE_OPTIONS.find((l) => l.code === mat.language)?.nativeLabel}
                            </p>
                            <h3 className="font-display text-lg font-semibold text-slate-900 mt-1">
                              {mat.title}
                            </h3>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteMaterial(mat.id)}
                            aria-label={`Delete ${mat.title}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg shrink-0 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {mat.topics.length > 0 && (
                          <p className="text-xs text-violet-700 leading-relaxed">
                            Topics: {mat.topics.join(' · ')}
                          </p>
                        )}

                        <p className="text-sm text-slate-600 line-clamp-3 leading-relaxed">
                          {mat.extractedText}
                        </p>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMaterialId(mat.id);
                            setActiveTab('summarizer');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Summarize
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMaterialId(mat.id);
                            setActiveTab('flashcards');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-violet-700 bg-violet-50 hover:bg-violet-100 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Flashcards
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMaterialId(mat.id);
                            setActiveTab('practice');
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Practice Quiz
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMaterialId(mat.id);
                            setActiveTab('assistant');
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap cursor-pointer"
                        >
                          Ask AI
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}

          {activeTab === 'summarizer' && (
            <>
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  {copy.summarizerTitle}
                </h1>
                <p className="text-sm text-slate-600 mt-1">{copy.summarizerSubtitle}</p>
              </div>
              {autoFlashcardNotice && autoFlashcardNotice.materialId === selectedMaterialId && (
                <div className="bg-white border border-violet-200 rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-slate-700">
                    <span className="font-semibold text-violet-700 tabular-nums">
                      {autoFlashcardNotice.count}
                    </span>{' '}
                    flashcards (definitions, concepts, facts, formulas &amp; dates) were automatically generated and saved to your collection.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setPreloadedCollectionId(autoFlashcardNotice.collectionId);
                      setAutoFlashcardNotice(null);
                      setActiveTab('flashcards');
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    Practice Flashcards
                  </button>
                </div>
              )}
              <SummarizerView
                materials={materials}
                selectedMaterialId={selectedMaterialId}
                onSelectMaterial={setSelectedMaterialId}
                language={language}
                preloadedSummary={preloadedSummary}
                onClearPreloaded={() => setPreloadedSummary(null)}
              />
            </>
          )}

          {activeTab === 'flashcards' && (
            <>
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  {copy.flashcardsTitle}
                </h1>
                <p className="text-sm text-slate-600 mt-1">{copy.flashcardsSubtitle}</p>
              </div>
              <FlashcardsView
                materials={materials}
                selectedMaterialId={selectedMaterialId}
                language={language}
                initialCollectionId={preloadedCollectionId}
                onClearInitialCollection={() => setPreloadedCollectionId(null)}
              />
            </>
          )}

          {activeTab === 'practice' && (
            <>
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  {copy.practiceTitle}
                </h1>
                <p className="text-sm text-slate-600 mt-1">{copy.practiceSubtitle}</p>
              </div>
              <QuizView
                materials={materials}
                selectedMaterialId={selectedMaterialId}
                language={language}
                initialFocusTopic={focusTopicForQuiz}
                onClearFocusTopic={() => setFocusTopicForQuiz(null)}
              />
            </>
          )}

          {activeTab === 'assistant' && (
            <>
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  {copy.assistantTitle}
                </h1>
                <p className="text-sm text-slate-600 mt-1">{copy.assistantSubtitle}</p>
              </div>
              <AssistantView
                materials={materials}
                selectedMaterialId={selectedMaterialId}
                onSelectMaterial={setSelectedMaterialId}
                language={language}
              />
            </>
          )}

          {activeTab === 'progress' && (
            <>
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  {copy.progressTitle}
                </h1>
                <p className="text-sm text-slate-600 mt-1">{copy.progressSubtitle}</p>
              </div>
              <ProgressView
                language={language}
                onPracticeTopic={(topic, matId) => {
                  if (matId) setSelectedMaterialId(matId);
                  setFocusTopicForQuiz(topic);
                  setActiveTab('practice');
                }}
                onOpenMaterialTab={(tab, matId) => {
                  if (matId) setSelectedMaterialId(matId);
                  setActiveTab(tab);
                }}
              />
            </>
          )}

          {activeTab === 'plans' && (
            <>
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  {copy.plansTitle}
                </h1>
                <p className="text-sm text-slate-600 mt-1">{copy.plansSubtitle}</p>
              </div>
              <PricingUpgradeView
                user={user}
                language={language}
                externalBilling={billing}
                onBillingUpdated={(b) => setBilling(b)}
                onUsePlanFeature={(tab) => setActiveTab(tab)}
              />
            </>
          )}
        </main>
      </div>

      {/* Personal Student Profile Modal (strictly scoped to own permitted fields) */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-6 space-y-5 my-8">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900">
                  My Student Profile
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Your account details are saved permanently. You may update your name, phone number, and study language below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                aria-label="Close profile dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs">
              <div>
                <span className="text-slate-500">Student ID</span>
                <p className="font-mono font-semibold text-slate-900 mt-0.5 break-all">{user.id}</p>
              </div>
              <div>
                <span className="text-slate-500">Registered Email</span>
                <p className="font-semibold text-slate-900 mt-0.5 break-all">{user.email}</p>
              </div>
              <div>
                <span className="text-slate-500">Current Subscription Plan</span>
                <p className="font-semibold text-blue-700 mt-0.5">
                  {billing?.subscription.tier === 'PREMIUM'
                    ? `${billing.subscription.planName} (Premium)`
                    : 'Free (Free Plan · Rs. 0/mo)'}
                </p>
              </div>
              <div>
                <span className="text-slate-500">Registered On</span>
                <p className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {new Date(user.createdAt).toLocaleDateString('en-LK', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  })}
                </p>
              </div>
            </div>

            {profileError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                {profileError}
              </div>
            )}
            {profileSavedNotice && (
              <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{profileSavedNotice}</span>
              </div>
            )}

            <form onSubmit={handleSaveStudentProfile} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Phone Number
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    placeholder="+94 77 123 4567"
                    className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Preferred Language
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {LANGUAGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => setProfileLang(opt.code)}
                      className={`py-2 px-2 rounded-lg border text-xs font-medium cursor-pointer ${
                        profileLang === opt.code
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {opt.nativeLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowProfileModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-4 py-2 rounded-lg bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingProfile ? 'Saving...' : 'Save Profile Changes'}
                </button>
              </div>
            </form>

            <div className="border-t border-slate-100 pt-3 space-y-2">
              <p className="text-xs font-semibold text-slate-900">Recent Account Activity</p>
              {loadingProfile ? (
                <p className="text-xs text-slate-500">Loading activity history...</p>
              ) : profileLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No activity recorded yet.</p>
              ) : (
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 text-xs">
                  {profileLogs.slice(0, 10).map((log) => (
                    <div key={log.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-slate-700">{log.action}</span>
                      <span className="text-slate-400 tabular-nums">
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
