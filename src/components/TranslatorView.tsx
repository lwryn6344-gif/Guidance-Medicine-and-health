import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Languages,
  Send,
  Volume2,
  RefreshCw,
  Trash2,
  MessageSquarePlus,
  Loader2,
  Clock,
  Info,
  ArrowRight,
  X,
} from 'lucide-react';
import { WORLD_LANGUAGES, type UIStrings } from '../data/languages';
import {
  clearAllTranslationHistory,
  deleteVoiceHistoryItem,
  getLocalTranslationHistory,
  getVoiceHistory,
  getVoiceQueue,
  removeVoiceFromQueue,
  saveVoiceHistory,
  updateVoiceQueueItem,
  type QueuedVoiceItem,
  type VoiceTranslationRecord,
} from '../lib/db';
import { blobToBase64 } from '../lib/imageCompression';
import { formatFriendlyApiError, postGeminiJson } from '../lib/apiClient';
import {
  base64WavToBlobUrl,
  playWavBase64Immediately,
  stopActivePlayback,
  unlockAudioPlayback,
} from '../lib/audioPlayer';
import {
  cleanClinicalNoteText,
  formatLanguagePairDisplay,
} from '../lib/languageFormat';
import { VoiceRecorderCard } from './VoiceRecorderCard';

interface TranslatorViewProps {
  t: UIStrings;
  uiLanguageName: string;
  isOnline: boolean;
}

interface SmartQuestionItem {
  patientQuestion: string;
  doctorQuestion: string;
  rationale: string;
}

