import React, { useRef, useState } from 'react';
import { Upload, FileText, Image as ImageIcon, Loader2, X, Sparkles } from 'lucide-react';
import { uploadMaterial } from '../api';
import { LANGUAGE_OPTIONS, UI_COPY } from '../i18n';
import type { NoteSummary, StudyLanguage, StudyMaterial } from '../types';

interface UploadPanelProps {
  language: StudyLanguage;
  onUploaded: (result: {
    material: StudyMaterial;
    initialSummary: NoteSummary | null;
    initialCollectionId?: string | null;
    initialFlashcardsCount?: number;
  }) => void;
  onCancel?: () => void;
}

export const UploadPanel: React.FC<UploadPanelProps> = ({ language, onUploaded, onCancel }) => {
  const copy = UI_COPY[language];
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [pastedText, setPastedText] = useState('');
  const [isHandwritten, setIsHandwritten] = useState(false);
  const [targetLang, setTargetLang] = useState<StudyLanguage>(language);
  const [dragActive, setDragActive] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFileChoose = (file: File | null) => {
    if (!file) return;
    setSelectedFile(file);
    setError(null);
    if (!title) {
      const base = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      setTitle(base);
    }
    if (file.type.startsWith('image/')) {
      setIsHandwritten(true);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0] ?? null;
    handleFileChoose(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile && !pastedText.trim()) {
      setError('Please select a file or paste your study notes.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const fd = new FormData();
      if (selectedFile) fd.append('file', selectedFile);
      if (title.trim()) fd.append('title', title.trim());
      if (subject.trim()) fd.append('subject', subject.trim());
      if (pastedText.trim()) fd.append('text', pastedText.trim());
      fd.append('language', targetLang);
      fd.append('isHandwritten', String(isHandwritten));

      const result = await uploadMaterial(fd);
      onUploaded(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload and analyze material.');
    } finally {
      setSubmitting(false);
    }
  };

  const isImage = selectedFile?.type.startsWith('image/');

  return (
    <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900">
            {copy.uploadFileOrNotes}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {copy.supportedFormats} · Automatically generates summaries &amp; flashcards (definitions, concepts, facts, formulas, dates).
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close upload form"
            className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
          dragActive
            ? 'border-blue-600 bg-blue-50/70'
            : selectedFile
              ? 'border-violet-300 bg-violet-50/40'
              : 'border-slate-300 hover:border-blue-400 hover:bg-slate-50'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.docx,.pptx,.txt,.md,.png,.jpg,.jpeg,.webp,.heic"
          className="hidden"
          onChange={(e) => handleFileChoose(e.target.files?.[0] ?? null)}
        />
        {selectedFile ? (
          <div className="flex flex-col items-center gap-2">
            {isImage ? (
              <ImageIcon className="w-8 h-8 text-violet-600" />
            ) : (
              <FileText className="w-8 h-8 text-blue-600" />
            )}
            <p className="text-sm font-medium text-slate-900">{selectedFile.name}</p>
            <p className="text-xs text-slate-500 tabular-nums">
              {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Click to change file
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <div className="w-11 h-11 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <p className="text-sm font-medium text-slate-900">
              Drag and drop a study file here, or click to browse
            </p>
            <p className="text-xs text-slate-500">
              Supports PDF, Word (.docx), PowerPoint (.pptx), Images &amp; Handwritten Notes
            </p>
          </div>
        )}
      </div>

      {isImage && (
        <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={isHandwritten}
            onChange={(e) => setIsHandwritten(e.target.checked)}
            className="w-4 h-4 rounded border-slate-300 text-violet-600 focus:ring-violet-600"
          />
          <span>{copy.handwrittenToggle}</span>
        </label>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="sm:col-span-1">
          <label htmlFor="mat-title" className="block text-sm font-medium text-slate-700 mb-1.5">
            {copy.titleLabel}
          </label>
          <input
            id="mat-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Auto-detected if left blank"
            className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
        </div>
        <div className="sm:col-span-1">
          <label htmlFor="mat-subject" className="block text-sm font-medium text-slate-700 mb-1.5">
            {copy.subjectLabel}
          </label>
          <input
            id="mat-subject"
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Auto-detected if left blank"
            className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
        </div>
        <div className="sm:col-span-1">
          <label htmlFor="mat-lang" className="block text-sm font-medium text-slate-700 mb-1.5">
            Initial Summary Language
          </label>
          <select
            id="mat-lang"
            value={targetLang}
            onChange={(e) => setTargetLang(e.target.value as StudyLanguage)}
            className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          >
            {LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label} ({opt.nativeLabel})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="mat-notes" className="block text-sm font-medium text-slate-700 mb-1.5">
          {copy.pasteNotesLabel}
        </label>
        <textarea
          id="mat-notes"
          rows={4}
          value={pastedText}
          onChange={(e) => setPastedText(e.target.value)}
          placeholder="Paste lecture notes, textbook excerpts, or revision outlines here..."
          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
        />
      </div>

      <div className="flex items-center justify-end gap-3 pt-1">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 disabled:opacity-60 rounded-lg transition-all flex items-center gap-2 whitespace-nowrap cursor-pointer"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Analyzing &amp; Summarizing...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>{copy.analyzeAndSave}</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
};
