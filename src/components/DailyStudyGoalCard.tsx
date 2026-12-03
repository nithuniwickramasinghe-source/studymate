import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Flame,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Target,
} from 'lucide-react';
import { logDailyStudyMinutes, updateDailyStudyGoal } from '../api';
import { UI_COPY } from '../i18n';
import type { DailyStudyGoalStats, ProgressOverview, StudyLanguage } from '../types';
import { useFirebase } from './FirebaseProvider';

interface DailyStudyGoalCardProps {
  goalStats: DailyStudyGoalStats;
  language: StudyLanguage;
  onProgressUpdated: (updated: ProgressOverview) => void;
  onError: (msg: string) => void;
}

const GOAL_PRESETS = [15, 30, 45, 60, 90, 120];
const QUICK_LOG_MINUTES = [5, 15, 30];

export const DailyStudyGoalCard: React.FC<DailyStudyGoalCardProps> = ({
  goalStats,
  language,
  onProgressUpdated,
  onError,
}) => {
  const copy = UI_COPY[language];
  const { syncStudyGoalToFirestore } = useFirebase();
  const [draftGoal, setDraftGoal] = useState<number>(goalStats.goalMinutes);
  const [customLogMinutes, setCustomLogMinutes] = useState<string>('20');
  const [savingGoal, setSavingGoal] = useState(false);
  const [loggingTime, setLoggingTime] = useState(false);
  const [savedGoalFlash, setSavedGoalFlash] = useState(false);

  // Built-in study session stopwatch (seconds)
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    setDraftGoal(goalStats.goalMinutes);
  }, [goalStats.goalMinutes]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const handleSaveGoal = async (nextGoalMinutes: number) => {
    const clamped = Math.min(600, Math.max(5, Math.round(nextGoalMinutes)));
    setDraftGoal(clamped);
    setSavingGoal(true);
    try {
      const updated = await updateDailyStudyGoal(clamped);
      onProgressUpdated(updated);
      void syncStudyGoalToFirestore({
        dateKey: updated.dailyStudyGoal.todayDate,
        goalMinutes: updated.dailyStudyGoal.goalMinutes,
        minutesStudied: updated.dailyStudyGoal.todayMinutes,
      }).catch(() => undefined);
      setSavedGoalFlash(true);
      window.setTimeout(() => setSavedGoalFlash(false), 1800);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to save daily study goal.');
    } finally {
      setSavingGoal(false);
    }
  };

  const handleLogMinutes = async (minutes: number, mode: 'add' | 'set' = 'add') => {
    setLoggingTime(true);
    try {
      const updated = await logDailyStudyMinutes({ minutes, mode });
      onProgressUpdated(updated);
      void syncStudyGoalToFirestore({
        dateKey: updated.dailyStudyGoal.todayDate,
        goalMinutes: updated.dailyStudyGoal.goalMinutes,
        minutesStudied: updated.dailyStudyGoal.todayMinutes,
      }).catch(() => undefined);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to log study minutes.');
    } finally {
      setLoggingTime(false);
    }
  };

  const handleCustomLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.round(Number(customLogMinutes));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 720) {
      onError('Please enter a study duration between 1 and 720 minutes.');
      return;
    }
    await handleLogMinutes(parsed, 'add');
  };

  const handleSaveTimerSession = async () => {
    const mins = Math.max(1, Math.round(elapsedSeconds / 60));
    setTimerRunning(false);
    await handleLogMinutes(mins, 'add');
    setElapsedSeconds(0);
  };

  const formatTimer = (totalSeconds: number) => {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const formatWeekday = (dateStr: string) => {
    if (dateStr === goalStats.todayDate) return copy.todayLabel;
    const d = new Date(`${dateStr}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) return dateStr.slice(5);
    return d.toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' });
  };

  const formatShortDay = (dateStr: string) => {
    const d = new Date(`${dateStr}T12:00:00Z`);
    if (Number.isNaN(d.getTime())) return dateStr.slice(5);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  };

  const goalMetToday = goalStats.todayMinutes >= goalStats.goalMinutes;
  const ringProgress = Math.min(100, Math.max(0, goalStats.completionPercent));
  const ringRadius = 52;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference - (ringProgress / 100) * ringCircumference;

  const maxChartMinutes = Math.max(
    goalStats.goalMinutes * 1.2,
    ...goalStats.history.map((d) => d.minutesStudied),
    30
  );

  const goalChanged = draftGoal !== goalStats.goalMinutes;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shrink-0">
            <Target className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-slate-900">
              {copy.dailyGoalTitle}
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">{copy.dailyGoalSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <div className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-semibold flex items-center gap-1.5 tabular-nums">
            <Flame className="w-3.5 h-3.5 text-amber-600" />
            <span>
              {copy.streakLabel}: {goalStats.streakDays} day{goalStats.streakDays === 1 ? '' : 's'}
            </span>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 font-medium tabular-nums">
            7-Day Total: <strong className="text-slate-900">{goalStats.weeklyTotalMinutes} min</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 font-medium tabular-nums">
            Goals Met: <strong>{goalStats.weeklyGoalMetDays} / 7</strong>
          </div>
        </div>
      </div>

      {/* Main Grid: Today Gauge + Goal Configurator | 7-Day Visualization */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Today's Ring, Set Target & Log Time */}
        <div className="lg:col-span-5 space-y-5">
          <div className="flex items-center gap-5 bg-slate-50/80 border border-slate-200 rounded-xl p-4">
            <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
              <svg className="w-32 h-32 -rotate-90" viewBox="0 0 128 128" aria-hidden="true">
                <defs>
                  <linearGradient id="dailyGoalRingGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor={goalMetToday ? '#059669' : '#2563eb'} />
                    <stop offset="100%" stopColor={goalMetToday ? '#10b981' : '#7c3aed'} />
                  </linearGradient>
                </defs>
                <circle
                  cx="64"
                  cy="64"
                  r={ringRadius}
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth="10"
                />
                <circle
                  cx="64"
                  cy="64"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#dailyGoalRingGradient)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-500"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {goalStats.completionPercent}%
                </span>
                <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                  {goalStats.todayMinutes}/{goalStats.goalMinutes}m
                </span>
              </div>
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                {copy.todayProgressLabel}
              </p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {goalStats.todayMinutes}{' '}
                <span className="text-sm font-normal text-slate-500">
                  / {goalStats.goalMinutes} min
                </span>
              </p>

              {goalMetToday ? (
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{copy.goalAchievedLabel}!</span>
                </div>
              ) : (
                <p className="text-xs text-slate-600 tabular-nums">
                  <strong>{goalStats.remainingMinutes} min</strong> remaining to hit today&apos;s target
                </p>
              )}

              {goalStats.todayMinutes > 0 && (
                <button
                  type="button"
                  disabled={loggingTime}
                  onClick={() => handleLogMinutes(0, 'set')}
                  className="text-[11px] font-medium text-slate-500 hover:text-red-700 underline underline-offset-2 cursor-pointer disabled:opacity-50"
                >
                  Reset today&apos;s minutes
                </button>
              )}
            </div>
          </div>

          {/* Configure Daily Goal */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="daily-goal-input"
                className="text-xs font-semibold text-slate-800"
              >
                {copy.dailyGoalTargetLabel}
              </label>
              <span className="font-mono text-xs font-bold text-blue-700 tabular-nums">
                {draftGoal} min / day
              </span>
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {GOAL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={savingGoal}
                  onClick={() => handleSaveGoal(preset)}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums ${
                    goalStats.goalMinutes === preset && !goalChanged
                      ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {preset}m
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3 pt-1">
              <input
                type="range"
                min={5}
                max={240}
                step={5}
                value={Math.min(240, draftGoal)}
                onChange={(e) => setDraftGoal(Number(e.target.value))}
                aria-label="Daily study goal slider"
                className="flex-1 accent-blue-600 cursor-pointer"
              />
              <input
                id="daily-goal-input"
                type="number"
                min={5}
                max={600}
                value={draftGoal}
                onChange={(e) => setDraftGoal(Number(e.target.value))}
                className="w-20 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 tabular-nums"
              />
              <button
                type="button"
                disabled={savingGoal || !goalChanged}
                onClick={() => handleSaveGoal(draftGoal)}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                {savingGoal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{savedGoalFlash ? 'Saved' : copy.saveGoalLabel}</span>
              </button>
            </div>
          </div>

          {/* Log Study Minutes & Built-In Timer */}
          <div className="border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                {copy.logStudyTimeLabel}
              </span>
              <div className="flex items-center gap-1.5">
                {QUICK_LOG_MINUTES.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    disabled={loggingTime}
                    onClick={() => handleLogMinutes(mins, 'add')}
                    className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold flex items-center gap-0.5 cursor-pointer disabled:opacity-50 tabular-nums"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{mins}m</span>
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleCustomLogSubmit} className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={720}
                value={customLogMinutes}
                onChange={(e) => setCustomLogMinutes(e.target.value)}
                placeholder="Minutes"
                aria-label="Custom minutes studied"
                className="w-24 px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 tabular-nums"
              />
              <button
                type="submit"
                disabled={loggingTime}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                Log Minutes
              </button>

              <div className="ml-auto flex items-center gap-1.5 pl-2 border-l border-slate-200">
                <Clock className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                <span className="font-mono text-xs font-bold text-slate-800 tabular-nums w-11">
                  {formatTimer(elapsedSeconds)}
                </span>
                <button
                  type="button"
                  onClick={() => setTimerRunning((prev) => !prev)}
                  title={timerRunning ? 'Pause study timer' : 'Start study timer'}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                </button>
                {elapsedSeconds > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={loggingTime}
                      onClick={handleSaveTimerSession}
                      className="px-2 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTimerRunning(false);
                        setElapsedSeconds(0);
                      }}
                      title="Reset study timer"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </form>
          </div>
        </div>

        {/* Right: 7-Day Study Minutes vs. Daily Goal Chart */}
        <div className="lg:col-span-7 border border-slate-200 rounded-xl p-5 space-y-4 bg-slate-50/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-sm font-semibold text-slate-900">
                {copy.weeklyGoalChartTitle}
              </h4>
              <p className="text-xs text-slate-500">
                Daily minutes studied compared against your {goalStats.goalMinutes}-minute daily plan
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11px] text-slate-600">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
                <span>Goal met</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-500 inline-block" />
                <span>In progress</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-4 border-t-2 border-dashed border-violet-600 inline-block" />
                <span>Goal ({goalStats.goalMinutes}m)</span>
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
            {/* Minute labels row */}
            <div className="grid grid-cols-7 gap-2 sm:gap-3 text-center">
              {goalStats.history.map((day) => (
                <span
                  key={`lbl-${day.date}`}
                  className={`font-mono text-[11px] font-semibold tabular-nums ${
                    day.goalMet
                      ? 'text-emerald-700'
                      : day.minutesStudied > 0
                        ? 'text-blue-700'
                        : 'text-slate-400'
                  }`}
                >
                  {day.minutesStudied}m
                </span>
              ))}
            </div>

            {/* Shared bar stage so dashed goal line aligns 1:1 with bar heights */}
            <div className="relative h-40 grid grid-cols-7 gap-2 sm:gap-3 items-end border-b border-slate-200 pt-2">
              <div
                className="absolute left-0 right-0 border-t-2 border-dashed border-violet-500/80 pointer-events-none z-10 flex justify-end"
                style={{
                  bottom: `${Math.min(96, Math.max(4, Math.round((goalStats.goalMinutes / maxChartMinutes) * 100)))}%`,
                }}
              >
                <span className="-mt-5 px-1.5 py-0.5 rounded bg-violet-50 border border-violet-200 text-[10px] font-mono font-semibold text-violet-700 tabular-nums">
                  Goal: {goalStats.goalMinutes}m
                </span>
              </div>

              {goalStats.history.map((day) => {
                const isToday = day.date === goalStats.todayDate;
                const heightPct =
                  day.minutesStudied <= 0
                    ? 0
                    : Math.min(100, Math.max(4, Math.round((day.minutesStudied / maxChartMinutes) * 100)));

                return (
                  <div
                    key={day.date}
                    className="h-full flex items-end justify-center"
                    title={`${formatShortDay(day.date)}: ${day.minutesStudied} / ${day.goalMinutes} min`}
                  >
                    <div
                      className={`w-full max-w-[38px] rounded-t-lg transition-all duration-500 ${
                        day.minutesStudied === 0
                          ? 'bg-slate-200 h-1.5'
                          : day.goalMet
                            ? 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                            : 'bg-gradient-to-t from-blue-600 to-violet-500'
                      } ${isToday ? 'ring-2 ring-offset-1 ring-blue-500/50' : ''}`}
                      style={day.minutesStudied > 0 ? { height: `${heightPct}%` } : undefined}
                    />
                  </div>
                );
              })}
            </div>

            {/* Weekday & date labels row */}
            <div className="grid grid-cols-7 gap-2 sm:gap-3 text-center pt-0.5">
              {goalStats.history.map((day) => {
                const isToday = day.date === goalStats.todayDate;
                return (
                  <div key={`day-${day.date}`} className="leading-tight">
                    <p
                      className={`text-[11px] font-semibold ${
                        isToday ? 'text-blue-700' : 'text-slate-700'
                      }`}
                    >
                      {formatWeekday(day.date)}
                    </p>
                    <p className="text-[10px] text-slate-400 tabular-nums">
                      {formatShortDay(day.date)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