export const TranslatorView: React.FC<TranslatorViewProps> = ({
  t,
  uiLanguageName,
  isOnline,
}) => {
  const [targetLanguage, setTargetLanguage] = useState('Arabic (All Dialects)');
  const [customTargetLang, setCustomTargetLang] = useState('');
  const [voiceName, setVoiceName] = useState('Kore');
  const [sourceHint, setSourceHint] = useState(
    'Auto-detect (All World Languages & Iraqi Arabic)'
  );
  const [textInput, setTextInput] = useState('');
  const [isTranslatingText, setIsTranslatingText] = useState(false);
  const [isRetryingText, setIsRetryingText] = useState(false);
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [activeResult, setActiveResult] = useState<VoiceTranslationRecord | null>(null);
  const [history, setHistory] = useState<VoiceTranslationRecord[]>(() =>
    getLocalTranslationHistory()
  );
  const [queue, setQueue] = useState<QueuedVoiceItem[]>([]);
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);

  // Smart 3-Question Preparer
  const [symptomInput, setSymptomInput] = useState('');
  const [smartQuestions, setSmartQuestions] = useState<SmartQuestionItem[]>([]);
  const [smartAudioUrl, setSmartAudioUrl] = useState<string | null>(null);
  const [isGeneratingQuestions, setIsGeneratingQuestions] = useState(false);

  const persistentAudioRef = useRef<HTMLAudioElement | null>(null);
  const resultAudioRef = useRef<HTMLAudioElement | null>(null);
  const smartAudioRef = useRef<HTMLAudioElement | null>(null);
  const smartBlobUrlRef = useRef<string | null>(null);
  const isSubmittingTextRef = useRef(false);
  const isGeneratingQuestionsRef = useRef(false);

  const isArabicUi =
    uiLanguageName.toLowerCase().includes('arabic') ||
    (typeof document !== 'undefined' && document.documentElement.dir === 'rtl');

  const activeAudioBlobUrl = useMemo(() => {
    if (!activeResult?.audioWavBase64) return null;
    return base64WavToBlobUrl(activeResult.audioWavBase64);
  }, [activeResult?.audioWavBase64]);

  useEffect(() => {
    const el = resultAudioRef.current;
    if (!el || !activeAudioBlobUrl || !activeResult?.id) return;
    if (el.dataset.audioId !== activeResult.id) {
      el.dataset.audioId = activeResult.id;
      el.src = activeAudioBlobUrl;
    }
  }, [activeAudioBlobUrl, activeResult?.id]);

  useEffect(() => {
    return () => {
      if (activeAudioBlobUrl) {
        URL.revokeObjectURL(activeAudioBlobUrl);
      }
    };
  }, [activeAudioBlobUrl]);

  useEffect(() => {
    return () => {
      if (smartBlobUrlRef.current) {
        URL.revokeObjectURL(smartBlobUrlRef.current);
        smartBlobUrlRef.current = null;
      }
    };
  }, []);

  const effectiveTargetLang = customTargetLang.trim() || targetLanguage;

  const QUICK_TARGET_LANGS = [
    { label: 'English', value: 'English' },
    { label: 'العربية', value: 'Arabic (All Dialects)' },
    { label: 'العراقية', value: 'Iraqi Arabic' },
    { label: 'Español', value: 'Spanish' },
    { label: 'Français', value: 'French' },
    { label: 'Deutsch', value: 'German' },
    { label: 'Türkçe', value: 'Turkish' },
    { label: 'فارسی', value: 'Persian (Farsi)' },
    { label: 'کوردی', value: 'Kurdish (Sorani / Kurmanji)' },
    { label: '中文', value: 'Chinese (Mandarin)' },
    { label: '日本語', value: 'Japanese' },
  ];

  // Auto-clear input & active transcription state on exit / refresh / unmount
  useEffect(() => {
    const resetActiveInputs = () => {
      setTextInput('');
      setSymptomInput('');
      setActiveResult(null);
      setSmartQuestions([]);
      setSmartAudioUrl(null);
      setTextError(null);
      stopActivePlayback();
    };

    window.addEventListener('beforeunload', resetActiveInputs);
    window.addEventListener('pagehide', resetActiveInputs);

    return () => {
      window.removeEventListener('beforeunload', resetActiveInputs);
      window.removeEventListener('pagehide', resetActiveInputs);
      resetActiveInputs();
    };
  }, []);

  const loadStoredData = useCallback(async () => {
    const [hist, q] = await Promise.all([getVoiceHistory(), getVoiceQueue()]);
    setHistory(hist);
    setQueue(q);
  }, []);

  useEffect(() => {
    loadStoredData();
  }, [loadStoredData]);

  const syncOfflineQueue = useCallback(async () => {
    if (!navigator.onLine || isSyncingQueue) return;
    const pendingItems = await getVoiceQueue();
    if (pendingItems.length === 0) return;

    setIsSyncingQueue(true);
    try {
      for (const item of pendingItems) {
        try {
          await updateVoiceQueueItem({ ...item, status: 'syncing' });
          const audioBase64 = await blobToBase64(item.audioBlob);
          const data = await postGeminiJson<{
            detectedLanguage?: string;
            detectedDialect?: string;
            originalTranscript?: string;
            translatedText?: string;
            clinicalNote?: string;
            suggestedQuestions?: string[];
            audioWavBase64?: string | null;
          }>(
            '/api/gemini/voice-translate',
            {
              audioBase64,
              mimeType: item.mimeType,
              targetLanguage: item.targetLanguage,
              sourceLanguageHint: item.sourceLanguageHint,
              uiLanguage: uiLanguageName,
            },
            t
          );

          const record: VoiceTranslationRecord = {
            id: `vh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            createdAt: Date.now(),
            speakerRole: item.speakerRole,
            detectedLanguage: data.detectedLanguage || 'Detected',
            detectedDialect: data.detectedDialect || '',
            originalTranscript: data.originalTranscript || '',
            translatedText: data.translatedText || '',
            clinicalNote: cleanClinicalNoteText(data.clinicalNote || ''),
            suggestedQuestions: Array.isArray(data.suggestedQuestions)
              ? data.suggestedQuestions
              : [],
            targetLanguage: item.targetLanguage,
            audioWavBase64: data.audioWavBase64 || null,
          };

          await saveVoiceHistory(record);
          await removeVoiceFromQueue(item.id);
          setActiveResult(record);
        } catch (err) {
          await updateVoiceQueueItem({
            ...item,
            status: 'failed',
            error: formatFriendlyApiError(err, t),
          });
        }
      }
      await loadStoredData();
    } finally {
      setIsSyncingQueue(false);
    }
  }, [isSyncingQueue, loadStoredData, uiLanguageName]);

  useEffect(() => {
    if (isOnline && queue.length > 0) {
      syncOfflineQueue();
    }
  }, [isOnline, queue.length, syncOfflineQueue]);

  const handleTextTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || isSubmittingTextRef.current || isTranslatingText) return;

    isSubmittingTextRef.current = true;
    unlockAudioPlayback(resultAudioRef.current || persistentAudioRef.current);
    setTextError(null);
    setIsRetryingText(false);
    setIsTranslatingText(true);

    try {
      const data = await postGeminiJson<{
        detectedLanguage?: string;
        detectedDialect?: string;
        translatedText?: string;
        clinicalNote?: string;
        suggestedQuestions?: string[];
        audioWavBase64?: string | null;
      }>(
        '/api/gemini/translate-text',
        {
          text: trimmed,
          targetLanguage: effectiveTargetLang.startsWith('Auto')
            ? 'English'
            : effectiveTargetLang,
          sourceLanguage: sourceHint,
          uiLanguage: uiLanguageName,
          generateAudio: true,
          voiceName,
        },
        t,
        {
          onRetry: () => setIsRetryingText(true),
        }
      );

      const record: VoiceTranslationRecord = {
        id: `vh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        speakerRole: 'translator',
        detectedLanguage: data.detectedLanguage || 'Text',
        detectedDialect: data.detectedDialect || '',
        originalTranscript: trimmed,
        translatedText: data.translatedText || '',
        clinicalNote: cleanClinicalNoteText(data.clinicalNote || ''),
        suggestedQuestions: Array.isArray(data.suggestedQuestions)
          ? data.suggestedQuestions
          : [],
        targetLanguage: effectiveTargetLang,
        audioWavBase64: data.audioWavBase64 || null,
      };
      await saveVoiceHistory(record);
      setActiveResult(record);
      setTextInput('');
      if (data.audioWavBase64) {
        if (resultAudioRef.current) {
          resultAudioRef.current.dataset.audioId = record.id;
        }
        await playWavBase64Immediately(
          data.audioWavBase64,
          resultAudioRef.current || persistentAudioRef.current
        );
      }
      await loadStoredData();
    } catch (err) {
      setTextError(formatFriendlyApiError(err, t));
    } finally {
      isSubmittingTextRef.current = false;
      setIsRetryingText(false);
      setIsTranslatingText(false);
    }
  };

  const handleGenerateSmartQuestions = async () => {
    const context = symptomInput.trim() || activeResult?.originalTranscript || '';
    if (!context || isGeneratingQuestionsRef.current || isGeneratingQuestions) return;

    isGeneratingQuestionsRef.current = true;
    unlockAudioPlayback(smartAudioRef.current || persistentAudioRef.current);
    setTextError(null);
    setIsGeneratingQuestions(true);
    if (smartBlobUrlRef.current) {
      URL.revokeObjectURL(smartBlobUrlRef.current);
      smartBlobUrlRef.current = null;
    }
    setSmartAudioUrl(null);
    try {
      const data = await postGeminiJson<{
        questions?: SmartQuestionItem[];
        audioWavBase64?: string | null;
      }>(
        '/api/gemini/smart-questions',
        {
          symptoms: context,
          uiLanguage: uiLanguageName,
          doctorLanguage: effectiveTargetLang,
          generateAudio: true,
        },
        t
      );
      setSmartQuestions(Array.isArray(data.questions) ? data.questions : []);
      setSymptomInput('');
      if (data.audioWavBase64) {
        const blobUrl = await playWavBase64Immediately(
          data.audioWavBase64,
          smartAudioRef.current || persistentAudioRef.current
        );
        smartBlobUrlRef.current = blobUrl;
        setSmartAudioUrl(blobUrl);
      }
    } catch (err) {
      setTextError(formatFriendlyApiError(err, t));
    } finally {
      isGeneratingQuestionsRef.current = false;
      setIsGeneratingQuestions(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <audio ref={persistentAudioRef} playsInline preload="auto" className="hidden" />
      {/* Primary Translator Column */}
      <div className="lg:col-span-7 space-y-6">
        <section className="rounded-3xl bg-white border border-violet-100 shadow-sm p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                <Languages className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">{t.navTranslator}</h2>
                <p className="text-xs text-slate-500">{t.autoDetectAll}</p>
              </div>
            </div>
          </div>

          {/* Language Selectors */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {t.sourceDialectHint}
              </label>
              <select
                value={sourceHint}
                onChange={(e) => setSourceHint(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
              >
                <option value="Auto-detect (All World Languages & Iraqi Arabic)">
                  {t.autoDetectAll}
                </option>
                <option value="Iraqi Arabic">
                  Iraqi Arabic (العراقية)
                </option>
                {WORLD_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.name}>
                    {lang.name} — {lang.nativeName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                {t.targetLanguageLabel}
              </label>
              <select
                value={targetLanguage}
                onChange={(e) => {
                  setTargetLanguage(e.target.value);
                  setCustomTargetLang('');
                }}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
              >
                <option value="Auto (Follow Voice Command)">
                  {t.autoFollowVoice}
                </option>
                <option value="Iraqi Arabic">
                  Iraqi Arabic — العربية العراقية
                </option>
                {WORLD_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.name}>
                    {lang.name} — {lang.nativeName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick World Language Switch Buttons */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-slate-600">{t.quickLanguagesLabel}</p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TARGET_LANGS.map((ql) => {
                const active = !customTargetLang && targetLanguage === ql.value;
                return (
                  <button
                    key={ql.value}
                    type="button"
                    onClick={() => {
                      setTargetLanguage(ql.value);
                      setCustomTargetLang('');
                    }}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-violet-700 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-violet-100 hover:text-violet-900'
                    }`}
                  >
                    {ql.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={customTargetLang}
              onChange={(e) => setCustomTargetLang(e.target.value)}
              placeholder="Or type ANY world language (e.g. Swahili, Italian, Bengali)..."
              className="sm:col-span-2 min-h-[42px] rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
            <select
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value)}
              aria-label={t.voiceToneLabel}
              className="min-h-[42px] rounded-xl border border-slate-200 bg-slate-50/70 px-3 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
            >
              <option value="Kore">{t.voiceToneLabel}: Kore</option>
              <option value="Puck">{t.voiceToneLabel}: Puck</option>
              <option value="Zephyr">{t.voiceToneLabel}: Zephyr</option>
              <option value="Charon">{t.voiceToneLabel}: Charon</option>
              <option value="Fenrir">{t.voiceToneLabel}: Fenrir</option>
            </select>
          </div>

          {/* Real Voice Recorder */}
          <VoiceRecorderCard
            speakerRole="translator"
            targetLanguage={effectiveTargetLang}
            sourceLanguageHint={sourceHint}
            uiLanguage={uiLanguageName}
            voiceName={voiceName}
            isOnline={isOnline}
            t={t}
            onStartRecording={() => {
              setTextError(null);
            }}
            onResult={(record) => {
              setActiveResult(record);
              loadStoredData();
            }}
            onQueuedOffline={loadStoredData}
          />

          {/* Text Translation Fallback / Quick Input */}
          <form
            onSubmit={handleTextTranslate}
            autoComplete="off"
            className="pt-2 border-t border-slate-100 space-y-2.5"
          >
            <label className="block text-xs font-semibold text-slate-600">
              {t.orTypeSymptoms}
            </label>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                autoComplete="off"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="e.g. بطني توجعني كلش وعندي دوخة..."
                className="flex-1 min-h-[46px] rounded-xl border border-slate-200 px-3.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
              <button
                type="submit"
                disabled={isTranslatingText || !isOnline || !textInput.trim()}
                className="min-h-[46px] px-5 rounded-xl bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isTranslatingText ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>{t.translateTextBtn}</span>
              </button>
            </div>
            {isTranslatingText && (
              <div className="flex items-center gap-2 rounded-xl bg-violet-50 border border-violet-200 px-3.5 py-2.5 text-xs font-medium text-violet-900">
                <Loader2 className="w-4 h-4 text-violet-700 animate-spin shrink-0" />
                <span>{isRetryingText ? t.retryingRateLimit : t.retryingStatus}</span>
              </div>
            )}
            {textError && <p className="text-xs text-rose-600 font-medium">{textError}</p>}
          </form>
        </section>

        {/* Active Translation Result */}
        {activeResult && (() => {
          const { sourceLabel, targetLabel } = formatLanguagePairDisplay(
            activeResult.detectedLanguage,
            activeResult.detectedDialect,
            activeResult.targetLanguage,
            isArabicUi
          );
          const cleanNote = cleanClinicalNoteText(activeResult.clinicalNote);

          return (
          <section className="rounded-3xl bg-white border border-violet-200 shadow-sm p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-slate-700" dir="auto">
                  {sourceLabel}
                </span>
                <ArrowRight className="w-3.5 h-3.5 text-violet-500 rtl:rotate-180 shrink-0" />
                <span className="font-semibold text-violet-700" dir="auto">
                  {targetLabel}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono tabular-nums">
                  {new Date(activeResult.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveResult(null);
                    setTextInput('');
                    setTextError(null);
                    stopActivePlayback();
                  }}
                  className="min-h-[30px] px-2.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-violet-100 hover:text-violet-900 font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <X className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.newQuestionBtn}</span>
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <p className="text-xs font-semibold text-slate-500 mb-1">{t.detectedSpeech}</p>
                <p className="text-base text-slate-800 bg-slate-50 rounded-2xl p-3.5 border border-slate-100">
                  {activeResult.originalTranscript || '—'}
                </p>
              </div>

              <div>
                <p className="text-xs font-semibold text-violet-700 mb-1">{t.translatedOutput}</p>
                <p className="text-lg font-semibold text-slate-950 bg-violet-50/70 rounded-2xl p-4 border border-violet-100">
                  {activeResult.translatedText}
                </p>
              </div>

              {activeResult.audioWavBase64 && activeAudioBlobUrl ? (
                <div className="rounded-2xl bg-sky-50/70 border border-sky-200 p-3 flex flex-wrap sm:flex-nowrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudioPlayback(resultAudioRef.current || persistentAudioRef.current);
                      if (activeResult.audioWavBase64) {
                        playWavBase64Immediately(
                          activeResult.audioWavBase64,
                          resultAudioRef.current
                        );
                      }
                    }}
                    className="min-h-[38px] px-3 rounded-xl bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4 shrink-0" />
                    <span>{t.speakVoiceBtn}</span>
                  </button>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-sky-900 mb-1">{t.listenGeminiAudio}</p>
                    <audio
                      ref={resultAudioRef}
                      controls
                      playsInline
                      preload="auto"
                      onPlay={() => {
                        if (persistentAudioRef.current && !persistentAudioRef.current.paused) {
                          stopActivePlayback();
                        }
                      }}
                      className="w-full h-9"
                    />
                  </div>
                </div>
              ) : (
                isOnline &&
                activeResult.translatedText && (
                  <button
                    type="button"
                    disabled={isGeneratingAudio}
                    onClick={async () => {
                      unlockAudioPlayback(resultAudioRef.current || persistentAudioRef.current);
                      setIsGeneratingAudio(true);
                      setTextError(null);
                      try {
                        const ttsData = await postGeminiJson<{ audioWavBase64?: string }>(
                          '/api/gemini/tts',
                          {
                            text: activeResult.translatedText,
                            languageName: activeResult.targetLanguage,
                            voiceName,
                          },
                          t
                        );
                        if (ttsData.audioWavBase64) {
                          const updated = {
                            ...activeResult,
                            audioWavBase64: ttsData.audioWavBase64,
                          };
                          if (resultAudioRef.current) {
                            resultAudioRef.current.dataset.audioId = updated.id;
                          }
                          setActiveResult(updated);
                          await playWavBase64Immediately(
                            ttsData.audioWavBase64,
                            resultAudioRef.current || persistentAudioRef.current
                          );
                          await saveVoiceHistory(updated);
                          loadStoredData();
                        }
                      } catch (err) {
                        setTextError(formatFriendlyApiError(err, t));
                      } finally {
                        setIsGeneratingAudio(false);
                      }
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 disabled:opacity-50 inline-flex items-center gap-2 cursor-pointer"
                  >
                    {isGeneratingAudio ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                    <span>{t.speakVoiceBtn}</span>
                  </button>
                )
              )}

              {cleanNote && (
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-1.5">
                  <h4 className="text-xs font-bold text-violet-900 border-b border-slate-200/80 pb-1.5">
                    {t.clinicalContext}
                  </h4>
                  <p className="text-sm text-slate-700 leading-relaxed" dir="auto">
                    {cleanNote}
                  </p>
                </div>
              )}
            </div>

            <p className="text-xs text-slate-500 flex items-start gap-2 pt-2 border-t border-slate-100">
              <Info className="w-4 h-4 text-violet-600 shrink-0 mt-0.5" />
              <span>{t.medicalDisclaimer}</span>
            </p>
          </section>
          );
        })()}
      </div>

      {/* Right Column: Smart 3 Questions, Offline Queue, History */}
      <div className="lg:col-span-5 space-y-6">
        {/* Smart 3-Question Doctor Preparer */}
        <section className="rounded-3xl bg-white border border-violet-100 shadow-sm p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                <MessageSquarePlus className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">{t.smartQuestionsTitle}</h3>
                <p className="text-xs text-slate-500">{t.smartQuestionsHint}</p>
              </div>
            </div>
            {(smartQuestions.length > 0 || symptomInput.trim()) && (
              <button
                type="button"
                onClick={() => {
                  setSymptomInput('');
                  setSmartQuestions([]);
                  setSmartAudioUrl(null);
                  stopActivePlayback();
                }}
                className="min-h-[30px] px-2.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-violet-100 hover:text-violet-900 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span>{t.clearResultBtn}</span>
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            <textarea
              rows={2}
              autoComplete="off"
              value={symptomInput}
              onChange={(e) => setSymptomInput(e.target.value)}
              placeholder={
                activeResult?.originalTranscript ||
                'Describe symptoms, medication concerns, or diagnosis...'
              }
              className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
            <button
              type="button"
              onClick={handleGenerateSmartQuestions}
              disabled={
                isGeneratingQuestions ||
                !isOnline ||
                (!symptomInput.trim() && !activeResult?.originalTranscript)
              }
              className="w-full min-h-[44px] rounded-xl bg-violet-700 text-white text-sm font-semibold hover:bg-violet-800 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 cursor-pointer"
            >
              {isGeneratingQuestions && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t.smartQuestionsBtn}</span>
            </button>
            {isGeneratingQuestions && (
              <div className="flex items-center gap-2 rounded-xl bg-violet-50 border border-violet-200 px-3.5 py-2.5 text-xs font-medium text-violet-900">
                <Loader2 className="w-4 h-4 text-violet-700 animate-spin shrink-0" />
                <span>{t.retryingStatus}</span>
              </div>
            )}
          </div>

          <div className={smartAudioUrl ? 'pt-1' : 'hidden'}>
            <audio
              ref={smartAudioRef}
              controls
              playsInline
              preload="auto"
              className="w-full h-9"
            />
          </div>

          {smartQuestions.length > 0 && (
            <div className="space-y-3 pt-2">
              {smartQuestions.map((q, idx) => (
                <div
                  key={idx}
                  className="rounded-2xl bg-violet-50/60 border border-violet-100 p-3.5 space-y-1"
                >
                  <p className="text-sm font-semibold text-slate-900">
                    {idx + 1}. {q.patientQuestion}
                  </p>
                  {q.doctorQuestion !== q.patientQuestion && (
                    <p className="text-sm font-medium text-violet-800">{q.doctorQuestion}</p>
                  )}
                  <p className="text-xs text-slate-500">{q.rationale}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Offline IndexedDB Voice Queue */}
        {queue.length > 0 && (
          <section className="rounded-3xl bg-amber-50/70 border border-amber-200 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-amber-950">
                  {t.offlineQueueTitle} ({queue.length})
                </h3>
                <p className="text-xs text-amber-800">{t.offlineQueueHint}</p>
              </div>
              <button
                type="button"
                disabled={!isOnline || isSyncingQueue}
                onClick={syncOfflineQueue}
                className="min-h-[40px] px-3.5 rounded-xl bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingQueue ? 'animate-spin' : ''}`} />
                <span>{t.syncQueueNow}</span>
              </button>
            </div>

            <div className="space-y-2">
              {queue.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-white border border-amber-200 px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">
                      → {item.targetLanguage}
                    </p>
                    <p className="text-slate-500 font-mono tabular-nums">
                      {item.durationSec}s · {item.status}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await removeVoiceFromQueue(item.id);
                      loadStoredData();
                    }}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    aria-label="Delete queued recording"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Recent Saved Voice History (localStorage + IndexedDB) */}
        <section className="rounded-3xl bg-white border border-violet-100 shadow-sm p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-violet-700 shrink-0" />
              <h3 className="text-sm font-bold text-slate-900">
                {t.voiceHistoryTitle}
                {history.length > 0 ? ` (${history.length})` : ''}
              </h3>
            </div>
            {history.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await clearAllTranslationHistory();
                  setHistory([]);
                  setActiveResult(null);
                  stopActivePlayback();
                }}
                className="min-h-[34px] px-2.5 rounded-lg text-xs font-semibold text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>{t.clearHistoryBtn}</span>
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="text-xs text-slate-500 py-3">{t.historyEmpty}</p>
          ) : (
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {history.slice(0, 20).map((item) => {
                const pair = formatLanguagePairDisplay(
                  item.detectedLanguage,
                  item.detectedDialect,
                  item.targetLanguage,
                  isArabicUi
                );
                const noteSnippet = cleanClinicalNoteText(item.clinicalNote);
                return (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 hover:border-violet-200 transition"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        unlockAudioPlayback(resultAudioRef.current || persistentAudioRef.current);
                        if (resultAudioRef.current) {
                          resultAudioRef.current.dataset.audioId = item.id;
                        }
                        setActiveResult(item);
                        if (item.audioWavBase64) {
                          playWavBase64Immediately(
                            item.audioWavBase64,
                            resultAudioRef.current || persistentAudioRef.current
                          );
                        }
                      }}
                      className="flex-1 text-start min-w-0 cursor-pointer space-y-0.5"
                    >
                      <div className="flex items-center gap-1 text-xs font-medium text-violet-700 flex-wrap">
                        <span dir="auto">{pair.sourceLabel}</span>
                        <ArrowRight className="w-3 h-3 text-violet-500 rtl:rotate-180 shrink-0" />
                        <span dir="auto">{pair.targetLabel}</span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 truncate" dir="auto">
                        {item.translatedText}
                      </p>
                      <p className="text-xs text-slate-500 truncate" dir="auto">
                        {item.originalTranscript}
                      </p>
                      {noteSnippet && (
                        <p className="text-[11px] text-slate-600 line-clamp-1 pt-0.5" dir="auto">
                          {noteSnippet}
                        </p>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteVoiceHistoryItem(item.id);
                        if (activeResult?.id === item.id) {
                          setActiveResult(null);
                        }
                        loadStoredData();
                      }}
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 cursor-pointer"
                      aria-label="Delete item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
