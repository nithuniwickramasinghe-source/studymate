import React, { useEffect, useRef, useState } from 'react';
import {
  Bot,
  Globe,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
  User,
} from 'lucide-react';
import {
  clearChatHistory,
  fetchChatHistory,
  sendChatMessage,
  translateChatMessage,
} from '../api';
import { LANGUAGE_OPTIONS, UI_COPY } from '../i18n';
import type { ChatMessage, StudyLanguage, StudyMaterial, TutorMode } from '../types';

interface AssistantViewProps {
  materials: StudyMaterial[];
  selectedMaterialId: string | null;
  onSelectMaterial: (id: string) => void;
  language: StudyLanguage;
}

const STARTER_QUESTIONS: Record<StudyLanguage, string[]> = {
  en: [
    'Explain the hardest concept in these notes in simple language with an example.',
    'Walk me through the main process in these notes step by step.',
    'What are the key takeaways and common exam mistakes for this topic?',
  ],
  si: [
    'මෙම සටහන් වල ඇති අමාරුම සංකල්පය සරලව උදාහරණයක් සමඟ පැහැදිලි කරන්න.',
    'මෙම සටහන් වල ප්‍රධාන ක්‍රියාවලිය පියවරෙන් පියවර පැහැදිලි කරන්න.',
    'මෙම පාඩමේ ප්‍රධාන කරුණු සහ විභාගයේදී වළක්වා ගත යුතු වැරදි මොනවාද?',
  ],
  ta: [
    'இந்தக் குறிப்புகளில் உள்ள கடினமான கருத்தை எளிய மொழியில் உதாரணத்துடன் விளக்குங்கள்.',
    'இந்தக் குறிப்புகளில் உள்ள முக்கிய செயல்முறையை படிப்படியாக விளக்குங்கள்.',
    'இந்தப் பாடத்தின் முக்கிய கருத்துகள் மற்றும் தேர்வில் தவிர்க்க வேண்டிய தவறுகள் என்ன?',
  ],
};

const FOLLOW_UP_PROMPTS: Record<
  StudyLanguage,
  Array<{ label: string; prompt: string; mode: TutorMode }>
> = {
  en: [
    {
      label: 'Simpler language',
      prompt: 'Please explain your previous answer in even simpler, everyday language.',
      mode: 'simple',
    },
    {
      label: 'Step by step',
      prompt: 'Break down that explanation step by step so it is easy to follow.',
      mode: 'step_by_step',
    },
    {
      label: 'Give an example',
      prompt: 'Give me another clear, concrete example of what we just discussed.',
      mode: 'example',
    },
  ],
  si: [
    {
      label: 'තවත් සරලව',
      prompt: 'කරුණාකර ඔබේ පෙර පිළිතුර තවත් සරල භාෂාවෙන් පැහැදිලි කරන්න.',
      mode: 'simple',
    },
    {
      label: 'පියවරෙන් පියවර',
      prompt: 'එම පැහැදිලි කිරීම පියවරෙන් පියවර වෙන් කර පෙන්වන්න.',
      mode: 'step_by_step',
    },
    {
      label: 'උදාහරණයක් දෙන්න',
      prompt: 'අප දැන් සාකච්ඡා කළ කරුණට තවත් පැහැදිලි උදාහරණයක් දෙන්න.',
      mode: 'example',
    },
  ],
  ta: [
    {
      label: 'இன்னும் எளிமையாக',
      prompt: 'உங்கள் முந்தைய பதிலை இன்னும் எளிய மொழியில் விளக்குங்கள்.',
      mode: 'simple',
    },
    {
      label: 'படிப்படியாக',
      prompt: 'அந்த விளக்கத்தை படிப்படியாகப் பிரித்துத் தெளிவாகக் கூறுங்கள்.',
      mode: 'step_by_step',
    },
    {
      label: 'உதாரணம் கொடு',
      prompt: 'நாம் இப்போது பேசிய கருத்திற்கு இன்னொரு தெளிவான உதாரணம் கொடுங்கள்.',
      mode: 'example',
    },
  ],
};

