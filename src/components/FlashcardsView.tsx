import React, { useEffect, useMemo, useState } from 'react';
import {
  BookmarkCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FolderPlus,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCw,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  createCollection,
  createManualFlashcard,
  deleteCollection,
  deleteFlashcard,
  fetchCollections,
  fetchFlashcards,
  generateFlashcards,
  updateFlashcard,
} from '../api';
import { LANGUAGE_OPTIONS, UI_COPY } from '../i18n';
import type {
  Flashcard,
  FlashcardCategory,
  FlashcardCollection,
  StudyLanguage,
  StudyMaterial,
} from '../types';

interface FlashcardsViewProps {
  materials: StudyMaterial[];
  selectedMaterialId: string | null;
  language: StudyLanguage;
  initialCollectionId?: string | null;
  onClearInitialCollection?: () => void;
}

type MasteryFilter = 'all' | 'need_practice' | 'know' | 'new';
type CategoryFilter = 'all' | FlashcardCategory;

const FLASHCARD_CATEGORIES: FlashcardCategory[] = [
  'definition',
  'concept',
  'fact',
  'formula',
  'event',
];

export const FlashcardsView: React.FC<FlashcardsViewProps> = ({
  materials,
  selectedMaterialId,
  language,
  initialCollectionId,
  onClearInitialCollection,
}) => {
  const copy = UI_COPY[language];
  const [collections, setCollections] = useState<FlashcardCollection[]>([]);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [activeCollectionId, setActiveCollectionId] = useState<string>(
    initialCollectionId || 'all'
  );
  const [masteryFilter, setMasteryFilter] = useState<MasteryFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [roundCompleted, setRoundCompleted] = useState(false);
  const [shuffleOrder, setShuffleOrder] = useState<string[] | null>(null);

  const [genMaterialId, setGenMaterialId] = useState<string>(
    selectedMaterialId || materials[0]?.id || ''
  );
  const [genLang, setGenLang] = useState<StudyLanguage>(language);
  const [genCount, setGenCount] = useState<number>(8);
  const [genCollectionId, setGenCollectionId] = useState<string>('');
  const [newColTitle, setNewColTitle] = useState('');
  const [showNewColForm, setShowNewColForm] = useState(false);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualQ, setManualQ] = useState('');
  const [manualA, setManualA] = useState('');
  const [manualTopic, setManualTopic] = useState('');
  const [manualCategory, setManualCategory] = useState<FlashcardCategory>('concept');

  const [editingCardId, setEditingCardId] = useState<string | null>(null);
  const [editQ, setEditQ] = useState('');
  const [editA, setEditA] = useState('');
  const [editTopic, setEditTopic] = useState('');
  const [editCategory, setEditCategory] = useState<FlashcardCategory>('concept');
  const [editCollectionId, setEditCollectionId] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [savedNoticeId, setSavedNoticeId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setGenLang(language);
  }, [language]);

  useEffect(() => {
    if (initialCollectionId) {
      setActiveCollectionId(initialCollectionId);
      setMasteryFilter('all');
      setCategoryFilter('all');
      setRoundCompleted(false);
      onClearInitialCollection?.();
    }
  }, [initialCollectionId, onClearInitialCollection]);

  useEffect(() => {
    if (selectedMaterialId) setGenMaterialId(selectedMaterialId);
    else if (!genMaterialId && materials[0]) setGenMaterialId(materials[0].id);
  }, [selectedMaterialId, materials, genMaterialId]);

  const categoryLabel = (cat: FlashcardCategory): string => {
    switch (cat) {
      case 'definition':
        return copy.catDefinition;
      case 'concept':
        return copy.catConcept;
      case 'fact':
        return copy.catFact;
      case 'formula':
        return copy.catFormula;
      case 'event':
        return copy.catEvent;
    }
  };

  const masteryLabel = (level: number): string => {
    if (level >= 2) return copy.mastered;
    if (level === 1) return copy.stillLearning;
    return copy.newCardLabel;
  };

  const loadData = async (colFilter = activeCollectionId) => {
    setLoading(true);
    try {
      const [cols, fetchedCards] = await Promise.all([
        fetchCollections(),
        fetchFlashcards(colFilter === 'all' ? undefined : colFilter),
      ]);
      setCollections(cols);
      setCards(fetchedCards);
      setShuffleOrder(null);
      setCurrentIndex(0);
      setFlipped(false);
      setRoundCompleted(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load flashcards.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(activeCollectionId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCollectionId]);

  const counts = useMemo(() => {
    let needPractice = 0;
    let know = 0;
    let fresh = 0;
    for (const c of cards) {
      if (c.masteryLevel >= 2) know += 1;
      else if (c.masteryLevel === 1) needPractice += 1;
      else fresh += 1;
    }
    return { total: cards.length, needPractice, know, fresh };
  }, [cards]);

  const visibleCards = useMemo(() => {
    const filtered = cards.filter((c) => {
      if (masteryFilter === 'need_practice' && c.masteryLevel !== 1) return false;
      if (masteryFilter === 'know' && c.masteryLevel < 2) return false;
      if (masteryFilter === 'new' && c.masteryLevel !== 0) return false;
      if (categoryFilter !== 'all' && c.cardType !== categoryFilter) return false;
      return true;
    });

    if (!shuffleOrder) return filtered;
    const orderMap = new Map(shuffleOrder.map((id, idx) => [id, idx]));
    return [...filtered].sort((a, b) => {
      const ia = orderMap.get(a.id) ?? 999999;
      const ib = orderMap.get(b.id) ?? 999999;
      return ia - ib;
    });
  }, [cards, masteryFilter, categoryFilter, shuffleOrder]);

  useEffect(() => {
    if (currentIndex >= visibleCards.length && visibleCards.length > 0) {
      setCurrentIndex(visibleCards.length - 1);
    }
  }, [visibleCards.length, currentIndex]);

  const activeCard = visibleCards[currentIndex] ?? null;

  const flashSavedIndicator = (cardId: string) => {
    setSavedNoticeId(cardId);
    window.setTimeout(() => {
      setSavedNoticeId((prev) => (prev === cardId ? null : prev));
    }, 2000);
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genMaterialId) return;
    setGenerating(true);
    setError(null);
    try {
      const res = await generateFlashcards({
        materialId: genMaterialId,
        language: genLang,
        count: genCount,
        collectionId: genCollectionId || null,
      });
      setMasteryFilter('all');
      setCategoryFilter('all');
      if (res.collectionId) {
        setActiveCollectionId(res.collectionId);
      }
      await loadData(res.collectionId || activeCollectionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate flashcards.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColTitle.trim()) return;
    try {
      const col = await createCollection({
        title: newColTitle.trim(),
        subject: 'Study Deck',
        language: genLang,
      });
      setNewColTitle('');
      setShowNewColForm(false);
      setCollections((prev) => [col, ...prev]);
      setActiveCollectionId(col.id);
      setGenCollectionId(col.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create collection.');
    }
  };

  const handleDeleteCollection = async (id: string) => {
    try {
      await deleteCollection(id);
      const nextCol = activeCollectionId === id ? 'all' : activeCollectionId;
      if (activeCollectionId === id) setActiveCollectionId('all');
      if (genCollectionId === id) setGenCollectionId('');
      await loadData(nextCol);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete collection.');
    }
  };

  const handleAddManualCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualQ.trim() || !manualA.trim()) return;
    setError(null);
    try {
      await createManualFlashcard({
        question: manualQ.trim(),
        answer: manualA.trim(),
        topic: manualTopic.trim() || 'General',
        cardType: manualCategory,
        collectionId: activeCollectionId !== 'all' ? activeCollectionId : genCollectionId || null,
        language: genLang,
      });
      setManualQ('');
      setManualA('');
      setManualTopic('');
      setManualCategory('concept');
      setShowManualForm(false);
      setMasteryFilter('all');
      await loadData(activeCollectionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create flashcard.');
    }
  };

  const startEditing = (card: Flashcard) => {
    setEditingCardId(card.id);
    setEditQ(card.question);
    setEditA(card.answer);
    setEditTopic(card.topic);
    setEditCategory(card.cardType);
    setEditCollectionId(card.collectionId ?? '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCardId || !editQ.trim() || !editA.trim()) return;
    setSavingEdit(true);
    setError(null);
    try {
      const updated = await updateFlashcard(editingCardId, {
        question: editQ.trim(),
        answer: editA.trim(),
        topic: editTopic.trim() || 'General',
        cardType: editCategory,
        collectionId: editCollectionId || null,
      });

      if (activeCollectionId !== 'all' && updated.collectionId !== activeCollectionId) {
        await loadData(activeCollectionId);
      } else {
        setCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        const cols = await fetchCollections();
        setCollections(cols);
      }
      flashSavedIndicator(updated.id);
      setEditingCardId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save flashcard edits.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleMastery = async (card: Flashcard, level: number) => {
    setError(null);
    try {
      const updated = await updateFlashcard(card.id, { masteryLevel: level, reviewed: true });
      setCards((prev) => prev.map((c) => (c.id === card.id ? updated : c)));

      const remainingAfterFilter =
        masteryFilter === 'need_practice' && level !== 1
          ? visibleCards.length - 1
          : masteryFilter === 'know' && level < 2
            ? visibleCards.length - 1
            : masteryFilter === 'new'
              ? visibleCards.length - 1
              : visibleCards.length;

      setFlipped(false);
      if (remainingAfterFilter <= 0) {
        setRoundCompleted(true);
      } else if (currentIndex < visibleCards.length - 1) {
        if (
          (masteryFilter === 'need_practice' && level !== 1) ||
          (masteryFilter === 'know' && level < 2) ||
          masteryFilter === 'new'
        ) {
          // Current item leaves filtered view, so same index points to next card.
          setCurrentIndex((i) => Math.min(i, remainingAfterFilter - 1));
        } else {
          setCurrentIndex((i) => i + 1);
        }
      } else {
        setRoundCompleted(true);
      }

      const cols = await fetchCollections();
      setCollections(cols);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update practice status.');
    }
  };

  const handleSaveToCollection = async (cardId: string, collectionId: string) => {
    setError(null);
    try {
      const target = collectionId || null;
      const updated = await updateFlashcard(cardId, { collectionId: target });
      flashSavedIndicator(cardId);
      if (activeCollectionId !== 'all' && target !== activeCollectionId) {
        await loadData(activeCollectionId);
      } else {
        setCards((prev) => prev.map((c) => (c.id === cardId ? updated : c)));
        const cols = await fetchCollections();
        setCollections(cols);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save card to collection.');
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    setError(null);
    try {
      await deleteFlashcard(cardId);
      if (editingCardId === cardId) setEditingCardId(null);
      await loadData(activeCollectionId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete card.');
    }
  };

  const handleShuffle = () => {
    const ids = cards.map((c) => c.id);
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    setShuffleOrder(ids);
    setCurrentIndex(0);
    setFlipped(false);
    setRoundCompleted(false);
  };

  const handlePracticeAgain = (filter: MasteryFilter = masteryFilter) => {
    setMasteryFilter(filter);
    setCurrentIndex(0);
    setFlipped(false);
    setRoundCompleted(false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <aside className="lg:col-span-4 space-y-5">
        {/* Collections Panel */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              {copy.collectionsLabel}
            </h3>
            <button
              type="button"
              onClick={() => setShowNewColForm((v) => !v)}
              className="text-xs font-medium text-blue-600 hover:text-blue-700 flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>{copy.newCollection}</span>
            </button>
          </div>

          {showNewColForm && (
            <form onSubmit={handleCreateCollection} className="flex gap-2">
              <input
                type="text"
                value={newColTitle}
                onChange={(e) => setNewColTitle(e.target.value)}
                placeholder="Collection name..."
                className="flex-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 whitespace-nowrap cursor-pointer"
              >
                Save
              </button>
            </form>
          )}

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => {
                setActiveCollectionId('all');
                setMasteryFilter('all');
                setCategoryFilter('all');
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                activeCollectionId === 'all'
                  ? 'bg-blue-50 text-blue-700 font-medium'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="truncate">{copy.allCards}</span>
            </button>

            {collections.map((col) => (
              <div
                key={col.id}
                className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors ${
                  activeCollectionId === col.id
                    ? 'bg-blue-50 text-blue-700 font-medium'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveCollectionId(col.id);
                    setMasteryFilter('all');
                    setCategoryFilter('all');
                  }}
                  className="flex-1 text-left truncate cursor-pointer"
                >
                  {col.title}
                </button>
                <div className="flex items-center gap-2 shrink-0 ml-2">
                  <span className="text-xs text-slate-500 tabular-nums">
                    {col.masteredCount ?? 0}/{col.cardCount ?? 0}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteCollection(col.id)}
                    aria-label={`Delete ${col.title}`}
                    className="p-1 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* AI Flashcard Generator Form */}
        <form onSubmit={handleGenerate} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-600" />
            <span>{copy.generateFlashcards}</span>
          </h3>

          {materials.length === 0 ? (
            <p className="text-xs text-slate-500">
              Upload a study note first to automatically generate flashcards.
            </p>
          ) : (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Source Material</label>
                <select
                  value={genMaterialId}
                  onChange={(e) => setGenMaterialId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg"
                >
                  {materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Language</label>
                  <select
                    value={genLang}
                    onChange={(e) => setGenLang(e.target.value as StudyLanguage)}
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
                  <label className="block text-xs font-medium text-slate-600 mb-1">Card Count</label>
                  <select
                    value={genCount}
                    onChange={(e) => setGenCount(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg tabular-nums"
                  >
                    <option value={6}>6 cards</option>
                    <option value={8}>8 cards</option>
                    <option value={12}>12 cards</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {copy.saveToCollection}
                </label>
                <select
                  value={genCollectionId}
                  onChange={(e) => setGenCollectionId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg"
                >
                  <option value="">Auto-create collection from note</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={generating}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 disabled:opacity-60 rounded-lg flex items-center justify-center gap-2 cursor-pointer"
              >
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Generating Cards...</span>
                  </>
                ) : (
                  <span>{copy.generateFlashcards}</span>
                )}
              </button>
            </>
          )}

          <div className="pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              className="w-full py-2 px-3 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Custom Flashcard</span>
            </button>
          </div>
        </form>

        {/* Manual Flashcard Creator */}
        {showManualForm && (
          <form onSubmit={handleAddManualCard} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-sm font-semibold text-slate-900">New Flashcard</h4>
              <button
                type="button"
                onClick={() => setShowManualForm(false)}
                className="p-1 text-slate-400 hover:text-slate-700 rounded"
                aria-label="Close new flashcard form"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={manualQ}
              onChange={(e) => setManualQ(e.target.value)}
              placeholder="Front: Question, term, or prompt..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <textarea
              rows={3}
              required
              value={manualA}
              onChange={(e) => setManualA(e.target.value)}
              placeholder="Back: Answer or explanation..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={manualCategory}
                onChange={(e) => setManualCategory(e.target.value as FlashcardCategory)}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              >
                {FLASHCARD_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {categoryLabel(cat)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={manualTopic}
                onChange={(e) => setManualTopic(e.target.value)}
                placeholder="Topic (optional)"
                className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              Save Flashcard
            </button>
          </form>
        )}
      </aside>

      <section className="lg:col-span-8 space-y-5">
        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {/* Filter & Practice Controls */}
        {!loading && cards.length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Filter by practice status">
              {(
                [
                  { id: 'all', label: `All (${counts.total})` },
                  { id: 'need_practice', label: `${copy.stillLearning} (${counts.needPractice})` },
                  { id: 'know', label: `${copy.mastered} (${counts.know})` },
                  { id: 'new', label: `${copy.newCardLabel} (${counts.fresh})` },
                ] as Array<{ id: MasteryFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setMasteryFilter(tab.id);
                    setCurrentIndex(0);
                    setFlipped(false);
                    setRoundCompleted(false);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums cursor-pointer ${
                    masteryFilter === tab.id
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filter by card category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value as CategoryFilter);
                  setCurrentIndex(0);
                  setFlipped(false);
                  setRoundCompleted(false);
                }}
                className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="all">All Card Types</option>
                {FLASHCARD_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {categoryLabel(cat)}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleShuffle}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>{copy.shuffleDeck}</span>
              </button>

              <button
                type="button"
                onClick={() => handlePracticeAgain(masteryFilter)}
                className="px-2.5 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/60 hover:bg-blue-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{copy.practiceAgain}</span>
              </button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center justify-center">
            <Loader2 className="w-7 h-7 text-blue-600 animate-spin mb-2" />
            <p className="text-sm text-slate-600">Loading flashcards...</p>
          </div>
        ) : cards.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
            <Layers className="w-10 h-10 text-violet-600 mx-auto mb-3" />
            <h3 className="font-display text-lg font-semibold text-slate-900">No flashcards yet</h3>
            <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
              Upload study notes or select a source note on the left to automatically generate flashcards covering definitions, key concepts, facts, formulas, and dates.
            </p>
          </div>
        ) : visibleCards.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              No flashcards match the selected filter in this collection.
            </p>
            <button
              type="button"
              onClick={() => {
                setMasteryFilter('all');
                setCategoryFilter('all');
                setCurrentIndex(0);
                setRoundCompleted(false);
              }}
              className="px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
            >
              Show All Cards
            </button>
          </div>
        ) : roundCompleted ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-5">
            <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-display text-xl font-bold text-slate-900">
                Practice Round Complete
              </h3>
              <p className="text-sm text-slate-600 tabular-nums">
                {copy.mastered}: <span className="font-semibold text-emerald-700">{counts.know}</span>
                {' · '}
                {copy.stillLearning}:{' '}
                <span className="font-semibold text-amber-700">{counts.needPractice}</span>
                {' · '}
                {copy.newCardLabel}: <span className="font-semibold text-slate-700">{counts.fresh}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {counts.needPractice > 0 && (
                <button
                  type="button"
                  onClick={() => handlePracticeAgain('need_practice')}
                  className="px-4 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 rounded-lg cursor-pointer"
                >
                  {copy.needPracticeOnly} ({counts.needPractice})
                </button>
              )}
              <button
                type="button"
                onClick={() => handlePracticeAgain('all')}
                className="px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                {copy.practiceAgain}
              </button>
            </div>
          </div>
        ) : (
          activeCard && (
            <div className="space-y-5">
              {/* Unboxed Metadata Bar (Zero-Pill Rule) */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-violet-700">
                    {categoryLabel(activeCard.cardType)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-slate-900">{activeCard.topic}</span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      activeCard.masteryLevel >= 2
                        ? 'font-medium text-emerald-700'
                        : activeCard.masteryLevel === 1
                          ? 'font-medium text-amber-700'
                          : 'text-slate-500'
                    }
                  >
                    {masteryLabel(activeCard.masteryLevel)}
                  </span>
                  {activeCard.timesReviewed > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Reviewed {activeCard.timesReviewed}×</span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  {savedNoticeId === activeCard.id && (
                    <span className="text-emerald-700 font-medium flex items-center gap-1">
                      <BookmarkCheck className="w-3.5 h-3.5" />
                      <span>{copy.savedNotice}</span>
                    </span>
                  )}
                  <span className="font-mono tabular-nums text-slate-600">
                    {currentIndex + 1} / {visibleCards.length}
                  </span>
                </div>
              </div>

              {/* Edit Card Inline Panel OR 3D Flip Card */}
              {editingCardId === activeCard.id ? (
                <form
                  onSubmit={handleSaveEdit}
                  className="bg-white border border-blue-200 rounded-2xl p-6 space-y-4"
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <h4 className="font-display text-base font-semibold text-slate-900">
                      {copy.editCard}
                    </h4>
                    <button
                      type="button"
                      onClick={() => setEditingCardId(null)}
                      className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                      aria-label="Cancel editing"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Front — Question
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={editQ}
                      onChange={(e) => setEditQ(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Back — Answer
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={editA}
                      onChange={(e) => setEditA(e.target.value)}
                      className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Category
                      </label>
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as FlashcardCategory)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                      >
                        {FLASHCARD_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {categoryLabel(cat)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Topic
                      </label>
                      <input
                        type="text"
                        value={editTopic}
                        onChange={(e) => setEditTopic(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Collection
                      </label>
                      <select
                        value={editCollectionId}
                        onChange={(e) => setEditCollectionId(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                      >
                        <option value="">No specific collection</option>
                        {collections.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setEditingCardId(null)}
                      className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg cursor-pointer"
                    >
                      {savingEdit ? 'Saving...' : copy.saveChanges}
                    </button>
                  </div>
                </form>
              ) : (
                <div
                  onClick={() => setFlipped((f) => !f)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setFlipped((f) => !f);
                    }
                  }}
                  aria-label="Flip flashcard"
                  className="perspective-1000 w-full cursor-pointer select-none focus:outline-none"
                >
                  <div
                    className={`relative w-full min-h-[290px] transition-transform duration-300 preserve-3d ${
                      flipped ? 'rotate-y-180' : ''
                    }`}
                  >
                    <div className="absolute inset-0 backface-hidden bg-white border border-slate-200 rounded-2xl p-8 flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-slate-400">
                        <span className="font-medium text-blue-600">
                          Question · {categoryLabel(activeCard.cardType)}
                        </span>
                        <span className="flex items-center gap-1">
                          <RotateCw className="w-3.5 h-3.5" />
                          <span>{copy.flipCardHint}</span>
                        </span>
                      </div>
                      <p className="font-display text-xl sm:text-2xl font-semibold text-slate-900 text-center my-auto px-4 leading-snug">
                        {activeCard.question}
                      </p>
                      <div className="text-xs text-slate-400 text-center">
                        {LANGUAGE_OPTIONS.find((l) => l.code === activeCard.language)?.nativeLabel}
                      </div>
                    </div>

                    <div className="absolute inset-0 backface-hidden rotate-y-180 bg-gradient-to-br from-blue-600 to-violet-700 text-white rounded-2xl p-8 flex flex-col justify-between">
                      <div className="flex items-center justify-between text-xs text-blue-100">
                        <span className="font-medium">
                          Answer · {categoryLabel(activeCard.cardType)}
                        </span>
                        <span className="flex items-center gap-1">
                          <RotateCw className="w-3.5 h-3.5" />
                          <span>Click to view question</span>
                        </span>
                      </div>
                      <p className="text-base sm:text-xl font-medium text-center my-auto px-4 leading-relaxed">
                        {activeCard.answer}
                      </p>
                      <div className="text-xs text-blue-100 text-center">{activeCard.topic}</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Card Practice & Management Controls */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentIndex === 0}
                    onClick={() => {
                      setFlipped(false);
                      setEditingCardId(null);
                      setCurrentIndex((i) => Math.max(0, i - 1));
                    }}
                    className="p-2 border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    aria-label="Previous card"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFlipped((f) => !f)}
                    className="px-3 py-2 border border-slate-200 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span>Flip</span>
                  </button>
                  <button
                    type="button"
                    disabled={currentIndex >= visibleCards.length - 1}
                    onClick={() => {
                      setFlipped(false);
                      setEditingCardId(null);
                      setCurrentIndex((i) => Math.min(visibleCards.length - 1, i + 1));
                    }}
                    className="p-2 border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                    aria-label="Next card"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleMastery(activeCard, 1)}
                    className="px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {copy.stillLearning}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMastery(activeCard, 2)}
                    className="px-3.5 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{copy.mastered}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <select
                    aria-label={copy.saveToCollection}
                    value={activeCard.collectionId ?? ''}
                    onChange={(e) => handleSaveToCollection(activeCard.id, e.target.value)}
                    className="px-2.5 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <option value="">{copy.saveToCollection}...</option>
                    {collections.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      editingCardId === activeCard.id
                        ? setEditingCardId(null)
                        : startEditing(activeCard)
                    }
                    aria-label={copy.editCard}
                    title={copy.editCard}
                    className={`p-2 rounded-lg cursor-pointer ${
                      editingCardId === activeCard.id
                        ? 'text-blue-700 bg-blue-50'
                        : 'text-slate-500 hover:text-blue-600 hover:bg-slate-50'
                    }`}
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteCard(activeCard.id)}
                    aria-label="Delete flashcard"
                    title="Delete flashcard"
                    className="p-2 text-slate-400 hover:text-red-600 hover:bg-slate-50 rounded-lg cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Deck Cards Overview List */}
              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                <div className="px-5 py-3 text-xs font-semibold text-slate-500 flex items-center justify-between">
                  <span>Deck Cards ({visibleCards.length})</span>
                  <span>Click any card to practice, edit, or remove</span>
                </div>
                {visibleCards.map((c, idx) => (
                  <div
                    key={c.id}
                    className={`px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors ${
                      idx === currentIndex ? 'bg-blue-50/60' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentIndex(idx);
                        setFlipped(false);
                        setEditingCardId(null);
                      }}
                      className="flex-1 text-left min-w-0 cursor-pointer"
                    >
                      <p className="text-sm font-medium text-slate-900 truncate">{c.question}</p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {categoryLabel(c.cardType)} · {c.topic} · {masteryLabel(c.masteryLevel)}
                      </p>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setCurrentIndex(idx);
                          setFlipped(false);
                          startEditing(c);
                        }}
                        aria-label={`Edit ${c.question}`}
                        className="p-1.5 text-slate-400 hover:text-blue-600 rounded cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCard(c.id)}
                        aria-label={`Delete ${c.question}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <span className="text-xs font-mono text-slate-400 tabular-nums ml-1">
                        #{idx + 1}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        )}
      </section>
    </div>
  );
};
