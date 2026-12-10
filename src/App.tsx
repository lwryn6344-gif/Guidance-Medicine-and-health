import React, { useEffect, useState } from 'react';
import {
  Mic,
  Columns2,
  Camera,
  ShieldPlus,
  IdCard,
  Globe,
  Wifi,
  WifiOff,
  Eye,
  Loader2,
  Info,
} from 'lucide-react';
import {
  AR_STRINGS,
  EN_STRINGS,
  WORLD_LANGUAGES,
  isRtlLanguageCode,
  type UIStrings,
} from './data/languages';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { getKV, requestPersistentStorage, setKV } from './lib/db';
import { formatFriendlyApiError, postGeminiJson } from './lib/apiClient';
import { PWAInstallButton } from './components/PWAInstallButton';
import { TranslatorView } from './components/TranslatorView';
import { SplitScreenView } from './components/SplitScreenView';
import { ScannerView } from './components/ScannerView';
import { OfflineCareView } from './components/OfflineCareView';
import { HealthCardView } from './components/HealthCardView';

type ActiveTab = 'translator' | 'split' | 'scanner' | 'offline' | 'health';

interface CachedLanguageBundle {
  code: string;
  name: string;
  nativeName: string;
  isRtl: boolean;
  strings: UIStrings;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<ActiveTab>('translator');
  const [seniorMode, setSeniorMode] = useState(false);

  // Default UI language is English
  const [uiLangCode, setUiLangCode] = useState('en');
  const [uiLangName, setUiLangName] = useState('English');
  const [isRtl, setIsRtl] = useState(false);
  const [strings, setStrings] = useState<UIStrings>(EN_STRINGS);
  const [customLangInput, setCustomLangInput] = useState('');
  const [isTranslatingUi, setIsTranslatingUi] = useState(false);
  const [uiLangError, setUiLangError] = useState<string | null>(null);
  const [iconError, setIconError] = useState(false);

  // Sync HTML dir, lang, and Senior Mode class
  useEffect(() => {
    document.documentElement.lang = uiLangCode || 'en';
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
  }, [uiLangCode, isRtl]);

  useEffect(() => {
    if (seniorMode) {
      document.documentElement.classList.add('senior-mode');
    } else {
      document.documentElement.classList.remove('senior-mode');
    }
  }, [seniorMode]);

  // Restore saved UI language preference & request persistent local storage
  useEffect(() => {
    requestPersistentStorage();
    const savedCode = localStorage.getItem('medguide_ui_lang');
    if (savedCode && savedCode !== 'en') {
      switchInterfaceLanguage(savedCode);
    }
  }, []);

