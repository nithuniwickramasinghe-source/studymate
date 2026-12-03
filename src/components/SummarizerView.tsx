import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  Eye,
  FunctionSquare,
  Lightbulb,
  ListTree,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { fetchMaterialFileBlobUrl, summarizeMaterial } from '../api';
import { LANGUAGE_OPTIONS, UI_COPY } from '../i18n';
import type { NoteSummary, StudyLanguage, StudyMaterial, SummaryLength } from '../types';

interface SummarizerViewProps {
  materials: StudyMaterial[];
  selectedMaterialId: string | null;
  onSelectMaterial: (id: string) => void;
  language: StudyLanguage;
  preloadedSummary?: NoteSummary | null;
  onClearPreloaded?: () => void;
}

export const SummarizerView: React.FC<SummarizerViewProps> = ({
  materials,
  selectedMaterialId,
  onSelectMaterial,
  language,
  preloadedSummary,
  onClearPreloaded,
}) => {
  const copy = UI_COPY[language];
  const activeMaterial = materials.find((m) => m.id === selectedMaterialId) ?? materials[0] ?? null;

  const [lengthMode, setLengthMode] = useState<SummaryLength>(
    preloadedSummary?.lengthMode ?? 'medium'
  );
  const [outputLang, setOutputLang] = useState<StudyLanguage>(
    preloadedSummary?.language ?? language
  );
  const [summary, setSummary] = useState<NoteSummary | null>(preloadedSummary ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    setOutputLang(language);
  }, [language]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleGenerate = async (forceRegenerate = false) => {
    if (!activeMaterial) return;
    setLoading(true);
    setError(null);
    try {
      const res = await summarizeMaterial(activeMaterial.id, {
        language: outputLang,
        lengthMode,
        forceRegenerate,
      });
      setSummary(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate summary.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (
      preloadedSummary &&
      activeMaterial &&
      preloadedSummary.materialId === activeMaterial.id &&
      preloadedSummary.language === outputLang &&
      preloadedSummary.lengthMode === lengthMode
    ) {
      setSummary(preloadedSummary);
      if (onClearPreloaded) onClearPreloaded();
      return;
    }

    if (activeMaterial) {
      void handleGenerate(false);
    } else {
      setSummary(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMaterial?.id, lengthMode, outputLang]);

  const openOriginalFile = async () => {
    if (!activeMaterial?.hasFile) return;
    setPreviewLoading(true);
    try {
      const url = await fetchMaterialFileBlobUrl(activeMaterial.id);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to preview original file.');
    } finally {
      setPreviewLoading(false);
    }
  };

  if (materials.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <BookOpen className="w-10 h-10 text-blue-600 mx-auto mb-3" />
        <h3 className="font-display text-lg font-semibold text-slate-900">{copy.emptyLibraryTitle}</h3>
        <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">{copy.emptyLibraryDesc}</p>
      </div>
    );
  }

  const displaySubject = summary?.identifiedSubject || activeMaterial?.subject || 'General Studies';
  const displayTopic =
    summary?.identifiedTopic || activeMaterial?.primaryTopic || activeMaterial?.title || '';
  const structureList =
    summary?.structureOutline && summary.structureOutline.length > 0
      ? summary.structureOutline
      : activeMaterial?.structure ?? [];

  const categoryIcon = (cat: 'date' | 'formula' | 'fact') => {
    if (cat === 'date') return <Calendar className="w-4 h-4 text-blue-600 shrink-0" />;
    if (cat === 'formula') return <FunctionSquare className="w-4 h-4 text-violet-600 shrink-0" />;
    return <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" />;
  };

  const categoryLabel = (cat: 'date' | 'formula' | 'fact') => {
    if (cat === 'date') return 'Date / Timeline';
    if (cat === 'formula') return 'Formula / Equation';
    return 'Key Fact';
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex-1 min-w-0">
            <label htmlFor="sum-mat-select" className="block text-xs font-medium text-slate-500 mb-1">
              Active Study Material
            </label>
            <select
              id="sum-mat-select"
              value={activeMaterial?.id ?? ''}
              onChange={(e) => onSelectMaterial(e.target.value)}
              className="w-full max-w-md px-3.5 py-2 text-sm font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.subject})
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Summary length">
              {(['short', 'medium', 'detailed'] as SummaryLength[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setLengthMode(mode)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    lengthMode === mode
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode === 'short'
                    ? copy.shortLabel
                    : mode === 'medium'
                      ? copy.mediumLabel
                      : copy.detailedLabel}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Summary language">
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setOutputLang(opt.code)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    outputLang === opt.code
                      ? 'bg-white text-violet-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.nativeLabel}
                </button>
              ))}
            </div>

            {activeMaterial?.hasFile && (
              <button
                type="button"
                onClick={openOriginalFile}
                disabled={previewLoading}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>Original File</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleGenerate(true)}
              disabled={loading}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{copy.regenerateSummary}</span>
            </button>
          </div>
        </div>

        <p className="text-xs text-slate-500 border-t border-slate-100 pt-3">
          {copy.summaryLanguageHint}
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {loading && (
        <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center justify-center text-center">
          <Loader2 className="w-7 h-7 text-violet-600 animate-spin mb-3" />
          <p className="text-sm font-medium text-slate-800">
            Analyzing document structure &amp; generating {lengthMode} summary in{' '}
            {LANGUAGE_OPTIONS.find((l) => l.code === outputLang)?.nativeLabel}...
          </p>
        </div>
      )}

      {!loading && summary && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Column: Subject/Topic Header, Easy Summary, Document Structure, Revision Points */}
          <div className="lg:col-span-7 space-y-6">
            <article className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6">
              <div className="border-b border-slate-100 pb-4 space-y-1.5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500">
                  <span className="font-semibold text-blue-700">{displaySubject}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-violet-700">{displayTopic}</span>
                  <span aria-hidden="true">·</span>
                  <span className="capitalize">{summary.lengthMode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{LANGUAGE_OPTIONS.find((l) => l.code === summary.language)?.nativeLabel}</span>
                </div>
                <h3 className="font-display text-xl sm:text-2xl font-semibold text-slate-900">
                  {activeMaterial?.title}
                </h3>
              </div>

              <div className="text-slate-700 text-sm sm:text-base leading-relaxed whitespace-pre-line">
                {summary.summaryText}
              </div>

              {summary.importantPoints.length > 0 && (
                <div className="pt-5 border-t border-slate-100">
                  <h4 className="font-display text-base font-semibold text-slate-900 mb-3 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-violet-600" />
                    <span>{copy.importantPoints}</span>
                  </h4>
                  <ul className="space-y-2.5">
                    {summary.importantPoints.map((pt, idx) => (
                      <li key={idx} className="flex items-start gap-3 text-sm text-slate-700 leading-relaxed">
                        <span className="font-mono text-xs font-semibold text-blue-600 mt-0.5 tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </article>

            {structureList.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h4 className="font-display text-base font-semibold text-slate-900 border-b border-slate-100 pb-3 flex items-center gap-2">
                  <ListTree className="w-4 h-4 text-blue-600" />
                  <span>{copy.documentStructure}</span>
                </h4>
                <ol className="divide-y divide-slate-100">
                  {structureList.map((sec, idx) => (
                    <li key={idx} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                      <span className="font-mono text-xs font-semibold text-slate-400 mt-0.5 tabular-nums shrink-0">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">{sec.section}</p>
                        <p className="text-sm text-slate-600 mt-0.5 leading-relaxed">
                          {sec.keyTakeaway}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>

          {/* Secondary Column: Important Definitions + Important Dates, Formulas & Facts */}
          <aside className="lg:col-span-5 space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h4 className="font-display text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
                {copy.keyDefinitions}
              </h4>
              {summary.definitions.length === 0 ? (
                <p className="text-sm text-slate-500">No key definitions extracted for this note.</p>
              ) : (
                <dl className="divide-y divide-slate-100">
                  {summary.definitions.map((def, idx) => (
                    <div key={idx} className="py-3 first:pt-0 last:pb-0">
                      <dt className="text-sm font-semibold text-violet-900">
                        {def.term}
                        {def.originalTerm &&
                          def.originalTerm.trim().toLowerCase() !== def.term.trim().toLowerCase() && (
                            <span className="ml-1.5 font-normal text-xs text-slate-500">
                              ({def.originalTerm})
                            </span>
                          )}
                      </dt>
                      <dd className="text-sm text-slate-600 mt-1 leading-relaxed">{def.definition}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h4 className="font-display text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
                {copy.datesFormulasFacts}
              </h4>
              {summary.datesFormulasFacts.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No specific dates, formulas, or numerical facts were detected in this section.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {summary.datesFormulasFacts.map((item, idx) => (
                    <div key={idx} className="py-3 first:pt-0 last:pb-0 space-y-1">
                      <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                        {categoryIcon(item.category)}
                        <span>{categoryLabel(item.category)}</span>
                      </div>
                      <p
                        className={`text-sm font-semibold text-slate-900 ${
                          item.category === 'formula' ? 'font-mono text-blue-800' : ''
                        }`}
                      >
                        {item.label}
                      </p>
                      <p className="text-sm text-slate-600 leading-relaxed">{item.detail}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </aside>
        </div>
      )}

      {previewUrl && activeMaterial && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <p className="text-sm font-semibold text-slate-900 truncate">
                {activeMaterial.originalFilename || activeMaterial.title}
              </p>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl(null);
                }}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center">
              {activeMaterial.mimeType?.startsWith('image/') ? (
                <img
                  src={previewUrl}
                  alt={activeMaterial.title}
                  className="max-w-full max-h-[70vh] rounded-lg object-contain"
                />
              ) : (
                <iframe
                  src={previewUrl}
                  title={activeMaterial.title}
                  className="w-full h-[70vh] rounded-lg bg-white border border-slate-200"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
