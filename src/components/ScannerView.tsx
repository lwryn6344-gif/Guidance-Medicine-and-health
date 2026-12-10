import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Image as ImageIcon,
  FileText,
  ShieldCheck,
  AlertTriangle,
  ShieldAlert,
  FlaskConical,
  Loader2,
  Trash2,
  BookmarkCheck,
  Info,
  X,
} from 'lucide-react';
import type { UIStrings } from '../data/languages';
import { compressMedicalImage, type CompressedImage } from '../lib/imageCompression';
import { formatFriendlyApiError, postGeminiJson } from '../lib/apiClient';
import {
  deleteScanRecord,
  getScanHistory,
  saveScanRecord,
  type MedicalScanRecord,
} from '../lib/db';

interface ScannerViewProps {
  t: UIStrings;
  uiLanguageName: string;
  isOnline: boolean;
}

type ScanMode = 'prescription' | 'drug-interaction' | 'lab-tracker';

interface AnalysisResponse extends Partial<MedicalScanRecord> {
  isClearAndReadable?: boolean;
  clarityMessage?: string;
  error?: string;
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  t,
  uiLanguageName,
  isOnline,
}) => {
  const [mode, setMode] = useState<ScanMode>('prescription');
  const [selectedImages, setSelectedImages] = useState<CompressedImage[]>([]);
  const [isCompressing, setIsCompressing] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [blurryAlert, setBlurryAlert] = useState<string | null>(null);
  const [activeRecord, setActiveRecord] = useState<MedicalScanRecord | null>(null);
  const [history, setHistory] = useState<MedicalScanRecord[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  const loadHistory = useCallback(async () => {
    const items = await getScanHistory();
    setHistory(items);
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsCompressing(true);
    setErrorMsg(null);
    setBlurryAlert(null);
    setSavedNotice(false);

    try {
      const compressed: CompressedImage[] = [];
      for (const file of Array.from(files).slice(0, 6)) {
        const result = await compressMedicalImage(file, 1400, 0.82);
        compressed.push(result);
      }
      setSelectedImages((prev) => [...prev, ...compressed].slice(0, 6));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not process selected photo.');
    } finally {
      setIsCompressing(false);
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (galleryInputRef.current) galleryInputRef.current.value = '';
    }
  };

  const handleSaveOfflinePhotosOnly = async () => {
    if (selectedImages.length === 0) return;
    const record: MedicalScanRecord = {
      id: `scan-${Date.now()}`,
      createdAt: Date.now(),
      mode,
      title: `Saved ${mode} photo (${new Date().toLocaleDateString()})`,
      summary: 'Saved locally on device for offline access or later AI analysis.',
      thumbnails: selectedImages.map((i) => i.dataUrl),
    };
    await saveScanRecord(record);
    setActiveRecord(record);
    setSavedNotice(true);
    await loadHistory();
  };

  const handleAnalyze = async () => {
    if (selectedImages.length === 0) return;
    setIsAnalyzing(true);
    setErrorMsg(null);
    setBlurryAlert(null);
    setSavedNotice(false);

    try {
      const previousLabs =
        mode === 'lab-tracker'
          ? history
              .filter((h) => h.mode === 'lab-tracker' && h.biomarkers && h.biomarkers.length > 0)
              .slice(0, 3)
              .map((h) => ({
                date: h.labDate || new Date(h.createdAt).toLocaleDateString(),
                biomarkers: h.biomarkers,
              }))
          : [];

      const data = await postGeminiJson<AnalysisResponse>(
        '/api/gemini/analyze-medical-image',
        {
          images: selectedImages.map((img) => ({
            base64: img.base64,
            mimeType: img.mimeType,
          })),
          mode,
          uiLanguage: uiLanguageName,
          previousLabs,
        },
        t
      );

      if (data.isClearAndReadable === false) {
        setBlurryAlert(
          data.clarityMessage ||
            'The image is too blurry, dark, or cropped to read safely. Please retake a clear photo.'
        );
        setActiveRecord(null);
        return;
      }

      const record: MedicalScanRecord = {
        id: `scan-${Date.now()}`,
        createdAt: Date.now(),
        mode,
        title: data.title || 'Medical Scan Analysis',
        summary: data.summary || '',
        thumbnails: selectedImages.map((i) => i.dataUrl),
        medications: data.medications,
        identifiedDrugs: data.identifiedDrugs,
        interactions: data.interactions,
        labDate: data.labDate,
        biomarkers: data.biomarkers,
        warnings: data.warnings,
        suggestedQuestions: data.suggestedQuestions,
      };

      await saveScanRecord(record);
      setActiveRecord(record);
      setSavedNotice(true);
      await loadHistory();
    } catch (err) {
      setErrorMsg(formatFriendlyApiError(err, t));
    } finally {
      setIsAnalyzing(false);
    }
  };

  const renderSeverityCard = (
    severity: 'safe' | 'caution' | 'danger',
    title: string,
    drugs: string[],
    explanation: string,
    recommendation: string,
    idx: number
  ) => {
    const styles =
      severity === 'danger'
        ? {
            box: 'bg-rose-50 border-rose-200',
            badge: 'text-rose-800',
            icon: <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0" />,
            label: t.dangerLabel,
          }
        : severity === 'caution'
          ? {
              box: 'bg-amber-50 border-amber-200',
              badge: 'text-amber-800',
              icon: <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />,
              label: t.cautionLabel,
            }
          : {
              box: 'bg-emerald-50 border-emerald-200',
              badge: 'text-emerald-800',
              icon: <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />,
              label: t.safeLabel,
            };

    return (
      <div key={idx} className={`rounded-2xl border p-4 space-y-2 ${styles.box}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {styles.icon}
            <h4 className="text-sm font-bold text-slate-900 truncate">{title}</h4>
          </div>
          <span className={`text-xs font-bold shrink-0 ${styles.badge}`}>
            {styles.label}
          </span>
        </div>
        {drugs.length > 0 && (
          <p className="text-xs font-medium text-slate-700">{drugs.join(' + ')}</p>
        )}
        <p className="text-sm text-slate-800">{explanation}</p>
        <p className="text-xs font-semibold text-slate-900">{recommendation}</p>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 space-y-6">
        <section className="rounded-3xl bg-white border border-violet-100 shadow-sm p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{t.scannerTitle}</h2>
              <p className="text-xs text-slate-500">
                {t.compressedLabel} · Offline Local Vault
              </p>
            </div>
          </div>

          {/* Mode Selector Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-violet-50 rounded-2xl border border-violet-100">
            <button
              type="button"
              onClick={() => setMode('prescription')}
              className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold transition truncate cursor-pointer ${
                mode === 'prescription'
                  ? 'bg-violet-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white/70'
              }`}
            >
              {t.modePrescription}
            </button>
            <button
              type="button"
              onClick={() => setMode('drug-interaction')}
              className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold transition truncate cursor-pointer ${
                mode === 'drug-interaction'
                  ? 'bg-violet-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white/70'
              }`}
            >
              {t.modeInteraction}
            </button>
            <button
              type="button"
              onClick={() => setMode('lab-tracker')}
              className={`min-h-[42px] px-2.5 py-2 rounded-xl text-xs font-semibold transition truncate cursor-pointer ${
                mode === 'lab-tracker'
                  ? 'bg-violet-700 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white/70'
              }`}
            >
              {t.modeLabs}
            </button>
          </div>

          {/* Hidden File Inputs */}
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => handleFilesSelected(e.target.files)}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => handleFilesSelected(e.target.files)}
          />

          {/* Explicit Camera & Gallery Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={isCompressing || isAnalyzing}
              className="min-h-[54px] px-4 py-3 rounded-2xl bg-violet-700 text-white text-sm font-semibold hover:bg-violet-800 active:scale-[0.98] flex items-center justify-center gap-2.5 shadow-sm cursor-pointer"
            >
              <Camera className="w-5 h-5 shrink-0" />
              <span className="truncate">{t.openCameraBtn}</span>
            </button>

            <button
              type="button"
              onClick={() => galleryInputRef.current?.click()}
              disabled={isCompressing || isAnalyzing}
              className="min-h-[54px] px-4 py-3 rounded-2xl border border-violet-200 bg-violet-50 text-violet-900 text-sm font-semibold hover:bg-violet-100 active:scale-[0.98] flex items-center justify-center gap-2.5 cursor-pointer"
            >
              <ImageIcon className="w-5 h-5 shrink-0" />
              <span className="truncate">{t.chooseGalleryBtn}</span>
            </button>
          </div>

          {isCompressing && (
            <div className="flex items-center gap-2 text-xs font-medium text-violet-700">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Compressing images for fast analysis...</span>
            </div>
          )}

          {/* Selected Thumbnails Preview */}
          {selectedImages.length > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {selectedImages.map((img, idx) => (
                  <div
                    key={idx}
                    className="relative rounded-2xl border border-slate-200 overflow-hidden bg-slate-50"
                  >
                    <img
                      src={img.dataUrl}
                      alt={`Medical upload ${idx + 1}`}
                      className="w-full h-28 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedImages((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-slate-900/70 text-white flex items-center justify-center hover:bg-slate-900"
                      aria-label="Remove image"
                    >
                      <X className="w-4 h-4" />
                    </button>
                    <div className="px-2 py-1 text-[11px] font-mono tabular-nums text-slate-600 bg-white border-t border-slate-100">
                      {img.originalKB}KB → {img.compressedKB}KB
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={!isOnline || isAnalyzing}
                  onClick={handleAnalyze}
                  className="flex-1 min-h-[48px] px-5 rounded-2xl bg-sky-600 text-white text-sm font-semibold hover:bg-sky-700 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isAnalyzing && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t.analyzeImagesBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveOfflinePhotosOnly}
                  className="min-h-[48px] px-4 rounded-2xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <BookmarkCheck className="w-4 h-4 text-violet-700" />
                  <span>{t.savedOfflineBtn}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedImages([])}
                  className="min-h-[48px] px-3.5 rounded-2xl text-xs font-semibold text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  {t.clearImagesBtn}
                </button>
              </div>
            </div>
          )}

          {isAnalyzing && (
            <div className="flex items-center gap-2 rounded-xl bg-violet-50 border border-violet-200 px-3.5 py-2.5 text-xs font-medium text-violet-900">
              <Loader2 className="w-4 h-4 text-violet-700 animate-spin shrink-0" />
              <span>{t.retryingStatus}</span>
            </div>
          )}

          {blurryAlert && (
            <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-rose-800 font-bold text-sm">
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <span>{t.blurryWarningTitle}</span>
              </div>
              <p className="text-sm text-rose-900">{blurryAlert}</p>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs font-medium text-rose-600">{errorMsg}</p>
          )}

          {savedNotice && (
            <p className="text-xs font-medium text-emerald-700">
              Saved to offline local history on this device.
            </p>
          )}
        </section>

        {/* Active Analysis Result */}
        {activeRecord && (
          <section className="rounded-3xl bg-white border border-violet-200 shadow-sm p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-slate-950">{activeRecord.title}</h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {new Date(activeRecord.createdAt).toLocaleString()}
              </span>
            </div>

            {activeRecord.summary && (
              <p className="text-sm text-slate-700 leading-relaxed">{activeRecord.summary}</p>
            )}

            {/* Prescription Medications */}
            {activeRecord.medications && activeRecord.medications.length > 0 && (
              <div className="space-y-3">
                {activeRecord.medications.map((med, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl border border-violet-100 bg-violet-50/50 p-4 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-base font-bold text-slate-900">{med.name}</h4>
                      <span className="text-xs font-mono tabular-nums font-semibold text-violet-800">
                        {med.dosage} · {med.frequency}
                      </span>
                    </div>
                    {med.purpose && (
                      <p className="text-xs font-medium text-slate-600">{med.purpose}</p>
                    )}
                    <p className="text-sm text-slate-800">{med.instructions}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Multi-Drug Interactions */}
            {activeRecord.interactions && activeRecord.interactions.length > 0 && (
              <div className="space-y-3">
                {activeRecord.interactions.map((item, idx) =>
                  renderSeverityCard(
                    item.severity,
                    item.title,
                    item.drugs || [],
                    item.explanation,
                    item.recommendation,
                    idx
                  )
                )}
              </div>
            )}

            {/* Lab Biomarkers Table */}
            {activeRecord.biomarkers && activeRecord.biomarkers.length > 0 && (
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-sm text-start">
                  <thead className="bg-slate-50 text-xs font-semibold text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-3.5 py-2.5 text-start">Marker</th>
                      <th className="px-3.5 py-2.5 text-start">Value</th>
                      <th className="px-3.5 py-2.5 text-start">Ref</th>
                      <th className="px-3.5 py-2.5 text-start">Status / Trend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {activeRecord.biomarkers.map((b, idx) => (
                      <tr key={idx} className="bg-white">
                        <td className="px-3.5 py-2.5 font-semibold text-slate-900">{b.name}</td>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-800">
                          {b.value} {b.unit || ''}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono tabular-nums text-xs text-slate-500">
                          {b.referenceRange || '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-xs">
                          <span
                            className={`font-bold ${
                              b.status === 'normal'
                                ? 'text-emerald-700'
                                : b.status === 'high'
                                  ? 'text-rose-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {b.status.toUpperCase()}
                          </span>
                          <span className="text-slate-400"> · </span>
                          <span className="text-slate-600">{b.trend}</span>
                          {b.comparisonNote && (
                            <p className="text-xs text-slate-500 mt-0.5">{b.comparisonNote}</p>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Warnings */}
            {activeRecord.warnings && activeRecord.warnings.length > 0 && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-1">
                {activeRecord.warnings.map((w, i) => (
                  <p key={i} className="text-xs text-amber-950 font-medium">
                    • {w}
                  </p>
                ))}
              </div>
            )}

            {/* Suggested Questions */}
            {activeRecord.suggestedQuestions && activeRecord.suggestedQuestions.length > 0 && (
              <div className="rounded-2xl bg-sky-50/70 border border-sky-200 p-4 space-y-1.5">
                <p className="text-xs font-bold text-sky-900">{t.smartQuestionsTitle}</p>
                {activeRecord.suggestedQuestions.map((q, i) => (
                  <p key={i} className="text-xs text-slate-800">
                    {i + 1}. {q}
                  </p>
                ))}
              </div>
            )}

            <p className="text-xs text-slate-500 flex items-start gap-2 pt-2 border-t border-slate-100">
              <Info className="w-4 h-4 text-violet-600 shrink-0 mt-0.5" />
              <span>{t.medicalDisclaimer}</span>
            </p>
          </section>
        )}
      </div>

      {/* Right Column: Offline Scan Vault */}
      <div className="lg:col-span-5">
        <section className="rounded-3xl bg-white border border-violet-100 shadow-sm p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <FlaskConical className="w-5 h-5 text-violet-700" />
            <h3 className="text-base font-bold text-slate-900">{t.scanHistoryTitle}</h3>
          </div>

          {history.length === 0 ? (
            <p className="text-xs text-slate-500 py-4">
              Saved prescriptions, drug checks, and lab comparisons appear here offline.
            </p>
          ) : (
            <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-3 hover:border-violet-200 transition"
                >
                  {item.thumbnails?.[0] && (
                    <img
                      src={item.thumbnails[0]}
                      alt={item.title}
                      className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveRecord(item)}
                    className="flex-1 text-start min-w-0 cursor-pointer"
                  >
                    <p className="text-[11px] font-semibold text-violet-700">
                      {item.mode} · {new Date(item.createdAt).toLocaleDateString()}
                    </p>
                    <p className="text-sm font-bold text-slate-900 truncate">{item.title}</p>
                    <p className="text-xs text-slate-500 truncate">{item.summary}</p>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await deleteScanRecord(item.id);
                      if (activeRecord?.id === item.id) setActiveRecord(null);
                      loadHistory();
                    }}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                    aria-label="Delete scan record"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