  const switchInterfaceLanguage = async (langCodeOrName: string) => {
    const trimmed = langCodeOrName.trim();
    if (!trimmed) return;
    setUiLangError(null);

    if (trimmed.toLowerCase() === 'en' || trimmed.toLowerCase() === 'english') {
      setUiLangCode('en');
      setUiLangName('English');
      setIsRtl(false);
      setStrings(EN_STRINGS);
      localStorage.setItem('medguide_ui_lang', 'en');
      return;
    }

    if (trimmed.toLowerCase() === 'ar' || trimmed.toLowerCase().includes('arabic')) {
      setUiLangCode('ar');
      setUiLangName('Arabic');
      setIsRtl(true);
      setStrings(AR_STRINGS);
      localStorage.setItem('medguide_ui_lang', 'ar');
      return;
    }

    const matched = WORLD_LANGUAGES.find(
      (l) =>
        l.code.toLowerCase() === trimmed.toLowerCase() ||
        l.name.toLowerCase() === trimmed.toLowerCase()
    );
    const cacheKey = `ui-lang-${(matched?.code || trimmed).toLowerCase()}`;
    const targetName = matched ? matched.name : trimmed;

    // Check IndexedDB cache first (works offline)
    const cached = await getKV<CachedLanguageBundle>(cacheKey);
    if (cached && cached.strings) {
      setUiLangCode(cached.code);
      setUiLangName(cached.name);
      setIsRtl(cached.isRtl);
      setStrings(cached.strings);
      localStorage.setItem('medguide_ui_lang', cached.code);
      return;
    }

    if (!navigator.onLine) {
      setUiLangError('Connect to the internet once to download this UI language for offline use.');
      return;
    }

    setIsTranslatingUi(true);
    try {
      const data = await postGeminiJson<{
        nativeName?: string;
        isRtl?: boolean;
        translatedStrings?: Partial<UIStrings>;
      }>(
        '/api/gemini/translate-ui',
        {
          targetLanguage: targetName,
          strings: EN_STRINGS,
        },
        strings
      );

      const rtlFlag =
        typeof data.isRtl === 'boolean'
          ? data.isRtl
          : matched?.rtl ?? isRtlLanguageCode(targetName);
      const code = matched?.code || trimmed.toLowerCase().slice(0, 8);
      const bundle: CachedLanguageBundle = {
        code,
        name: targetName,
        nativeName: data.nativeName || targetName,
        isRtl: rtlFlag,
        strings: { ...EN_STRINGS, ...(data.translatedStrings || {}) },
      };

      await setKV(cacheKey, bundle);
      setUiLangCode(bundle.code);
      setUiLangName(bundle.name);
      setIsRtl(bundle.isRtl);
      setStrings(bundle.strings);
      localStorage.setItem('medguide_ui_lang', bundle.code);
      setCustomLangInput('');
    } catch (err) {
      setUiLangError(formatFriendlyApiError(err, strings));
    } finally {
      setIsTranslatingUi(false);
    }
  };

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    { id: 'translator', label: strings.navTranslator, icon: <Mic className="w-4 h-4" /> },
    { id: 'split', label: strings.navSplit, icon: <Columns2 className="w-4 h-4" /> },
    { id: 'scanner', label: strings.navScanner, icon: <Camera className="w-4 h-4" /> },
    { id: 'offline', label: strings.navOffline, icon: <ShieldPlus className="w-4 h-4" /> },
    { id: 'health', label: strings.navHealth, icon: <IdCard className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col pb-20 md:pb-6">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-violet-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Title */}
          <button
            type="button"
            onClick={() => setActiveTab('translator')}
            className="flex items-center gap-2.5 text-start whitespace-nowrap shrink-0 cursor-pointer"
          >
            {!iconError ? (
              <img
                src="/src/assets/images/app_icon_1796923631223.jpg"
                alt={strings.appTitle}
                referrerPolicy="no-referrer"
                onError={() => setIconError(true)}
                className="w-9 h-9 rounded-xl object-cover shadow-sm border border-violet-200 shrink-0"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-700 to-purple-600 text-white flex items-center justify-center shrink-0">
                <ShieldPlus className="w-5 h-5" />
              </div>
            )}
            <span className="font-display text-base sm:text-lg font-extrabold tracking-tight text-slate-950 whitespace-nowrap shrink-0">
              {strings.appTitle}
            </span>
          </button>

          {/* Zone 2: 5 Concise Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === item.id
                    ? 'border-violet-700 text-violet-800'
                    : 'border-transparent hover:text-slate-950'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action (PWA Install or Emergency Card Quick Access) */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton label={strings.installApp} />
            <button
              type="button"
              onClick={() => setActiveTab('health')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3.5 py-2 text-xs font-semibold text-violet-800 hover:bg-violet-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <IdCard className="w-4 h-4 shrink-0" />
              <span>{strings.navHealth}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Workspace Utility Toolbar: Connectivity Status, World Language Switcher, Senior Mode */}
      <div className="border-b border-violet-100 bg-gradient-to-r from-violet-50/70 via-white to-sky-50/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          {/* Live Connectivity Status */}
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-bold border ${
                isOnline
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border-amber-200'
              }`}
            >
              {isOnline ? (
                <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              )}
              <span>{isOnline ? strings.onlineLabel : strings.offlineLabel}</span>
            </span>
          </div>

          {/* World Language Switcher + Senior Mode */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-violet-700 shrink-0" />
              <select
                value={
                  WORLD_LANGUAGES.some((l) => l.code === uiLangCode)
                    ? uiLangCode
                    : 'custom'
                }
                onChange={(e) => {
                  if (e.target.value !== 'custom') {
                    switchInterfaceLanguage(e.target.value);
                  }
                }}
                aria-label={strings.interfaceLanguage}
                className="min-h-[38px] rounded-xl border border-violet-200 bg-white px-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
              >
                {WORLD_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.nativeName} ({lang.name})
                  </option>
                ))}
                {!WORLD_LANGUAGES.some((l) => l.code === uiLangCode) && (
                  <option value="custom">{uiLangName}</option>
                )}
              </select>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (customLangInput.trim()) {
                  switchInterfaceLanguage(customLangInput);
                }
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="text"
                value={customLangInput}
                onChange={(e) => setCustomLangInput(e.target.value)}
                placeholder={strings.customLanguagePlaceholder}
                className="min-h-[38px] w-44 sm:w-52 rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
              <button
                type="submit"
                disabled={isTranslatingUi || !customLangInput.trim()}
                className="min-h-[38px] px-3 rounded-xl bg-violet-700 text-white text-xs font-semibold hover:bg-violet-800 disabled:opacity-50 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isTranslatingUi && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{strings.applyLanguage}</span>
              </button>
            </form>

            <button
              type="button"
              onClick={() => setSeniorMode((prev) => !prev)}
              aria-pressed={seniorMode}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0 cursor-pointer ${
                seniorMode
                  ? 'bg-violet-700 text-white border-violet-700'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-violet-300'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>{strings.seniorMode}</span>
            </button>
          </div>
        </div>

        {(isTranslatingUi || uiLangError) && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-2.5 text-xs">
            {isTranslatingUi && (
              <span className="text-violet-700 font-medium inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {strings.translatingUi}
              </span>
            )}
            {uiLangError && <span className="text-rose-600 font-medium">{uiLangError}</span>}
          </div>
        )}
      </div>

      {/* Main Content Canvas */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeTab === 'translator' && (
          <TranslatorView
            t={strings}
            uiLanguageName={uiLangName}
            isOnline={isOnline}
          />
        )}
        {activeTab === 'split' && (
          <SplitScreenView
            t={strings}
            uiLanguageName={uiLangName}
            isOnline={isOnline}
          />
        )}
        {activeTab === 'scanner' && (
          <ScannerView
            t={strings}
            uiLanguageName={uiLangName}
            isOnline={isOnline}
          />
        )}
        {activeTab === 'offline' && (
          <OfflineCareView
            t={strings}
            uiLangCode={uiLangCode}
            isRtl={isRtl}
            isOnline={isOnline}
          />
        )}
        {activeTab === 'health' && <HealthCardView t={strings} />}
      </main>

      {/* Quiet Clinical Disclaimer Footer */}
      <footer className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-4 border-t border-slate-100 text-xs text-slate-500 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <Info className="w-4 h-4 text-violet-600 shrink-0" />
          <span>{strings.medicalDisclaimer}</span>
        </span>
        <span className="text-slate-400 shrink-0">
          {strings.appTitle}
        </span>
      </footer>

      {/* Mobile Fixed Bottom Thumb Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-violet-100 grid grid-cols-5 items-center h-16 pb-safe"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`h-full flex flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer ${
                active ? 'text-violet-700' : 'text-slate-500'
              }`}
            >
              {item.icon}
              <span className="text-[10px] font-semibold tracking-tight truncate max-w-full">
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
