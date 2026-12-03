import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Compass,
  FileText,
  Layers,
  Loader2,
  RefreshCw,
  Target,
  TrendingUp,
} from 'lucide-react';
import { fetchProgress, fetchStudyRecommendations, markMaterialReviewed } from '../api';
import { UI_COPY } from '../i18n';
import type {
  ProgressOverview,
  RevisionScheduleItem,
  StudyLanguage,
  StudyRecommendation,
} from '../types';
import { DailyStudyGoalCard } from './DailyStudyGoalCard';

interface ProgressViewProps {
  language: StudyLanguage;
  onPracticeTopic: (topic: string, materialId: string | null) => void;
  onOpenMaterialTab?: (
    tab: 'summarizer' | 'flashcards' | 'practice',
    materialId: string | null
  ) => void;
}

type ScheduleFilter = 'all' | 'today' | 'tomorrow' | 'upcoming';

export const ProgressView: React.FC<ProgressViewProps> = ({
  language,
  onPracticeTopic,
  onOpenMaterialTab,
}) => {
  const copy = UI_COPY[language];
  const [progress, setProgress] = useState<ProgressOverview | null>(null);
  const [recommendations, setRecommendations] = useState<StudyRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingRecs, setLoadingRecs] = useState(false);
  const [reviewingMaterialId, setReviewingMaterialId] = useState<string | null>(null);
  const [scheduleFilter, setScheduleFilter] = useState<ScheduleFilter>('all');
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchProgress();
      setProgress(data);
      if (data.totalMaterials > 0 || data.quizzesCompleted > 0) {
        setLoadingRecs(true);
        fetchStudyRecommendations(language)
          .then((recs) => setRecommendations(recs))
          .catch(() => {})
          .finally(() => setLoadingRecs(false));
      } else {
        setRecommendations([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load progress analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  const handleRefreshRecs = async () => {
    setLoadingRecs(true);
    try {
      const recs = await fetchStudyRecommendations(language);
      setRecommendations(recs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load study plan.');
    } finally {
      setLoadingRecs(false);
    }
  };

  const handleMarkReviewed = async (materialId: string) => {
    setReviewingMaterialId(materialId);
    setError(null);
    try {
      const updated = await markMaterialReviewed(materialId);
      setProgress(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update spaced repetition interval.');
    } finally {
      setReviewingMaterialId(null);
    }
  };

  const handleLaunchScheduleItem = (item: RevisionScheduleItem) => {
    if (item.actionType === 'quiz') {
      onPracticeTopic(item.topic, item.materialId);
      return;
    }
    if (onOpenMaterialTab) {
      onOpenMaterialTab(
        item.actionType === 'flashcards' ? 'flashcards' : 'summarizer',
        item.materialId
      );
    }
  };

  const filteredSchedule = useMemo(() => {
    if (!progress) return [];
    if (scheduleFilter === 'all') return progress.revisionSchedule;
    return progress.revisionSchedule.filter((item) => item.dayBucket === scheduleFilter);
  }, [progress, scheduleFilter]);

  const dueCount = useMemo(
    () => (progress?.spacedReminders ?? []).filter((r) => r.isDueNow).length,
    [progress]
  );

  const scheduleCounts = useMemo(() => {
    const items = progress?.revisionSchedule ?? [];
    return {
      all: items.length,
      today: items.filter((i) => i.dayBucket === 'today').length,
      tomorrow: items.filter((i) => i.dayBucket === 'tomorrow').length,
      upcoming: items.filter((i) => i.dayBucket === 'upcoming').length,
    };
  }, [progress]);

  if (loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center justify-center">
        <Loader2 className="w-7 h-7 text-blue-600 animate-spin mb-2" />
        <p className="text-sm text-slate-600">Loading learning progress...</p>
      </div>
    );
  }

  if (error && !progress) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-800">
        {error}
      </div>
    );
  }

  if (!progress) {
    return null;
  }

  const formatShortDate = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  };

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* 6 Tracked Learning Activity KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Uploaded Notes</span>
            <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {progress.totalMaterials}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {dueCount} due for review
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Completed Summaries</span>
            <FileText className="w-4 h-4 text-violet-600 shrink-0" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {progress.completedSummaries}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Structured note guides</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Flashcards Studied</span>
            <Layers className="w-4 h-4 text-violet-600 shrink-0" />
          </div>
          <p className="font-mono text-2xl font-bold text-violet-700 mt-1.5 tabular-nums">
            {progress.studiedFlashcards}
            <span className="text-sm font-normal text-slate-400"> / {progress.totalFlashcards}</span>
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {progress.masteredFlashcards} known · {progress.dueFlashcardsCount} due
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Questions Answered</span>
            <Target className="w-4 h-4 text-blue-600 shrink-0" />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {progress.questionsAnswered}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {progress.quizzesCompleted} quizzes completed
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Average Quiz Score</span>
            <TrendingUp className="w-4 h-4 text-blue-600 shrink-0" />
          </div>
          <p className="font-mono text-2xl font-bold text-blue-700 mt-1.5 tabular-nums">
            {progress.averageScorePercent}%
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Across graded exams</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-slate-500">
            <span className="text-xs font-medium">Topics to Improve</span>
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          </div>
          <p className="font-mono text-2xl font-bold text-amber-700 mt-1.5 tabular-nums">
            {progress.weakTopics.length}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">Below 75% mastery</p>
        </div>
      </div>

      {/* Daily Study Goal Tracker */}
      {progress.dailyStudyGoal && (
        <DailyStudyGoalCard
          goalStats={progress.dailyStudyGoal}
          language={language}
          onProgressUpdated={(updated) => setProgress(updated)}
          onError={(msg) => setError(msg)}
        />
      )}

      {/* Spaced Repetition Reminders & Personalized Revision Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-violet-600" />
              <span>{copy.spacedRepetitionTitle}</span>
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">
              {dueCount} {copy.dueNowLabel.toLowerCase()} · {progress.spacedReminders.length - dueCount}{' '}
              {copy.upcomingLabel.toLowerCase()}
            </span>
          </div>

          {progress.spacedReminders.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Upload study notes to activate automated spaced repetition intervals (1, 3, 7, 14, and 30 days).
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {progress.spacedReminders.map((rem) => {
                const isUpdating = reviewingMaterialId === rem.materialId;
                return (
                  <div key={rem.materialId} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{rem.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                          {rem.subject} · {rem.primaryTopic} · Day {rem.intervalDays} interval
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 flex items-center gap-1 ${
                          rem.isDueNow ? 'text-amber-700' : 'text-blue-700'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>{rem.isDueNow ? copy.dueNowLabel : formatShortDate(rem.nextReviewAt)}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                      <span className="tabular-nums">
                        {rem.dueCardsCount} flashcards due · {rem.needPracticeCardsCount} need practice
                        {rem.lastReviewedAt ? ` · Last reviewed ${formatShortDate(rem.lastReviewedAt)}` : ''}
                      </span>

                      <div className="flex items-center gap-2 shrink-0">
                        {onOpenMaterialTab && (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenMaterialTab('summarizer', rem.materialId)}
                              className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 font-medium cursor-pointer"
                            >
                              Summary
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenMaterialTab('flashcards', rem.materialId)}
                              className="px-2.5 py-1 rounded-lg border border-violet-200 text-violet-700 hover:bg-violet-50 font-medium cursor-pointer"
                            >
                              Flashcards
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => handleMarkReviewed(rem.materialId)}
                          disabled={isUpdating}
                          className="px-2.5 py-1 rounded-lg bg-blue-600 text-white hover:bg-blue-700 font-medium flex items-center gap-1 disabled:opacity-60 cursor-pointer"
                        >
                          {isUpdating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          <span>{copy.markReviewedLabel}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" />
              <span>{copy.revisionScheduleTitle}</span>
            </h3>

            <div className="flex items-center gap-1 text-xs">
              {(
                [
                  { id: 'all', label: `All (${scheduleCounts.all})` },
                  { id: 'today', label: `${copy.todayLabel} (${scheduleCounts.today})` },
                  { id: 'tomorrow', label: `${copy.tomorrowLabel} (${scheduleCounts.tomorrow})` },
                  { id: 'upcoming', label: `${copy.laterLabel} (${scheduleCounts.upcoming})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScheduleFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer ${
                    scheduleFilter === tab.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredSchedule.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No revision tasks in this time window. Complete quizzes or upload notes to populate your schedule.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredSchedule.map((item) => {
                const actionLabel =
                  item.actionType === 'quiz'
                    ? copy.practiceTopic
                    : item.actionType === 'flashcards'
                      ? 'Review Flashcards'
                      : 'Review Summary';

                const dayText =
                  item.dayBucket === 'today'
                    ? copy.todayLabel
                    : item.dayBucket === 'tomorrow'
                      ? copy.tomorrowLabel
                      : formatShortDate(item.scheduledDate);

                return (
                  <div key={item.id} className="py-4 first:pt-1 last:pb-1 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {dayText} · {item.subject} · {item.topic} · {item.intervalLabel}
                        </p>
                      </div>
                      <span
                        className={`text-xs font-semibold uppercase shrink-0 ${
                          item.priority === 'high'
                            ? 'text-amber-700'
                            : item.priority === 'medium'
                              ? 'text-violet-700'
                              : 'text-blue-700'
                        }`}
                      >
                        {item.priority}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">{item.reason}</p>

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => handleLaunchScheduleItem(item)}
                        className="text-xs font-semibold text-blue-700 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
                      >
                        <span>{actionLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Topic Mastery Radar, Next Session AI Plan & Recent Quiz Scores */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-blue-600" />
              <span>Topic Mastery &amp; Improvement Areas</span>
            </h3>
            <span className="text-xs text-slate-500 tabular-nums">
              {progress.weakTopics.length} topics need revision
            </span>
          </div>

          {progress.topicProgress.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              Complete a practice quiz to measure topic accuracy and pinpoint topics that need improvement.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {progress.topicProgress.map((item) => (
                <div key={item.id} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900">{item.topic}</p>
                      <p className="text-xs text-slate-500 tabular-nums">
                        {item.materialTitle ? `${item.materialTitle} · ` : ''}
                        {item.attempts} questions answered
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`flex items-center gap-1 text-xs font-medium ${
                          item.needsRevision ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {item.needsRevision ? (
                          <>
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>{copy.needsRevision}</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>{copy.onTrack}</span>
                          </>
                        )}
                      </span>
                      <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums w-11 text-right">
                        {item.accuracyPercent}%
                      </span>
                    </div>
                  </div>

                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        item.needsRevision ? 'bg-amber-500' : 'bg-blue-600'
                      }`}
                      style={{ width: `${Math.max(4, item.accuracyPercent)}%` }}
                    />
                  </div>

                  {item.needsRevision && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => onPracticeTopic(item.topic, item.materialId)}
                        className="text-xs font-semibold text-violet-700 hover:text-violet-800 flex items-center gap-1 cursor-pointer"
                      >
                        <span>{copy.practiceTopic}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <aside className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                <Compass className="w-4 h-4 text-violet-600" />
                <span>{copy.nextStudySessionLabel}</span>
              </h3>
              <button
                type="button"
                onClick={handleRefreshRecs}
                disabled={loadingRecs}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRecs ? 'animate-spin' : ''}`} />
                <span>{copy.getRecommendations}</span>
              </button>
            </div>

            {loadingRecs ? (
              <div className="py-6 flex items-center justify-center gap-2 text-sm text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
                <span>Personalizing your next study session...</span>
              </div>
            ) : recommendations.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">
                Upload notes or complete a quiz to receive tailored next-session recommendations.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recommendations.map((rec, idx) => (
                  <div key={idx} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-slate-900">{rec.topic}</p>
                      <span className="text-xs font-medium uppercase text-violet-700">
                        {rec.priority}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{rec.reason}</p>
                    <p className="text-xs font-medium text-blue-700">{rec.suggestedAction}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 border-b border-slate-100 pb-2.5">
              Recent Quiz Scores
            </h3>
            {progress.recentQuizzes.length === 0 ? (
              <p className="text-xs text-slate-500">No completed quizzes yet.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {progress.recentQuizzes.map((q) => (
                  <div key={q.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{q.title}</p>
                      <p className="text-xs text-slate-500 capitalize">
                        {q.difficulty} · {new Date(q.completedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-semibold text-blue-700 tabular-nums shrink-0">
                      {q.scorePercent}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
