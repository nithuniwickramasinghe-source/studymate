import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import { deleteQuiz, fetchQuizzes, generateQuiz, submitQuiz } from '../api';
import { LANGUAGE_OPTIONS, UI_COPY } from '../i18n';
import type {
  DifficultyLevel,
  QuestionType,
  StudyLanguage,
  StudyMaterial,
  StudyQuiz,
} from '../types';

interface QuizViewProps {
  materials: StudyMaterial[];
  selectedMaterialId: string | null;
  language: StudyLanguage;
  initialFocusTopic?: string | null;
  onClearFocusTopic?: () => void;
  onQuizCompleted?: () => void;
}

const ACTIVE_EXAM_TYPES: QuestionType[] = [
  'mcq',
  'short',
  'long',
  'true_false',
  'fill_blank',
];

export const QuizView: React.FC<QuizViewProps> = ({
  materials,
  selectedMaterialId,
  language,
  initialFocusTopic,
  onClearFocusTopic,
  onQuizCompleted,
}) => {
  const copy = UI_COPY[language];
  const [quizzes, setQuizzes] = useState<StudyQuiz[]>([]);
  const [activeQuiz, setActiveQuiz] = useState<StudyQuiz | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  const subjects = useMemo(() => {
    const set = new Set<string>();
    for (const m of materials) {
      if (m.subject?.trim()) set.add(m.subject.trim());
    }
    return Array.from(set);
  }, [materials]);

  const initialMaterial = useMemo(
    () => materials.find((m) => m.id === selectedMaterialId) ?? materials[0] ?? null,
    [materials, selectedMaterialId]
  );

  const [selectedSubject, setSelectedSubject] = useState<string>(
    initialMaterial?.subject || subjects[0] || ''
  );
  const [materialId, setMaterialId] = useState<string>(
    initialMaterial?.id || 'all'
  );
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('medium');
  const [selectedTypes, setSelectedTypes] = useState<QuestionType[]>([
    'mcq',
    'short',
    'long',
    'true_false',
    'fill_blank',
  ]);
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [quizLang, setQuizLang] = useState<StudyLanguage>(language);
  const [topicMode, setTopicMode] = useState<string>('all');
  const [customTopic, setCustomTopic] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setQuizLang(language);
  }, [language]);

  useEffect(() => {
    if (selectedMaterialId) {
      const mat = materials.find((m) => m.id === selectedMaterialId);
      if (mat) {
        setSelectedSubject(mat.subject);
        setMaterialId(mat.id);
      }
    } else if (!selectedSubject && subjects[0]) {
      setSelectedSubject(subjects[0]);
      const firstMat = materials.find((m) => m.subject === subjects[0]);
      if (firstMat) setMaterialId(firstMat.id);
    }
  }, [selectedMaterialId, materials, selectedSubject, subjects]);

  const subjectMaterials = useMemo(() => {
    if (!selectedSubject) return materials;
    return materials.filter(
      (m) => m.subject.trim().toLowerCase() === selectedSubject.trim().toLowerCase()
    );
  }, [materials, selectedSubject]);

  const availableTopics = useMemo(() => {
    const scope =
      materialId && materialId !== 'all'
        ? subjectMaterials.filter((m) => m.id === materialId)
        : subjectMaterials;
    const topicSet = new Set<string>();
    for (const m of scope) {
      if (m.primaryTopic?.trim()) topicSet.add(m.primaryTopic.trim());
      for (const t of m.topics ?? []) {
        if (t?.trim()) topicSet.add(t.trim());
      }
    }
    return Array.from(topicSet);
  }, [subjectMaterials, materialId]);

  useEffect(() => {
    if (initialFocusTopic) {
      if (availableTopics.includes(initialFocusTopic)) {
        setTopicMode(initialFocusTopic);
        setCustomTopic('');
      } else {
        setTopicMode('__custom__');
        setCustomTopic(initialFocusTopic);
      }
    }
  }, [initialFocusTopic, availableTopics]);

  const loadQuizzes = async () => {
    setLoading(true);
    try {
      const list = await fetchQuizzes();
      setQuizzes(list);
      if (list.length > 0 && !activeQuiz) {
        setActiveQuiz(list[0]);
        setAnswers(list[0].userAnswers ?? {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load practice exams.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadQuizzes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubjectChange = (nextSubject: string) => {
    setSelectedSubject(nextSubject);
    const matching = materials.filter(
      (m) => m.subject.trim().toLowerCase() === nextSubject.trim().toLowerCase()
    );
    setMaterialId(matching.length === 1 ? matching[0].id : 'all');
    setTopicMode('all');
    setCustomTopic('');
  };

  const toggleType = (type: QuestionType) => {
    setSelectedTypes((prev) => {
      if (prev.includes(type)) {
        return prev.length > 1 ? prev.filter((t) => t !== type) : prev;
      }
      return [...prev, type];
    });
  };

  const resolvedFocusTopic =
    topicMode === 'all'
      ? undefined
      : topicMode === '__custom__'
        ? customTopic.trim() || undefined
        : topicMode;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (materials.length === 0) return;
    setGenerating(true);
    setError(null);
    try {
      const created = await generateQuiz({
        materialId: materialId !== 'all' ? materialId : 'all',
        subject: selectedSubject || undefined,
        language: quizLang,
        difficulty,
        questionTypes: selectedTypes,
        count: questionCount,
        focusTopic: resolvedFocusTopic,
      });
      setQuizzes((prev) => [created, ...prev]);
      setActiveQuiz(created);
      setAnswers({});
      if (onClearFocusTopic) onClearFocusTopic();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate practice exam.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSubmitAnswers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuiz) return;
    setGrading(true);
    setError(null);
    try {
      const result = await submitQuiz(activeQuiz.id, answers);
      const updated: StudyQuiz = {
        ...activeQuiz,
        userAnswers: result.userAnswers,
        evaluation: result.evaluation,
        overallFeedback: result.overallFeedback,
        revisionTopics: result.revisionTopics,
        scorePercent: result.scorePercent,
        completedAt: result.completedAt,
      };
      setActiveQuiz(updated);
      setQuizzes((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
      if (onQuizCompleted) onQuizCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to grade exam submission.');
    } finally {
      setGrading(false);
    }
  };

  const handleDeleteQuiz = async (id: string) => {
    try {
      await deleteQuiz(id);
      const nextList = quizzes.filter((q) => q.id !== id);
      setQuizzes(nextList);
      if (activeQuiz?.id === id) {
        setActiveQuiz(nextList[0] ?? null);
        setAnswers(nextList[0]?.userAnswers ?? {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete practice exam.');
    }
  };

  const handlePracticeTopicQuick = (topic: string) => {
    if (availableTopics.includes(topic)) {
      setTopicMode(topic);
      setCustomTopic('');
    } else {
      setTopicMode('__custom__');
      setCustomTopic(topic);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const typeLabels: Record<QuestionType, string> = {
    mcq: copy.mcq,
    short: copy.shortAnswer,
    long: copy.longAnswer,
    structured: copy.longAnswer,
    true_false: copy.trueFalse,
    fill_blank: copy.fillBlank,
  };

  const earnedPoints = useMemo(() => {
    if (!activeQuiz?.evaluation) return 0;
    return activeQuiz.questions.reduce(
      (sum, q) => sum + (activeQuiz.evaluation?.[q.id]?.score ?? 0),
      0
    );
  }, [activeQuiz]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <aside className="lg:col-span-4 space-y-5">
        <form onSubmit={handleGenerate} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="space-y-1">
            <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-violet-600" />
              <span>{copy.generateQuiz}</span>
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              {copy.sourceNotesOnlyHint}
            </p>
          </div>

          {materials.length === 0 ? (
            <p className="text-xs text-slate-500">
              Upload study notes first to generate note-grounded examination questions.
            </p>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {copy.subjectLabel}
                </label>
                <select
                  value={selectedSubject}
                  onChange={(e) => handleSubjectChange(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
                >
                  {subjects.map((subj) => (
                    <option key={subj} value={subj}>
                      {subj}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Uploaded Notes Source
                </label>
                <select
                  value={materialId}
                  onChange={(e) => {
                    setMaterialId(e.target.value);
                    setTopicMode('all');
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  {subjectMaterials.length > 1 && (
                    <option value="all">
                      All {selectedSubject} notes ({subjectMaterials.length})
                    </option>
                  )}
                  {subjectMaterials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Topic
                </label>
                <select
                  value={topicMode}
                  onChange={(e) => setTopicMode(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  <option value="all">All Topics in Selected Notes</option>
                  {availableTopics.map((topic) => (
                    <option key={topic} value={topic}>
                      {topic}
                    </option>
                  ))}
                  <option value="__custom__">Custom Topic...</option>
                </select>

                {topicMode === '__custom__' && (
                  <input
                    type="text"
                    value={customTopic}
                    onChange={(e) => setCustomTopic(e.target.value)}
                    placeholder="Enter specific topic..."
                    className="mt-2 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                  />
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  {copy.difficultyLabel}
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['easy', 'medium', 'hard'] as DifficultyLevel[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setDifficulty(lvl)}
                      className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        difficulty === lvl
                          ? 'bg-white text-blue-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {lvl === 'easy' ? copy.easy : lvl === 'medium' ? copy.medium : copy.hard}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  {copy.questionTypesLabel}
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {ACTIVE_EXAM_TYPES.map((qt) => {
                    const checked = selectedTypes.includes(qt);
                    return (
                      <button
                        key={qt}
                        type="button"
                        onClick={() => toggleType(qt)}
                        className={`px-2.5 py-2 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer ${
                          qt === 'fill_blank' ? 'col-span-2' : ''
                        } ${
                          checked
                            ? 'border-blue-600 bg-blue-50 text-blue-700'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {typeLabels[qt]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Language</label>
                  <select
                    value={quizLang}
                    onChange={(e) => setQuizLang(e.target.value as StudyLanguage)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                  >
                    {LANGUAGE_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.nativeLabel}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Questions
                  </label>
                  <select
                    value={questionCount}
                    onChange={(e) => setQuestionCount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg tabular-nums"
                  >
                    <option value={3}>3 questions</option>
                    <option value={5}>5 questions</option>
                    <option value={8}>8 questions</option>
                    <option value={10}>10 questions</option>
                    <option value={12}>12 questions</option>
                    <option value={15}>15 questions</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={generating}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 disabled:opacity-60 rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Preparing Practice Exam...</span>
                  </>
                ) : (
                  <span>{copy.generateQuiz}</span>
                )}
              </button>
            </>
          )}
        </form>

        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          <div className="px-5 py-3 text-xs font-semibold text-slate-500">
            Practice Exam History ({quizzes.length})
          </div>
          {quizzes.length === 0 ? (
            <p className="p-5 text-xs text-slate-500">No practice exams created yet.</p>
          ) : (
            quizzes.map((q) => (
              <div
                key={q.id}
                className={`px-4 py-3 flex items-center justify-between gap-2 transition-colors ${
                  activeQuiz?.id === q.id ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveQuiz(q);
                    setAnswers(q.userAnswers ?? {});
                  }}
                  className="flex-1 text-left min-w-0 cursor-pointer"
                >
                  <p className="text-sm font-medium text-slate-900 truncate">{q.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums truncate">
                    {q.subject ? `${q.subject} · ` : ''}
                    <span className="capitalize">{q.difficulty}</span> · {q.questions.length} Qs ·{' '}
                    {q.scorePercent !== null ? `${Math.round(q.scorePercent)}%` : 'In progress'}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteQuiz(q.id)}
                  aria-label="Delete practice exam"
                  className="p-1.5 text-slate-400 hover:text-red-600 rounded shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      <section className="lg:col-span-8 space-y-5">
        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center justify-center">
            <Loader2 className="w-7 h-7 text-blue-600 animate-spin mb-2" />
            <p className="text-sm text-slate-600">Loading examination practice workspace...</p>
          </div>
        ) : !activeQuiz ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
            <ClipboardCheck className="w-10 h-10 text-blue-600 mx-auto mb-3" />
            <h3 className="font-display text-lg font-semibold text-slate-900">
              Ready for note-grounded exam practice?
            </h3>
            <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
              Select a subject, topic, question formats, and difficulty level on the left to build an examination test directly from your uploaded notes.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmitAnswers} className="space-y-5">
            {/* Exam Header & Score */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1">
                  {activeQuiz.subject && (
                    <>
                      <span className="font-semibold text-blue-700">{activeQuiz.subject}</span>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  <span className="capitalize">{activeQuiz.difficulty} Difficulty</span>
                  <span aria-hidden="true">·</span>
                  <span>{LANGUAGE_OPTIONS.find((l) => l.code === activeQuiz.language)?.nativeLabel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{activeQuiz.questions.length} Questions</span>
                </div>
                <h3 className="font-display text-xl font-semibold text-slate-900">
                  {activeQuiz.title}
                </h3>
              </div>

              {activeQuiz.completedAt && activeQuiz.scorePercent !== null && (
                <div className="text-right">
                  <p className="text-xs text-slate-500">Exam Score</p>
                  <p className="font-mono text-2xl font-bold text-blue-700 tabular-nums">
                    {Math.round(activeQuiz.scorePercent)}%
                  </p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {Number(earnedPoints.toFixed(1))} / {activeQuiz.questions.length} pts
                  </p>
                </div>
              )}
            </div>

            {/* Post-Submission Examiner Feedback & Recommended Revision Topics */}
            {activeQuiz.completedAt && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
                {activeQuiz.overallFeedback && (
                  <div className="space-y-1.5">
                    <h4 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-blue-600" />
                      <span>{copy.overallFeedbackLabel}</span>
                    </h4>
                    <p className="text-sm text-slate-700 leading-relaxed">
                      {activeQuiz.overallFeedback}
                    </p>
                  </div>
                )}

                <div className="pt-4 border-t border-slate-100 space-y-3">
                  <h4 className="font-display text-sm font-semibold text-slate-900">
                    {copy.revisionRecommendedLabel}
                  </h4>
                  {activeQuiz.revisionTopics && activeQuiz.revisionTopics.length > 0 ? (
                    <div className="divide-y divide-slate-100">
                      {activeQuiz.revisionTopics.map((topic) => (
                        <div
                          key={topic}
                          className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                        >
                          <span className="text-sm font-medium text-amber-800">{topic}</span>
                          <button
                            type="button"
                            onClick={() => handlePracticeTopicQuick(topic)}
                            className="px-3 py-1.5 text-xs font-semibold text-violet-700 bg-violet-50 hover:bg-violet-100 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Practice Topic</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-emerald-700 font-medium">
                      Great work — all topics tested in this practice exam are on track.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Question Cards */}
            {activeQuiz.questions.map((q, index) => {
              const evalItem = activeQuiz.evaluation?.[q.id];
              const isSubmitted = Boolean(activeQuiz.completedAt);

              return (
                <div
                  key={q.id}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-blue-700 tabular-nums">
                        Q{index + 1}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700">{typeLabels[q.type]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{q.topic}</span>
                      {q.sourceNoteTitle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-400">Source: {q.sourceNoteTitle}</span>
                        </>
                      )}
                    </div>

                    {evalItem && (
                      <span
                        className={`flex items-center gap-1 font-semibold tabular-nums ${
                          evalItem.isCorrect
                            ? 'text-emerald-700'
                            : evalItem.score > 0
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }`}
                      >
                        {evalItem.isCorrect ? (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Correct ({evalItem.score}/1)</span>
                          </>
                        ) : evalItem.score > 0 ? (
                          <>
                            <AlertTriangle className="w-4 h-4" />
                            <span>Partial ({evalItem.score}/1)</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-4 h-4" />
                            <span>Incorrect (0/1)</span>
                          </>
                        )}
                      </span>
                    )}
                  </div>

                  {q.beyondUploadedNotes && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">{copy.beyondNotesWarning}</p>
                        {q.noteGroundingNote && (
                          <p className="text-amber-800 mt-0.5 leading-relaxed">
                            {q.noteGroundingNote}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <p className="text-base font-medium text-slate-900 leading-relaxed whitespace-pre-line">
                    {q.question}
                  </p>

                  {(q.type === 'mcq' || q.type === 'true_false') &&
                  q.options &&
                  q.options.length > 0 ? (
                    <div className="space-y-2">
                      {q.options.map((opt, optIdx) => {
                        const selected = answers[q.id] === opt;
                        const isCorrectOption = isSubmitted && opt === q.correctAnswer;
                        const isWrongSelected =
                          isSubmitted && selected && opt !== q.correctAnswer;

                        return (
                          <label
                            key={optIdx}
                            className={`flex items-center gap-3 px-4 py-3 rounded-lg border text-sm transition-colors ${
                              isSubmitted ? 'cursor-default' : 'cursor-pointer'
                            } ${
                              isCorrectOption
                                ? 'border-emerald-500 bg-emerald-50 text-emerald-900 font-medium'
                                : isWrongSelected
                                  ? 'border-red-400 bg-red-50 text-red-900'
                                  : selected
                                    ? 'border-blue-600 bg-blue-50 text-blue-900'
                                    : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <input
                              type="radio"
                              name={`quiz-q-${q.id}`}
                              disabled={isSubmitted}
                              checked={selected}
                              onChange={() =>
                                setAnswers((prev) => ({
                                  ...prev,
                                  [q.id]: opt,
                                }))
                              }
                              className="w-4 h-4 text-blue-600"
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  ) : q.type === 'fill_blank' ? (
                    <input
                      type="text"
                      disabled={isSubmitted}
                      value={answers[q.id] ?? ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      placeholder="Type the missing word or phrase..."
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50"
                    />
                  ) : (
                    <textarea
                      rows={q.type === 'long' || q.type === 'structured' ? 5 : 2}
                      disabled={isSubmitted}
                      value={answers[q.id] ?? ''}
                      onChange={(e) =>
                        setAnswers((prev) => ({
                          ...prev,
                          [q.id]: e.target.value,
                        }))
                      }
                      placeholder={
                        q.type === 'long' || q.type === 'structured'
                          ? 'Write a detailed examination answer covering all key points from your notes...'
                          : 'Write a concise short answer...'
                      }
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 disabled:bg-slate-50"
                    />
                  )}

                  {isSubmitted && (
                    <div className="pt-4 border-t border-slate-100 space-y-2.5 text-sm">
                      <div>
                        <span className="font-semibold text-emerald-800">Correct Answer: </span>
                        <span className="text-slate-800 whitespace-pre-line">
                          {q.correctAnswer}
                        </span>
                      </div>

                      {evalItem?.mistakeExplanation && evalItem.score < 1 && (
                        <div className="text-red-800 leading-relaxed bg-red-50/70 border border-red-100 rounded-lg px-3.5 py-2.5">
                          <span className="font-semibold">{copy.mistakeExplanationLabel}: </span>
                          <span>{evalItem.mistakeExplanation}</span>
                        </div>
                      )}

                      <div className="text-slate-600 leading-relaxed">
                        <span className="font-semibold text-violet-900">Explanation: </span>
                        <span>{evalItem?.feedback || q.explanation}</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {!activeQuiz.completedAt && (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={grading}
                  className="px-6 py-3 text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 disabled:opacity-60 rounded-xl flex items-center gap-2 cursor-pointer"
                >
                  {grading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Grading Exam Answers...</span>
                    </>
                  ) : (
                    <span>{copy.submitQuiz}</span>
                  )}
                </button>
              </div>
            )}
          </form>
        )}
      </section>
    </div>
  );
};