function renderInlineBold(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedTutorText({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-800">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim();
        if (!line) {
          return <div key={idx} className="h-1" />;
        }
        if (line.startsWith('### ') || line.startsWith('## ')) {
          return (
            <p key={idx} className="font-display font-semibold text-slate-900 pt-1">
              {renderInlineBold(line.replace(/^#{2,3}\s+/, ''))}
            </p>
          );
        }
        if (/^[-*•]\s+/.test(line)) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-violet-600 font-bold mt-0.5 shrink-0">•</span>
              <span>{renderInlineBold(line.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          );
        }
        const numberedMatch = line.match(/^(\d+[.)])\s+(.*)$/);
        if (numberedMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="font-mono text-xs font-semibold text-blue-700 mt-1 tabular-nums shrink-0">
                {numberedMatch[1]}
              </span>
              <span>{renderInlineBold(numberedMatch[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

export const AssistantView: React.FC<AssistantViewProps> = ({
  materials,
  selectedMaterialId,
  onSelectMaterial,
  language,
}) => {
  const copy = UI_COPY[language];
  const activeMaterial =
    materials.find((m) => m.id === selectedMaterialId) ?? materials[0] ?? null;

  const [outputLang, setOutputLang] = useState<StudyLanguage>(language);
  const [tutorMode, setTutorMode] = useState<TutorMode>('balanced');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [displayedLangByMsg, setDisplayedLangByMsg] = useState<Record<string, StudyLanguage>>({});
  const [translatingKey, setTranslatingKey] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setOutputLang(language);
  }, [language]);

  useEffect(() => {
    if (!activeMaterial) {
      setMessages([]);
      return;
    }
    setLoading(true);
    setError(null);
    fetchChatHistory(activeMaterial.id)
      .then((msgs) => {
        setMessages(msgs);
        const initialViewLangs: Record<string, StudyLanguage> = {};
        for (const m of msgs) {
          initialViewLangs[m.id] = m.language;
        }
        setDisplayedLangByMsg(initialViewLangs);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load tutor session.'))
      .finally(() => setLoading(false));
  }, [activeMaterial?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleSend = async (questionText: string, overrideMode?: TutorMode) => {
    const trimmed = questionText.trim();
    if (!trimmed || !activeMaterial || sending) return;

    setSending(true);
    setError(null);
    setInput('');
    try {
      const res = await sendChatMessage(activeMaterial.id, {
        question: trimmed,
        language: outputLang,
        tutorMode: overrideMode ?? tutorMode,
      });
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      setDisplayedLangByMsg((prev) => ({
        ...prev,
        [res.assistantMessage.id]: res.assistantMessage.language,
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reach your AI tutor.');
      setInput(trimmed);
    } finally {
      setSending(false);
    }
  };

  const handleTranslateMessage = async (msg: ChatMessage, targetLang: StudyLanguage) => {
    const currentShown = displayedLangByMsg[msg.id] ?? msg.language;
    if (currentShown === targetLang) return;

    if (targetLang === msg.language || msg.translations?.[targetLang]) {
      setDisplayedLangByMsg((prev) => ({ ...prev, [msg.id]: targetLang }));
      return;
    }

    const key = `${msg.id}:${targetLang}`;
    setTranslatingKey(key);
    setError(null);
    try {
      const res = await translateChatMessage(msg.id, targetLang);
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, translations: res.translations } : m))
      );
      setDisplayedLangByMsg((prev) => ({ ...prev, [msg.id]: targetLang }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to translate explanation.');
    } finally {
      setTranslatingKey(null);
    }
  };

  const handleClear = async () => {
    if (!activeMaterial) return;
    try {
      await clearChatHistory(activeMaterial.id);
      setMessages([]);
      setDisplayedLangByMsg({});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start a new study session.');
    }
  };

  if (materials.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <MessageSquare className="w-10 h-10 text-blue-600 mx-auto mb-3" />
        <h3 className="font-display text-lg font-semibold text-slate-900">
          {copy.emptyLibraryTitle}
        </h3>
        <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">{copy.emptyLibraryDesc}</p>
      </div>
    );
  }

  const tutorModes: Array<{ id: TutorMode; label: string }> = [
    { id: 'balanced', label: copy.tutorBalanced },
    { id: 'simple', label: copy.tutorSimple },
    { id: 'step_by_step', label: copy.tutorStepByStep },
    { id: 'example', label: copy.tutorExamples },
  ];

  const lastMessage = messages[messages.length - 1] ?? null;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl flex flex-col h-[calc(100vh-205px)] min-h-[580px] overflow-hidden">
      {/* Header: Document Source, Language & New Session */}
      <div className="px-5 py-4 border-b border-slate-200 space-y-3 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1 max-w-md">
              <select
                aria-label="Select study material for AI personal tutor"
                value={activeMaterial?.id ?? ''}
                onChange={(e) => onSelectMaterial(e.target.value)}
                className="w-full px-3 py-1.5 text-sm font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-blue-600"
              >
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title} ({m.subject})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Tutor response language">
              {LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => setOutputLang(opt.code)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    outputLang === opt.code
                      ? 'bg-white text-blue-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.nativeLabel}
                </button>
              ))}
            </div>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 border border-slate-200 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{copy.newSessionLabel}</span>
              </button>
            )}
          </div>
        </div>

        {/* Tutoring Style Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            {tutorModes.map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => setTutorMode(mode.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  tutorMode === mode.id
                    ? 'bg-violet-50 text-violet-700 border border-violet-200'
                    : 'text-slate-600 hover:bg-slate-50 border border-transparent'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {activeMaterial && (
            <span className="text-xs text-slate-400 truncate">
              {activeMaterial.subject} · {activeMaterial.primaryTopic}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="mx-5 mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Conversation Area */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5 bg-slate-50/40">
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
          </div>
        ) : messages.length === 0 ? (
          <div className="max-w-xl mx-auto py-8 text-center space-y-5">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center mx-auto">
              <Sparkles className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-display text-lg font-semibold text-slate-900">
                Hi! Let&rsquo;s study &ldquo;{activeMaterial?.title}&rdquo; together
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Ask any question from your uploaded notes. I can explain hard concepts simply, break steps down one by one, give clear examples, and translate explanations between English, Sinhala, and Tamil.
              </p>
            </div>
            <div className="space-y-2 text-left">
              {STARTER_QUESTIONS[outputLang].map((q, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSend(q)}
                  className="w-full px-4 py-3 text-sm text-slate-700 bg-white hover:bg-blue-50 hover:text-blue-800 border border-slate-200 rounded-xl transition-colors text-left cursor-pointer"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const activeViewLang = displayedLangByMsg[msg.id] ?? msg.language;
            const displayedText =
              msg.role === 'assistant' && activeViewLang !== msg.language
                ? msg.translations?.[activeViewLang] || msg.content
                : msg.content;
            const isLastAssistant =
              msg.role === 'assistant' && lastMessage?.id === msg.id && !sending;

            return (
              <div
                key={msg.id}
                className={`flex items-start gap-3 ${
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                    <Bot className="w-4 h-4" />
                  </div>
                )}

                <div className={`max-w-2xl space-y-2 ${msg.role === 'user' ? '' : 'w-full'}`}>
                  <div
                    className={`rounded-2xl px-4 py-3.5 ${
                      msg.role === 'user'
                        ? 'bg-blue-600 text-white text-sm leading-relaxed whitespace-pre-line'
                        : 'bg-white border border-slate-200'
                    }`}
                  >
                    {msg.role === 'user' ? (
                      msg.content
                    ) : (
                      <FormattedTutorText text={displayedText} />
                    )}

                    {/* Inline Trilingual Translation Controls on Tutor Responses */}
                    {msg.role === 'assistant' && (
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex flex-wrap items-center gap-1.5 text-slate-500">
                          <Globe className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span>{copy.translateToLabel}</span>
                          {LANGUAGE_OPTIONS.map((opt) => {
                            const isCurrent = activeViewLang === opt.code;
                            const isTranslatingThis = translatingKey === `${msg.id}:${opt.code}`;
                            return (
                              <button
                                key={opt.code}
                                type="button"
                                disabled={Boolean(translatingKey)}
                                onClick={() => handleTranslateMessage(msg, opt.code)}
                                className={`px-2 py-0.5 rounded transition-colors cursor-pointer ${
                                  isCurrent
                                    ? 'font-semibold text-blue-700 bg-blue-50'
                                    : 'text-slate-600 hover:text-violet-700 hover:bg-violet-50'
                                }`}
                              >
                                {isTranslatingThis ? 'Translating...' : opt.nativeLabel}
                              </button>
                            );
                          })}
                        </div>

                        <span className="text-slate-400 tabular-nums">
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Quick Follow-Up Actions on Latest Reply */}
                  {isLastAssistant && (
                    <div className="flex flex-wrap items-center gap-2 pl-1">
                      {FOLLOW_UP_PROMPTS[outputLang].map((action, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSend(action.prompt, action.mode)}
                          className="px-3 py-1 text-xs font-medium text-violet-700 bg-white border border-violet-200 hover:bg-violet-50 rounded-lg transition-colors cursor-pointer"
                        >
                          {action.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0 mt-0.5">
                    <User className="w-4 h-4" />
                  </div>
                )}
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 text-sm text-slate-600 flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
              <span>Preparing a clear explanation from your notes...</span>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Chat Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSend(input);
        }}
        className="p-4 border-t border-slate-200 bg-white flex items-center gap-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={copy.askPlaceholder}
          className="flex-1 px-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-4 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-700 hover:to-violet-700 disabled:opacity-50 rounded-xl flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span>{copy.send}</span>
        </button>
      </form>
    </div>
  );
};
