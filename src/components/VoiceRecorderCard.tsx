import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Loader2, Volume2, AlertCircle, WifiOff } from 'lucide-react';
import { blobToBase64 } from '../lib/imageCompression';
import { addVoiceToQueue, saveVoiceHistory, type VoiceTranslationRecord } from '../lib/db';
import type { UIStrings } from '../data/languages';
import { formatFriendlyApiError, postGeminiJson } from '../lib/apiClient';
import {
  playWavBase64Immediately,
  stopActivePlayback,
  unlockAudioPlayback,
} from '../lib/audioPlayer';
import { cleanClinicalNoteText } from '../lib/languageFormat';

interface VoiceRecorderCardProps {
  speakerRole: 'translator' | 'patient' | 'doctor';
  targetLanguage: string;
  sourceLanguageHint: string;
  uiLanguage: string;
  voiceName?: string;
  isOnline: boolean;
  compact?: boolean;
  t: UIStrings;
  onResult: (record: VoiceTranslationRecord) => void;
  onQueuedOffline: () => void;
  onStartRecording?: () => void;
}

function selectSupportedAudioMime(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  if (typeof MediaRecorder === 'undefined') return '';
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const VoiceRecorderCard: React.FC<VoiceRecorderCardProps> = ({
  speakerRole,
  targetLanguage,
  sourceLanguageHint,
  uiLanguage,
  voiceName = 'Kore',
  isOnline,
  compact = false,
  t,
  onResult,
  onQueuedOffline,
  onStartRecording,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoHint, setInfoHint] = useState<string | null>(null);
  const [offlineSavedBanner, setOfflineSavedBanner] = useState(false);
  const [latestAudioUrl, setLatestAudioUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const secondsRef = useRef(0);
  const isProcessingRef = useRef(false);

  const cleanupMedia = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    const resetVoiceState = () => {
      cleanupMedia();
      stopActivePlayback();
      setIsRecording(false);
      setSeconds(0);
      setErrorMsg(null);
      setInfoHint(null);
      setLatestAudioUrl(null);
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };

    window.addEventListener('beforeunload', resetVoiceState);
    window.addEventListener('pagehide', resetVoiceState);
    return () => {
      window.removeEventListener('beforeunload', resetVoiceState);
      window.removeEventListener('pagehide', resetVoiceState);
      resetVoiceState();
    };
  }, []);

  const drawWaveform = (analyser: AnalyserNode) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const bufferLength = analyser.frequencyBinCount;
    const dataArray = new Uint8Array(bufferLength);

    const render = () => {
      animFrameRef.current = requestAnimationFrame(render);
      analyser.getByteFrequencyData(dataArray);

      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const barCount = 28;
      const step = Math.max(1, Math.floor(bufferLength / barCount));
      const barWidth = Math.max(4, Math.floor((width - (barCount - 1) * 4) / barCount));

      for (let i = 0; i < barCount; i++) {
        const val = dataArray[i * step] || 0;
        const normalized = Math.max(0.12, val / 255);
        const barHeight = Math.round(normalized * (height - 8));
        const x = i * (barWidth + 4);
        const y = Math.round((height - barHeight) / 2);

        const grad = ctx.createLinearGradient(0, y, 0, y + barHeight);
        grad.addColorStop(0, '#6D28D9');
        grad.addColorStop(1, '#38BDF8');
        ctx.fillStyle = grad;

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 4);
        ctx.fill();
      }
    };
    render();
  };

  const processAudioBlob = async (blob: Blob, mimeType: string, durationSec: number) => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;
    setIsProcessing(true);
    setIsRetrying(false);
    setErrorMsg(null);
    setInfoHint(null);
    setOfflineSavedBanner(false);

    const queueOffline = async () => {
      await addVoiceToQueue({
        id: `vq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: Date.now(),
        durationSec,
        mimeType: mimeType || 'audio/webm',
        audioBlob: blob,
        targetLanguage,
        sourceLanguageHint,
        speakerRole,
        status: 'pending',
      });
      setOfflineSavedBanner(true);
      onQueuedOffline();
    };

    if (!navigator.onLine || !isOnline) {
      await queueOffline();
      isProcessingRef.current = false;
      setIsProcessing(false);
      return;
    }

    try {
      const audioBase64 = await blobToBase64(blob);
      const data = await postGeminiJson<{
        detectedLanguage?: string;
        detectedDialect?: string;
        resolvedTargetLanguage?: string;
        originalTranscript?: string;
        translatedText?: string;
        clinicalNote?: string;
        suggestedQuestions?: string[];
        audioWavBase64?: string | null;
        emptyAudio?: boolean;
      }>(
        '/api/gemini/voice-translate',
        {
          audioBase64,
          mimeType: mimeType || 'audio/webm',
          targetLanguage,
          sourceLanguageHint,
          uiLanguage,
          voiceName,
        },
        t,
        {
          onRetry: () => setIsRetrying(true),
        }
      );

      if (data.emptyAudio || (!data.originalTranscript?.trim() && !data.translatedText?.trim())) {
        setInfoHint(t.noSpeechDetectedHint);
        return;
      }

      const finalTarget = data.resolvedTargetLanguage || targetLanguage;
      const record: VoiceTranslationRecord = {
        id: `vh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: Date.now(),
        speakerRole,
        detectedLanguage: data.detectedLanguage || 'Detected',
        detectedDialect: data.detectedDialect || '',
        originalTranscript: data.originalTranscript || '',
        translatedText: data.translatedText || '',
        clinicalNote: cleanClinicalNoteText(data.clinicalNote || ''),
        suggestedQuestions: Array.isArray(data.suggestedQuestions) ? data.suggestedQuestions : [],
        targetLanguage: finalTarget,
        audioWavBase64: data.audioWavBase64 || null,
      };

      await saveVoiceHistory(record);

      if (data.audioWavBase64) {
        const previousBlobUrl = blobUrlRef.current;
        const nextBlobUrl = await playWavBase64Immediately(
          data.audioWavBase64,
          audioElRef.current
        );
        blobUrlRef.current = nextBlobUrl;
        setLatestAudioUrl(nextBlobUrl);
        if (previousBlobUrl && previousBlobUrl !== nextBlobUrl) {
          URL.revokeObjectURL(previousBlobUrl);
        }
      }

      onResult(record);
    } catch (err) {
      if (!navigator.onLine) {
        await queueOffline();
      } else {
        setErrorMsg(formatFriendlyApiError(err, t));
      }
    } finally {
      isProcessingRef.current = false;
      setIsRetrying(false);
      setIsProcessing(false);
    }
  };

  const startRecording = async () => {
    stopActivePlayback();
    unlockAudioPlayback(audioElRef.current);
    onStartRecording?.();
    setErrorMsg(null);
    setInfoHint(null);
    setOfflineSavedBanner(false);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setInfoHint(t.micPermissionDenied);
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }
      streamRef.current = stream;

      const mimeType = selectSupportedAudioMime();
      let recorder: MediaRecorder;
      try {
        recorder = mimeType
          ? new MediaRecorder(stream, { mimeType })
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;

      // Waveform visualization is optional — never abort recording if AudioContext fails
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          if (audioCtx.state === 'suspended') {
            audioCtx.resume().catch(() => undefined);
          }
          audioCtxRef.current = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 128;
          source.connect(analyser);
          drawWaveform(analyser);
        }
      } catch {
        // Waveform skipped; MediaRecorder continues normally
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        const recordedSec = Math.max(1, secondsRef.current);
        cleanupMedia();
        setIsRecording(false);
        if (blob.size >= 400) {
          processAudioBlob(blob, finalMime, recordedSec);
        } else {
          setInfoHint(t.noSpeechDetectedHint);
        }
      };

      recorder.start(250);
      secondsRef.current = 0;
      setSeconds(0);
      setIsRecording(true);

      timerRef.current = window.setInterval(() => {
        secondsRef.current += 1;
        setSeconds(secondsRef.current);
      }, 1000);
    } catch {
      cleanupMedia();
      setIsRecording(false);
      setErrorMsg(t.micPermissionDenied);
    }
  };

  const stopRecording = () => {
    unlockAudioPlayback(audioElRef.current);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.requestData();
      } catch {
        // Ignore if requestData is unsupported
      }
      mediaRecorderRef.current.stop();
    } else {
      cleanupMedia();
      setIsRecording(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className={`flex flex-col sm:flex-row items-center gap-4 ${compact ? '' : 'p-4 rounded-2xl bg-violet-50/70 border border-violet-100'}`}>
        <button
          type="button"
          disabled={isProcessing}
          onClick={isRecording ? stopRecording : startRecording}
          className={`min-h-[54px] px-6 py-3 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2.5 transition-all shadow-sm whitespace-nowrap shrink-0 cursor-pointer ${
            isRecording
              ? 'bg-rose-600 text-white hover:bg-rose-700 ring-4 ring-rose-200'
              : 'bg-violet-700 text-white hover:bg-violet-800 active:scale-[0.98]'
          } disabled:opacity-60`}
        >
          {isProcessing ? (
            <Loader2 className="w-5 h-5 animate-spin shrink-0" />
          ) : isRecording ? (
            <Square className="w-4 h-4 fill-current shrink-0" />
          ) : (
            <Mic className="w-5 h-5 shrink-0" />
          )}
          <span>
            {isProcessing
              ? 'Gemini...'
              : isRecording
                ? t.micStop
                : t.micHoldOrTap}
          </span>
        </button>

        <div className="flex-1 w-full flex items-center gap-3 min-w-0">
          <div className="flex-1 h-12 rounded-xl bg-white border border-violet-100 px-3 flex items-center justify-center overflow-hidden">
            {isRecording ? (
              <canvas
                ref={canvasRef}
                width={280}
                height={44}
                className="w-full h-11"
                aria-label={t.micListening}
              />
            ) : (
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                {isProcessing ? (
                  <Loader2 className="w-4 h-4 text-violet-600 animate-spin shrink-0" />
                ) : (
                  <Volume2 className="w-4 h-4 text-violet-600 shrink-0" />
                )}
                <span className="truncate">
                  {isProcessing
                    ? isRetrying
                      ? t.retryingRateLimit
                      : t.retryingStatus
                    : 'Gemini Live Voice · All Languages'}
                </span>
              </div>
            )}
          </div>

          <div
            className={`font-mono tabular-nums text-sm font-semibold px-3 py-2 rounded-xl border ${
              isRecording
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-white text-slate-700 border-violet-100'
            }`}
          >
            {formatTimer(seconds)}
          </div>
        </div>
      </div>

      {isProcessing && (
        <div className="flex items-center gap-2 rounded-xl bg-violet-50 border border-violet-200 px-3.5 py-2.5 text-xs font-medium text-violet-900">
          <Loader2 className="w-4 h-4 text-violet-700 animate-spin shrink-0" />
          <span>{isRetrying ? t.retryingRateLimit : t.retryingStatus}</span>
        </div>
      )}

      <div
        className={
          latestAudioUrl
            ? 'flex flex-wrap sm:flex-nowrap items-center gap-3 rounded-xl bg-sky-50/80 border border-sky-200 px-3 py-2'
            : 'hidden'
        }
      >
        <button
          type="button"
          onClick={() => {
            unlockAudioPlayback(audioElRef.current);
            if (audioElRef.current && latestAudioUrl) {
              if (audioElRef.current.src !== latestAudioUrl) {
                audioElRef.current.src = latestAudioUrl;
              }
              audioElRef.current.currentTime = 0;
              audioElRef.current.play().catch(() => undefined);
            }
          }}
          className="min-h-[36px] px-3 rounded-lg bg-sky-600 text-white text-xs font-semibold hover:bg-sky-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Volume2 className="w-3.5 h-3.5 shrink-0" />
          <span>{t.speakVoiceBtn}</span>
        </button>
        <audio
          ref={audioElRef}
          controls
          playsInline
          preload="auto"
          className="w-full h-9"
        />
      </div>

      {offlineSavedBanner && (
        <div className="flex items-center gap-2 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs font-medium text-amber-900">
          <WifiOff className="w-4 h-4 text-amber-700 shrink-0" />
          <span>Offline: Voice recording saved to IndexedDB queue for auto-translation once online.</span>
        </div>
      )}

      {infoHint && (
        <div className="flex items-center gap-2 rounded-xl bg-violet-50 border border-violet-200 px-3.5 py-2.5 text-xs font-medium text-violet-900">
          <Volume2 className="w-4 h-4 text-violet-700 shrink-0" />
          <span>{infoHint}</span>
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-800">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </div>
  );
};
