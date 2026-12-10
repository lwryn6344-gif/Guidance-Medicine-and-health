import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  HeartPulse,
  BookOpen,
  Accessibility,
  Bell,
  Search,
  Volume2,
  CheckCircle2,
  Plus,
  Trash2,
  AlertOctagon,
  Loader2,
} from 'lucide-react';
import type { UIStrings } from '../data/languages';
import { FIRST_AID_PROTOCOLS } from '../data/firstAidData';
import {
  MEDICAL_PHRASES_100,
  getOfflinePhraseText,
  type PhraseCategory,
} from '../data/medicalPhrases100';
import { BODY_REGIONS, type BodyRegion } from '../data/bodyMapData';
import {
  deleteReminder,
  getReminders,
  saveReminder,
  type MedicationReminder,
} from '../lib/db';
import { formatFriendlyApiError, postGeminiJson } from '../lib/apiClient';
import { playWavBase64Immediately, unlockAudioPlayback } from '../lib/audioPlayer';

interface OfflineCareViewProps {
  t: UIStrings;
  uiLangCode: string;
  isRtl: boolean;
  isOnline: boolean;
}

type OfflineSubTab = 'first-aid' | 'phrases' | 'body-map' | 'reminders';

const OFFLINE_LANG_OPTIONS = [
  { code: 'en', label: 'English' },
  { code: 'ar', label: 'العربية (Arabic)' },
  { code: 'es', label: 'Español (Spanish)' },
  { code: 'fr', label: 'Français (French)' },
  { code: 'de', label: 'Deutsch (German)' },
  { code: 'tr', label: 'Türkçe (Turkish)' },
  { code: 'fa', label: 'فارسی (Persian)' },
  { code: 'ur', label: 'اردو (Urdu)' },
  { code: 'zh', label: '中文 (Chinese)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'ru', label: 'Русский (Russian)' },
  { code: 'pt', label: 'Português (Portuguese)' },
];

export const OfflineCareView: React.FC<OfflineCareViewProps> = ({
  t,
  uiLangCode,
  isRtl,
  isOnline,
}) => {
  const [subTab, setSubTab] = useState<OfflineSubTab>('first-aid');

  // 1. First Aid state
  const [selectedAidId, setSelectedAidId] = useState(FIRST_AID_PROTOCOLS[0].id);

  // 2. 100 Phrases state
  const [phraseSearch, setPhraseSearch] = useState('');
  const [phraseCategory, setPhraseCategory] = useState<PhraseCategory | 'all'>('all');
  const [phraseTargetLang, setPhraseTargetLang] = useState(
    uiLangCode === 'ar' ? 'en' : 'ar'
  );
  const [ttsAudioUrl, setTtsAudioUrl] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const ttsBlobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (ttsBlobUrlRef.current) {
        URL.revokeObjectURL(ttsBlobUrlRef.current);
        ttsBlobUrlRef.current = null;
      }
    };
  }, []);

  // 3. Body Map state
  const [bodyView, setBodyView] = useState<'front' | 'back'>('front');
  const [selectedRegion, setSelectedRegion] = useState<BodyRegion>(BODY_REGIONS[2]);
  const [painLevel, setPainLevel] = useState(5);
  const [bodyTargetLang, setBodyTargetLang] = useState(
    uiLangCode === 'ar' ? 'en' : 'ar'
  );

  // 4. Medication Reminders state
  const [reminders, setReminders] = useState<MedicationReminder[]>([]);
  const [newDrug, setNewDrug] = useState('');
  const [newDosage, setNewDosage] = useState('');
  const [newTime, setNewTime] = useState('08:00');
  const [newFreq, setNewFreq] = useState('Daily');
  const [newNotes, setNewNotes] = useState('');
  const [activeAlertDrug, setActiveAlertDrug] = useState<string | null>(null);

  const isArabic = uiLangCode === 'ar' || isRtl;
  const todayStr = new Date().toISOString().slice(0, 10);

  const loadReminders = useCallback(async () => {
    const list = await getReminders();
    setReminders(list);
  }, []);

  useEffect(() => {
    loadReminders();
  }, [loadReminders]);

  // Check reminders every 30s and chime via Web Audio API when due
  useEffect(() => {
    const playChime = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(660, ctx.currentTime);
        osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15);
        gain.gain.setValueAtTime(0.08, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.5);
      } catch {
        // Ignore audio block
      }
    };

    const interval = window.setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;
      const due = reminders.find(
        (r) => r.enabled && r.time === hhmm && !r.takenDates.includes(todayStr)
      );
      if (due) {
        setActiveAlertDrug(`${due.drugName} (${due.dosage})`);
        playChime();
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification(`Medication Reminder: ${due.drugName}`, {
            body: `${due.dosage} · ${due.notes || due.frequency}`,
            icon: '/pwa-192x192.png',
          });
        }
      }
    }, 30000);

    return () => window.clearInterval(interval);
  }, [reminders, todayStr]);

  const filteredPhrases = useMemo(() => {
    const q = phraseSearch.trim().toLowerCase();
    return MEDICAL_PHRASES_100.filter((p) => {
      if (phraseCategory !== 'all' && p.category !== phraseCategory) return false;
      if (!q) return true;
      return (
        p.en.toLowerCase().includes(q) ||
        p.ar.toLowerCase().includes(q) ||
        getOfflinePhraseText(p, phraseTargetLang).toLowerCase().includes(q)
      );
    });
  }, [phraseCategory, phraseSearch, phraseTargetLang]);

  const speakWithGemini = async (text: string, langCode: string, id: number) => {
    if (!isOnline) return;
    unlockAudioPlayback(ttsAudioRef.current);
    setSpeakingId(id);
    setTtsError(null);
    try {
      const langObj = OFFLINE_LANG_OPTIONS.find((l) => l.code === langCode);
      const data = await postGeminiJson<{ audioWavBase64?: string | null }>(
        '/api/gemini/tts',
        {
          text,
          languageName: langObj?.label || 'English',
        },
        t
      );
      if (data.audioWavBase64) {
        const previousUrl = ttsBlobUrlRef.current;
        const nextUrl = await playWavBase64Immediately(
          data.audioWavBase64,
          ttsAudioRef.current
        );
        ttsBlobUrlRef.current = nextUrl;
        setTtsAudioUrl(nextUrl);
        if (previousUrl && previousUrl !== nextUrl) {
          URL.revokeObjectURL(previousUrl);
        }
      }
    } catch (err) {
      setTtsError(formatFriendlyApiError(err, t));
    } finally {
      setSpeakingId(null);
    }
  };

  const handleAddReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDrug.trim()) return;
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => undefined);
    }
    const item: MedicationReminder = {
      id: `rem-${Date.now()}`,
      drugName: newDrug.trim(),
      dosage: newDosage.trim() || '1 dose',
      time: newTime,
      frequency: newFreq,
      notes: newNotes.trim(),
      enabled: true,
      takenDates: [],
    };
    await saveReminder(item);
    setNewDrug('');
    setNewDosage('');
    setNewNotes('');
    await loadReminders();
  };

  const activeAid =
    FIRST_AID_PROTOCOLS.find((p) => p.id === selectedAidId) || FIRST_AID_PROTOCOLS[0];

  const visibleBodyRegions = BODY_REGIONS.filter((r) => r.view === bodyView);

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1.5 rounded-2xl bg-violet-50 border border-violet-100">
        <button
          type="button"
          onClick={() => setSubTab('first-aid')}
          className={`min-h-[46px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
            subTab === 'first-aid'
              ? 'bg-violet-700 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <HeartPulse className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.offlineFirstAid}</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('phrases')}
          className={`min-h-[46px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
            subTab === 'phrases'
              ? 'bg-violet-700 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <BookOpen className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.offlinePhrases}</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('body-map')}
          className={`min-h-[46px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
            subTab === 'body-map'
              ? 'bg-violet-700 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <Accessibility className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.offlineBodyMap}</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('reminders')}
          className={`min-h-[46px] px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer ${
            subTab === 'reminders'
              ? 'bg-violet-700 text-white shadow-sm'
              : 'text-slate-700 hover:bg-white'
          }`}
        >
          <Bell className="w-4 h-4 shrink-0" />
          <span className="truncate">{t.offlineReminders}</span>
        </button>
      </div>

      {/* 1. RAPID FIRST AID GUIDE (100% OFFLINE) */}
      {subTab === 'first-aid' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 space-y-2">
            {FIRST_AID_PROTOCOLS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedAidId(item.id)}
                className={`w-full text-start p-4 rounded-2xl border transition cursor-pointer ${
                  selectedAidId === item.id
                    ? 'bg-violet-700 text-white border-violet-700 shadow-sm'
                    : 'bg-white text-slate-900 border-violet-100 hover:border-violet-300'
                }`}
              >
                <p className="text-sm font-bold">
                  {isArabic ? item.titleAr : item.titleEn}
                </p>
                <p
                  className={`text-xs mt-1 ${
                    selectedAidId === item.id ? 'text-violet-100' : 'text-slate-500'
                  }`}
                >
                  {isArabic ? item.summaryAr : item.summaryEn}
                </p>
              </button>
            ))}
          </div>

          <div className="lg:col-span-8 rounded-3xl bg-white border border-violet-100 shadow-sm p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="text-xl font-bold text-slate-950">
                {isArabic ? activeAid.titleAr : activeAid.titleEn}
              </h3>
              <span className="text-xs font-bold text-rose-700">
                100% Offline Ready
              </span>
            </div>

            <div className="space-y-3">
              {(isArabic ? activeAid.stepsAr : activeAid.stepsEn).map((step, i) => (
                <div
                  key={i}
                  className="flex items-start gap-3 rounded-2xl bg-violet-50/50 border border-violet-100 p-3.5"
                >
                  <span className="w-7 h-7 rounded-full bg-violet-700 text-white text-xs font-bold font-mono tabular-nums flex items-center justify-center shrink-0">
                    {i + 1}
                  </span>
                  <p className="text-sm text-slate-800 leading-relaxed">{step}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-2">
                <p className="text-xs font-bold text-amber-900">Do NOT Do</p>
                {(isArabic ? activeAid.doNotAr : activeAid.doNotEn).map((d, i) => (
                  <p key={i} className="text-xs text-amber-950">
                    • {d}
                  </p>
                ))}
              </div>
              <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-rose-800">
                  <AlertOctagon className="w-4 h-4 shrink-0" />
                  <p className="text-xs font-bold">Call Emergency Services</p>
                </div>
                <p className="text-xs text-rose-950 leading-relaxed">
                  {isArabic
                    ? activeAid.callEmergencyWhenAr
                    : activeAid.callEmergencyWhenEn}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. 100 MEDICAL PHRASES DICTIONARY (100% OFFLINE) */}
      {subTab === 'phrases' && (
        <section className="rounded-3xl bg-white border border-violet-100 shadow-sm p-5 sm:p-6 space-y-5">
          <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5" />
              <input
                type="text"
                value={phraseSearch}
                onChange={(e) => setPhraseSearch(e.target.value)}
                placeholder={t.searchPhrasesPlaceholder}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 ps-10 pe-3.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
            </div>

            <select
              value={phraseTargetLang}
              onChange={(e) => setPhraseTargetLang(e.target.value)}
              aria-label="Dictionary target language"
              className="min-h-[44px] rounded-xl border border-violet-200 bg-violet-50 px-3 text-sm font-medium text-violet-950 focus:outline-none focus:ring-2 focus:ring-violet-600"
            >
              {OFFLINE_LANG_OPTIONS.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', 'All (100)'],
                ['emergency', 'Emergency (20)'],
                ['symptoms', 'Symptoms (20)'],
                ['consultation', 'Doctor (20)'],
                ['pharmacy', 'Pharmacy (20)'],
                ['hospital', 'Hospital (20)'],
              ] as const
            ).map(([cat, label]) => (
              <button
                key={cat}
                type="button"
                onClick={() => setPhraseCategory(cat)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition cursor-pointer ${
                  phraseCategory === cat
                    ? 'bg-violet-700 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            className={
              ttsAudioUrl
                ? 'rounded-2xl bg-sky-50 border border-sky-200 p-3 flex items-center gap-3'
                : 'hidden'
            }
          >
            <Volume2 className="w-4 h-4 text-sky-700 shrink-0" />
            <audio
              ref={ttsAudioRef}
              controls
              playsInline
              preload="auto"
              className="w-full h-9"
            />
          </div>
          {ttsError && (
            <p className="text-xs text-rose-600 font-medium">{ttsError}</p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[560px] overflow-y-auto pr-1">
            {filteredPhrases.map((phrase) => {
              const targetText = getOfflinePhraseText(phrase, phraseTargetLang);
              const primaryText = isArabic ? phrase.ar : phrase.en;
              return (
                <div
                  key={phrase.id}
                  className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 flex items-start justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <p className="text-[11px] font-mono tabular-nums text-slate-400">
                      #{phrase.id} · {phrase.category}
                    </p>
                    <p className="text-xs font-medium text-slate-600">{primaryText}</p>
                    <p className="text-base font-bold text-violet-950">{targetText}</p>
                  </div>
                  {isOnline && (
                    <button
                      type="button"
                      onClick={() =>
                        speakWithGemini(targetText, phraseTargetLang, phrase.id)
                      }
                      disabled={speakingId === phrase.id}
                      className="min-h-[40px] min-w-[40px] rounded-xl bg-sky-100 text-sky-700 hover:bg-sky-200 flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label="Speak phrase with Gemini"
                    >
                      {speakingId === phrase.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Volume2 className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. INTERACTIVE BODY PAIN MAP (100% OFFLINE) */}
      {subTab === 'body-map' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 rounded-3xl bg-white border border-violet-100 shadow-sm p-5 flex flex-col items-center space-y-4">
            <div className="flex items-center gap-1 p-1 rounded-xl bg-violet-50 border border-violet-100">
              <button
                type="button"
                onClick={() => {
                  setBodyView('front');
                  setSelectedRegion(BODY_REGIONS[2]);
                }}
                className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold cursor-pointer ${
                  bodyView === 'front'
                    ? 'bg-violet-700 text-white'
                    : 'text-slate-700'
                }`}
              >
                {t.bodyFront}
              </button>
              <button
                type="button"
                onClick={() => {
                  setBodyView('back');
                  setSelectedRegion(
                    BODY_REGIONS.find((r) => r.view === 'back') || BODY_REGIONS[0]
                  );
                }}
                className={`min-h-[38px] px-4 rounded-lg text-xs font-semibold cursor-pointer ${
                  bodyView === 'back'
                    ? 'bg-violet-700 text-white'
                    : 'text-slate-700'
                }`}
              >
                {t.bodyBack}
              </button>
            </div>

            <svg
              viewBox="0 0 240 460"
              className="w-60 h-auto select-none"
              role="img"
              aria-label="Interactive human body pain map"
            >
              {/* Clean anatomical silhouette */}
              <g fill="#F5F3FF" stroke="#7C3AED" strokeWidth="2">
                {/* Head */}
                <ellipse cx="120" cy="44" rx="24" ry="29" />
                {/* Neck */}
                <rect x="108" y="72" width="24" height="20" rx="6" />
                {/* Torso */}
                <path d="M78 96 Q120 88 162 96 L156 248 Q120 258 84 248 Z" />
                {/* Left Arm */}
                <path d="M76 98 L44 176 L34 244 Q42 252 52 246 L66 184 L82 126 Z" />
                {/* Right Arm */}
                <path d="M164 98 L196 176 L206 244 Q198 252 188 246 L174 184 L158 126 Z" />
                {/* Left Leg */}
                <path d="M84 248 L74 352 L72 436 Q86 444 98 436 L108 350 L114 252 Z" />
                {/* Right Leg */}
                <path d="M156 248 L166 352 L168 436 Q154 444 142 436 L132 350 L126 252 Z" />
              </g>

              {/* Interactive Region Hotspots */}
              {visibleBodyRegions.map((region) => {
                const active = selectedRegion.id === region.id;
                return (
                  <g
                    key={region.id}
                    onClick={() => setSelectedRegion(region)}
                    className="cursor-pointer"
                  >
                    <ellipse
                      cx={region.cx}
                      cy={region.cy}
                      rx={region.rx}
                      ry={region.ry}
                      fill={
                        active
                          ? 'rgba(109, 40, 217, 0.35)'
                          : 'rgba(14, 165, 233, 0.14)'
                      }
                      stroke={active ? '#5B21B6' : '#0284C7'}
                      strokeWidth={active ? 2.5 : 1.2}
                    />
                    <circle
                      cx={region.cx}
                      cy={region.cy}
                      r={active ? 6 : 4}
                      fill={active ? '#5B21B6' : '#0284C7'}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="lg:col-span-7 rounded-3xl bg-white border border-violet-100 shadow-sm p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-violet-700">
                  Selected Anatomical Area
                </p>
                <h3 className="text-xl font-bold text-slate-950">
                  {isArabic ? selectedRegion.labelAr : selectedRegion.labelEn}
                </h3>
              </div>

              <select
                value={bodyTargetLang}
                onChange={(e) => setBodyTargetLang(e.target.value)}
                aria-label="Pain translation target language"
                className="min-h-[42px] rounded-xl border border-violet-200 bg-violet-50 px-3 text-sm font-medium text-violet-950"
              >
                {OFFLINE_LANG_OPTIONS.slice(0, 10).map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Pain Intensity 1-10 */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-700">{t.painLevelLabel}</span>
                <span className="font-mono tabular-nums text-violet-700 text-sm">
                  {painLevel} / 10
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={10}
                value={painLevel}
                onChange={(e) => setPainLevel(Number(e.target.value))}
                className="w-full accent-violet-700"
              />
            </div>

            {/* Instant Offline Medical Translation */}
            <div className="rounded-2xl bg-violet-50 border border-violet-200 p-4 space-y-2">
              <p className="text-xs font-semibold text-violet-700">
                Offline Medical Phrase ({bodyTargetLang.toUpperCase()})
              </p>
              <p className="text-lg font-bold text-slate-950">
                {selectedRegion.medicalTranslations[bodyTargetLang] ||
                  selectedRegion.medicalTranslations.en}
              </p>
              <p className="text-xs font-mono tabular-nums text-slate-600">
                {t.painLevelLabel}: {painLevel}/10
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600">Common Symptoms</p>
              <div className="flex flex-wrap gap-2">
                {(isArabic
                  ? selectedRegion.symptomsAr
                  : selectedRegion.symptomsEn
                ).map((s, idx) => (
                  <span
                    key={idx}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
                  >
                    {s}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. MEDICATION REMINDERS (100% OFFLINE) */}
      {subTab === 'reminders' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAddReminder}
            className="lg:col-span-5 rounded-3xl bg-white border border-violet-100 shadow-sm p-5 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">{t.addReminderBtn}</h3>
            <div className="space-y-3">
              <input
                type="text"
                required
                value={newDrug}
                onChange={(e) => setNewDrug(e.target.value)}
                placeholder="Medication name (e.g. Metformin)"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  value={newDosage}
                  onChange={(e) => setNewDosage(e.target.value)}
                  placeholder="Dosage (e.g. 500mg)"
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 text-sm"
                />
                <input
                  type="time"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 text-sm font-mono tabular-nums"
                />
              </div>
              <select
                value={newFreq}
                onChange={(e) => setNewFreq(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
              >
                <option value="Daily">Daily</option>
                <option value="Twice Daily">Twice Daily</option>
                <option value="Every 8 Hours">Every 8 Hours</option>
                <option value="Before Bed">Before Bed</option>
              </select>
              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Notes (e.g. After breakfast)"
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 text-sm"
              />
              <button
                type="submit"
                className="w-full min-h-[46px] rounded-xl bg-violet-700 text-white text-sm font-semibold hover:bg-violet-800 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t.addReminderBtn}</span>
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {activeAlertDrug && (
              <div className="rounded-2xl bg-violet-700 text-white p-4 flex items-center justify-between gap-3 shadow-md">
                <div className="flex items-center gap-2.5">
                  <Bell className="w-5 h-5 shrink-0" />
                  <p className="text-sm font-bold">Time to take: {activeAlertDrug}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveAlertDrug(null)}
                  className="px-3 py-1.5 rounded-lg bg-white/20 text-xs font-semibold hover:bg-white/30"
                >
                  Dismiss
                </button>
              </div>
            )}

            {reminders.length === 0 ? (
              <div className="rounded-3xl bg-white border border-violet-100 p-6 text-sm text-slate-500">
                No medication reminders added yet. Schedules are stored offline in IndexedDB.
              </div>
            ) : (
              reminders.map((rem) => {
                const takenToday = rem.takenDates.includes(todayStr);
                return (
                  <div
                    key={rem.id}
                    className="rounded-2xl bg-white border border-violet-100 p-4 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums text-base font-bold text-violet-700">
                          {rem.time}
                        </span>
                        <span className="text-base font-bold text-slate-900 truncate">
                          {rem.drugName}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {rem.dosage} · {rem.frequency}
                        {rem.notes ? ` · ${rem.notes}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const updatedDates = takenToday
                            ? rem.takenDates.filter((d) => d !== todayStr)
                            : [...rem.takenDates, todayStr];
                          await saveReminder({ ...rem, takenDates: updatedDates });
                          loadReminders();
                        }}
                        className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          takenToday
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700 hover:bg-violet-100 hover:text-violet-900'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{takenToday ? 'Taken Today' : 'Mark Taken'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          await deleteReminder(rem.id);
                          loadReminders();
                        }}
                        className="min-h-[40px] min-w-[40px] rounded-xl text-slate-400 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center"
                        aria-label="Delete reminder"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
