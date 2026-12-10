import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw, Stethoscope, User, Volume2 } from 'lucide-react';
import { WORLD_LANGUAGES, type UIStrings } from '../data/languages';
import type { VoiceTranslationRecord } from '../lib/db';
import {
  base64WavToBlobUrl,
  playWavBase64Immediately,
  unlockAudioPlayback,
} from '../lib/audioPlayer';
import { VoiceRecorderCard } from './VoiceRecorderCard';

interface SplitScreenViewProps {
  t: UIStrings;
  uiLanguageName: string;
  isOnline: boolean;
}

export const SplitScreenView: React.FC<SplitScreenViewProps> = ({
  t,
  uiLanguageName,
  isOnline,
}) => {
  const [doctorLanguage, setDoctorLanguage] = useState('English');
  const [patientLanguage, setPatientLanguage] = useState('Arabic (All Dialects)');
  const [rotateDoctorPanel, setRotateDoctorPanel] = useState(true);

  const [doctorHeardTranslation, setDoctorHeardTranslation] =
    useState<VoiceTranslationRecord | null>(null);
  const [patientHeardTranslation, setPatientHeardTranslation] =
    useState<VoiceTranslationRecord | null>(null);

  const doctorOutputAudioRef = useRef<HTMLAudioElement | null>(null);
  const patientOutputAudioRef = useRef<HTMLAudioElement | null>(null);

  const doctorAudioBlobUrl = useMemo(() => {
    if (!doctorHeardTranslation?.audioWavBase64) return null;
    return base64WavToBlobUrl(doctorHeardTranslation.audioWavBase64);
  }, [doctorHeardTranslation?.audioWavBase64]);

  const patientAudioBlobUrl = useMemo(() => {
    if (!patientHeardTranslation?.audioWavBase64) return null;
    return base64WavToBlobUrl(patientHeardTranslation.audioWavBase64);
  }, [patientHeardTranslation?.audioWavBase64]);

  useEffect(() => {
    return () => {
      if (doctorAudioBlobUrl) URL.revokeObjectURL(doctorAudioBlobUrl);
    };
  }, [doctorAudioBlobUrl]);

  useEffect(() => {
    return () => {
      if (patientAudioBlobUrl) URL.revokeObjectURL(patientAudioBlobUrl);
    };
  }, [patientAudioBlobUrl]);

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      {/* Top Half: Doctor Panel (Rotated 180deg for Face-to-Face across table) */}
      <section
        className={`rounded-3xl border border-sky-200 bg-gradient-to-b from-sky-50/70 to-white shadow-sm p-5 transition-transform duration-200 ${
          rotateDoctorPanel ? 'rotate-180' : ''
        }`}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                <Stethoscope className="w-5 h-5" />
              </div>
              <h2 className="text-base font-bold text-slate-900">{t.splitDoctorSide}</h2>
            </div>

            <select
              value={doctorLanguage}
              onChange={(e) => setDoctorLanguage(e.target.value)}
              aria-label={t.splitDoctorSide}
              className="min-h-[42px] rounded-xl border border-sky-200 bg-white px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              <option value="Iraqi Arabic">Iraqi Arabic — العربية العراقية</option>
              {WORLD_LANGUAGES.map((l) => (
                <option key={l.code} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          <VoiceRecorderCard
            speakerRole="doctor"
            targetLanguage={patientLanguage}
            sourceLanguageHint={doctorLanguage}
            uiLanguage={uiLanguageName}
            isOnline={isOnline}
            compact
            t={t}
            onResult={(record) => setPatientHeardTranslation(record)}
            onQueuedOffline={() => undefined}
          />

          {/* Output shown to Doctor (from Patient's voice) */}
          <div className="rounded-2xl bg-white border border-sky-100 p-4 min-h-[96px] space-y-2">
            <p className="text-xs font-semibold text-sky-700">
              {t.translatedOutput} ({doctorLanguage})
            </p>
            {doctorHeardTranslation ? (
              <>
                <p className="text-base font-semibold text-slate-950">
                  {doctorHeardTranslation.translatedText}
                </p>
                <p className="text-xs text-slate-500">
                  {doctorHeardTranslation.originalTranscript}
                </p>
                {doctorHeardTranslation.audioWavBase64 && doctorAudioBlobUrl && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        unlockAudioPlayback(doctorOutputAudioRef.current);
                        if (doctorHeardTranslation.audioWavBase64) {
                          playWavBase64Immediately(
                            doctorHeardTranslation.audioWavBase64,
                            doctorOutputAudioRef.current
                          );
                        }
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      aria-label={t.speakVoiceBtn}
                    >
                      <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <audio
                      ref={doctorOutputAudioRef}
                      controls
                      playsInline
                      preload="auto"
                      src={doctorAudioBlobUrl}
                      className="w-full h-8"
                    />
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-400">
                Patient speech translated for the doctor appears here.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Center Orientation Divider Bar */}
      <div className="flex items-center justify-center gap-3 py-1">
        <div className="h-px flex-1 bg-violet-100" />
        <button
          type="button"
          onClick={() => setRotateDoctorPanel((prev) => !prev)}
          className="min-h-[42px] px-4 rounded-xl bg-violet-100 text-violet-800 text-xs font-semibold hover:bg-violet-200 inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
        >
          <RotateCw className="w-4 h-4" />
          <span>{rotateDoctorPanel ? t.splitUnrotate : t.splitRotateToggle}</span>
        </button>
        <div className="h-px flex-1 bg-violet-100" />
      </div>

      {/* Bottom Half: Patient Panel (Upright) */}
      <section className="rounded-3xl border border-violet-200 bg-gradient-to-b from-violet-50/70 to-white shadow-sm p-5">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                <User className="w-5 h-5" />
              </div>
              <h2 className="text-base font-bold text-slate-900">{t.splitPatientSide}</h2>
            </div>

            <select
              value={patientLanguage}
              onChange={(e) => setPatientLanguage(e.target.value)}
              aria-label={t.splitPatientSide}
              className="min-h-[42px] rounded-xl border border-violet-200 bg-white px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-600"
            >
              <option value="Iraqi Arabic">Iraqi Arabic — العربية العراقية</option>
              {WORLD_LANGUAGES.map((l) => (
                <option key={l.code} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>

          <VoiceRecorderCard
            speakerRole="patient"
            targetLanguage={doctorLanguage}
            sourceLanguageHint={patientLanguage}
            uiLanguage={uiLanguageName}
            isOnline={isOnline}
            compact
            t={t}
            onResult={(record) => setDoctorHeardTranslation(record)}
            onQueuedOffline={() => undefined}
          />

          {/* Output shown to Patient (from Doctor's voice) */}
          <div className="rounded-2xl bg-white border border-violet-100 p-4 min-h-[96px] space-y-2">
            <p className="text-xs font-semibold text-violet-700">
              {t.translatedOutput} ({patientLanguage})
            </p>
            {patientHeardTranslation ? (
              <>
                <p className="text-base font-semibold text-slate-950">
                  {patientHeardTranslation.translatedText}
                </p>
                <p className="text-xs text-slate-500">
                  {patientHeardTranslation.originalTranscript}
                </p>
                {patientHeardTranslation.audioWavBase64 && patientAudioBlobUrl && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        unlockAudioPlayback(patientOutputAudioRef.current);
                        if (patientHeardTranslation.audioWavBase64) {
                          playWavBase64Immediately(
                            patientHeardTranslation.audioWavBase64,
                            patientOutputAudioRef.current
                          );
                        }
                      }}
                      className="min-h-[34px] px-2.5 rounded-lg bg-violet-700 text-white text-xs font-semibold hover:bg-violet-800 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      aria-label={t.speakVoiceBtn}
                    >
                      <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    </button>
                    <audio
                      ref={patientOutputAudioRef}
                      controls
                      playsInline
                      preload="auto"
                      src={patientAudioBlobUrl}
                      className="w-full h-8"
                    />
                  </div>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-400">
                Doctor speech translated for the patient appears here.
              </p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
