import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Shared Gemini clients initialized at module scope
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

function ensureApiKey(res: Response): boolean {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error: 'Gemini API key is not configured on the server.',
      code: 'MISSING_API_KEY',
    });
    return false;
  }
  return true;
}

function cleanMimeType(mime?: string): string {
  const raw = String(mime || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (!raw) return 'audio/webm';
  if (raw === 'audio/x-m4a' || raw === 'audio/m4a') return 'audio/mp4';
  if (raw === 'audio/wave' || raw === 'audio/x-wav') return 'audio/wav';
  return raw;
}

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const SECONDARY_MODEL = 'gemini-3.5-flash';
const FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const RETRY_DELAY_MS = 2000;
const MAX_PRIMARY_RETRIES = 2;
const QUOTA_COOLDOWN_MS = 5 * 60 * 1000;

const modelCooldownUntil = new Map<string, number>();

function isModelCoolingDown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function markModelQuotaCooldown(model: string): void {
  modelCooldownUntil.set(model, Date.now() + QUOTA_COOLDOWN_MS);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null
        ? JSON.stringify(err)
        : String(err || '');
  const lower = raw.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('exceeded your current quota') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('too many requests')
  );
}

function isTransientOrOverloadedError(err: unknown): boolean {
  if (isQuotaOrRateLimitError(err)) return true;
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null
        ? JSON.stringify(err)
        : String(err || '');
  const lower = raw.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('high demand') ||
    lower.includes('500') ||
    lower.includes('502') ||
    lower.includes('504') ||
    lower.includes('internal') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset') ||
    lower.includes('fetch failed')
  );
}

async function generateContentWithRetryFallback(params: {
  contents: Parameters<typeof ai.models.generateContent>[0]['contents'];
  config?: Parameters<typeof ai.models.generateContent>[0]['config'];
}) {
  let lastError: unknown;
  const primaryConfig = {
    thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    ...(params.config || {}),
  };

  if (!isModelCoolingDown(PRIMARY_MODEL)) {
    for (let attempt = 0; attempt <= MAX_PRIMARY_RETRIES; attempt++) {
      try {
        return await ai.models.generateContent({
          model: PRIMARY_MODEL,
          contents: params.contents,
          config: primaryConfig,
        });
      } catch (err) {
        lastError = err;
        if (isQuotaOrRateLimitError(err)) {
          // Quota/rate limit on primary -> cool down and switch immediately without delay
          markModelQuotaCooldown(PRIMARY_MODEL);
          console.warn(`[${PRIMARY_MODEL}] quota/rate-limit hit, switching immediately to fallback.`);
          break;
        }
        if (!isTransientOrOverloadedError(err)) {
          throw err;
        }
        console.warn(
          `[${PRIMARY_MODEL}] temporary error on attempt ${attempt + 1}/${MAX_PRIMARY_RETRIES + 1}.`,
          err instanceof Error ? err.message : err
        );
        if (attempt < MAX_PRIMARY_RETRIES) {
          await sleep(RETRY_DELAY_MS);
        }
      }
    }
  }

  const fallbackModels = [SECONDARY_MODEL, FALLBACK_MODEL];
  for (const model of fallbackModels) {
    if (isModelCoolingDown(model)) continue;
    try {
      return await ai.models.generateContent({
        model,
        contents: params.contents,
        config: params.config,
      });
    } catch (err) {
      lastError = err;
      if (isQuotaOrRateLimitError(err)) {
        markModelQuotaCooldown(model);
        continue;
      }
      if (isTransientOrOverloadedError(err)) {
        await sleep(RETRY_DELAY_MS);
        try {
          return await ai.models.generateContent({
            model,
            contents: params.contents,
            config: params.config,
          });
        } catch (retryErr) {
          lastError = retryErr;
          if (isQuotaOrRateLimitError(retryErr)) {
            markModelQuotaCooldown(model);
          }
          continue;
        }
      }
      throw err;
    }
  }

  throw lastError ?? new Error('All Gemini models are currently busy.');
}

function pcm16ToWavBuffer(pcmBuffer: Buffer, sampleRate = 24000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function normalizeAudioBase64ToWav(base64Data: string, mimeType?: string): string {
  const buf = Buffer.from(base64Data, 'base64');
  // Already a valid RIFF/WAV file
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF') {
    return base64Data;
  }
  const lowerMime = String(mimeType || '').toLowerCase();
  if (lowerMime.includes('l16') || lowerMime.includes('pcm') || !lowerMime.includes('wav')) {
    const rateMatch = lowerMime.match(/rate=(\d+)/);
    const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
    return pcm16ToWavBuffer(buf, sampleRate).toString('base64');
  }
  return base64Data;
}

async function generateSpeechWav(
  text: string,
  languageName: string,
  voiceName = 'Kore'
): Promise<string | null> {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;

  const validVoices = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
  const safeVoice = validVoices.has(voiceName) ? voiceName : 'Kore';

  const ttsModels: Array<{ model: string; supportsMetadata: boolean }> = [
    { model: 'gemini-3.8-flash-lite-tts', supportsMetadata: true },
    { model: 'gemini-3.8-flash-tts', supportsMetadata: true },
    { model: 'gemini-2.5-flash-preview-tts', supportsMetadata: false },
  ];

  for (const entry of ttsModels) {
    if (isModelCoolingDown(entry.model)) continue;

    const maxAttempts = entry.supportsMetadata ? 2 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const useMetadata = entry.supportsMetadata && attempt === 0;
        const part = useMetadata
          ? {
              text: trimmed,
              speechMetadata: {
                style: `Natural, clear, fluent native speech in ${languageName}`,
              },
            }
          : { text: trimmed };

        const response = await ttsAi.models.generateContent({
          model: entry.model,
          contents: [
            {
              role: 'user',
              parts: [part],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: safeVoice },
              },
            },
          },
        });

        const inline = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (inline?.data) {
          return normalizeAudioBase64ToWav(inline.data, inline.mimeType);
        }
      } catch (err) {
        if (isQuotaOrRateLimitError(err)) {
          markModelQuotaCooldown(entry.model);
          console.warn(`[${entry.model}] TTS quota/rate-limit hit, trying next TTS model immediately.`);
          break;
        }
        if (entry.supportsMetadata && attempt === 0 && !isTransientOrOverloadedError(err)) {
          // Retry same model without speechMetadata immediately
          continue;
        }
        if (isTransientOrOverloadedError(err)) {
          // Move to next TTS model fast
          break;
        }
        console.warn(`[${entry.model}] TTS warning:`, err instanceof Error ? err.message : err);
        break;
      }
    }
  }
  return null;
}

function handleGeminiError(res: Response, err: unknown, fallbackMsg: string) {
  console.error(fallbackMsg, err);
  const message =
    err instanceof Error ? err.message : String(err || fallbackMsg);
  const lower = message.toLowerCase();

  if (isTransientOrOverloadedError(err)) {
    res.status(503).json({
      code: 'SERVICE_OVERLOADED',
      error:
        'The service is currently experiencing high demand. Please try again in a few moments.',
    });
    return;
  }

  if (lower.includes('403') || lower.includes('permission_denied')) {
    res.status(403).json({
      code: 'PERMISSION_DENIED',
      error: 'Unable to authorize AI request right now. Please try again shortly.',
    });
    return;
  }

  if (lower.includes('400') || lower.includes('invalid_argument')) {
    res.status(400).json({
      code: 'INVALID_ARGUMENT',
      error: 'The submitted recording or image could not be processed. Please try again.',
    });
    return;
  }

  res.status(500).json({
    code: 'INTERNAL_ERROR',
    error: 'The service is temporarily unavailable. Please try again in a few moments.',
  });
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '25mb' }));
  app.use(express.urlencoded({ extended: true, limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'global-medical-guide',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // 1. Live Voice Transcription + Dialect-Aware Medical Translation + TTS
  app.post('/api/gemini/voice-translate', async (req: Request, res: Response) => {
    if (!ensureApiKey(res)) return;

    const {
      audioBase64,
      mimeType,
      targetLanguage = 'English',
      sourceLanguageHint = 'Auto-detect (including Iraqi and all Arabic dialects)',
      uiLanguage = 'English',
      voiceName = 'Kore',
    } = req.body ?? {};

    if (!audioBase64 || typeof audioBase64 !== 'string') {
      res.status(400).json({ error: 'Audio recording data is required.' });
      return;
    }

    try {
      const cleanMime = cleanMimeType(mimeType);
      const audioPart = {
        inlineData: {
          mimeType: cleanMime,
          data: audioBase64,
        },
      };

      const isAutoTarget =
        String(targetLanguage).toLowerCase().startsWith('auto');

      const prompt = [
        'You are a specialist multilingual voice interpreter fluent in EVERY world language and regional dialect—especially Iraqi Arabic (Baghdadi, Basrawi, Mosul, rural dialects), Gulf, Levantine, Egyptian, Maghrebi, Kurdish, Persian, Turkish, Urdu, English, Spanish, French, German, Mandarin, Japanese, Korean, Hindi, Russian, Portuguese, Italian, Swahili, and all others.',
        `Source language hint: ${sourceLanguageHint}.`,
        isAutoTarget
          ? 'Target language mode: AUTO FROM USER VOICE. If the speaker asks to translate or speak in a specific language (e.g., "احجيها بالفرنسي", "translate to Turkish", "speak in Spanish"), extract ONLY their actual message/phrase to translate and set resolvedTargetLanguage to that requested language. If they did not specify a target language, translate into English (or Arabic if they spoke English).'
          : `Target translation language: ${targetLanguage}. If the speaker explicitly asks inside the audio to speak in a different language, honor their spoken request in resolvedTargetLanguage; otherwise use ${targetLanguage}.`,
        `UI explanation language: ${uiLanguage}.`,
        'Listen carefully to the audio recording. If the audio is silent or unintelligible, set originalTranscript to empty string and explain briefly in clinicalNote.',
        'Tasks:',
        '1. Transcribe accurately what the speaker said in the original language/dialect.',
        '2. Set detectedLanguage to ONLY the clean base language name in English (e.g., "Arabic", "English", "Turkish"). Do NOT include the dialect in detectedLanguage.',
        '3. Set detectedDialect to ONLY the short dialect/region name if applicable (e.g., "Iraqi", "Egyptian", "Levantine", or "" if standard/unclear). NEVER repeat the language name inside detectedDialect.',
        '4. Set resolvedTargetLanguage to the exact clean target language name in English (e.g., "Iraqi Arabic", "Arabic", "Spanish", "Turkish", "French").',
        '5. Translate the core message/symptoms accurately and naturally into resolvedTargetLanguage so it sounds natural when spoken aloud.',
        `6. Provide a concise 1-sentence clinical/communication note in ${uiLanguage} inside clinicalNote WITHOUT prefixing it with "Medical Context:" or "السياق الطبي:" (empty string if not needed).`,
        `7. Suggest 3 practical follow-up questions the user/patient can ask next, written in ${uiLanguage}.`,
      ].join('\n');

      const response = await generateContentWithRetryFallback({
        contents: { parts: [audioPart, { text: prompt }] },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedLanguage: { type: Type.STRING },
              detectedDialect: { type: Type.STRING },
              resolvedTargetLanguage: { type: Type.STRING },
              originalTranscript: { type: Type.STRING },
              translatedText: { type: Type.STRING },
              clinicalNote: { type: Type.STRING },
              suggestedQuestions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'detectedLanguage',
              'detectedDialect',
              'resolvedTargetLanguage',
              'originalTranscript',
              'translatedText',
              'clinicalNote',
              'suggestedQuestions',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
      const translatedText = String(parsed.translatedText || '').trim();
      const resolvedTargetLanguage = String(
        parsed.resolvedTargetLanguage || (isAutoTarget ? 'English' : targetLanguage)
      ).trim();
      const audioWavBase64 = translatedText
        ? await generateSpeechWav(translatedText, resolvedTargetLanguage, voiceName)
        : null;

      res.json({
        detectedLanguage: parsed.detectedLanguage || 'Unknown',
        detectedDialect: parsed.detectedDialect || '',
        resolvedTargetLanguage,
        originalTranscript: parsed.originalTranscript || '',
        translatedText,
        clinicalNote: parsed.clinicalNote || '',
        suggestedQuestions: Array.isArray(parsed.suggestedQuestions)
          ? parsed.suggestedQuestions.slice(0, 3)
          : [],
        audioWavBase64,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      const lower = msg.toLowerCase();
      if (lower.includes('400') || lower.includes('invalid_argument')) {
        res.json({
          detectedLanguage: 'Auto',
          detectedDialect: '',
          resolvedTargetLanguage: targetLanguage,
          originalTranscript: '',
          translatedText: '',
          clinicalNote: '',
          suggestedQuestions: [],
          audioWavBase64: null,
          emptyAudio: true,
        });
        return;
      }
      handleGeminiError(res, err, 'Voice translation failed');
    }
  });

  // 2. Text Translation + Optional TTS
  app.post('/api/gemini/translate-text', async (req: Request, res: Response) => {
    if (!ensureApiKey(res)) return;

    const {
      text,
      targetLanguage = 'English',
      sourceLanguage = 'Auto-detect',
      uiLanguage = 'English',
      generateAudio = true,
      voiceName = 'Kore',
    } = req.body ?? {};

    if (!text || typeof text !== 'string') {
      res.status(400).json({ error: 'Text to translate is required.' });
      return;
    }

    try {
      const response = await generateContentWithRetryFallback({
        contents: [
          'You are a precision medical translator supporting every world language and Arabic dialect (including Iraqi Arabic).',
          `Source language: ${sourceLanguage}. Target language: ${targetLanguage}. UI explanation language: ${uiLanguage}.`,
          `Input text: """${text}"""`,
          'Return JSON with: detectedLanguage (ONLY the clean base language name like "Arabic" or "English"), detectedDialect (ONLY the short dialect like "Iraqi" or "" without repeating the language name), translatedText, clinicalNote (a brief explanation in the UI language WITHOUT prefixing with "Medical Context:" or "السياق الطبي:"), and suggestedQuestions (3 relevant doctor questions in UI language).',
        ].join('\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detectedLanguage: { type: Type.STRING },
              detectedDialect: { type: Type.STRING },
              translatedText: { type: Type.STRING },
              clinicalNote: { type: Type.STRING },
              suggestedQuestions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'detectedLanguage',
              'detectedDialect',
              'translatedText',
              'clinicalNote',
              'suggestedQuestions',
            ],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
      const translatedText = String(parsed.translatedText || '').trim();
      const audioWavBase64 =
        generateAudio && translatedText
          ? await generateSpeechWav(translatedText, targetLanguage, voiceName)
          : null;

      res.json({
        detectedLanguage: parsed.detectedLanguage || sourceLanguage,
        detectedDialect: parsed.detectedDialect || '',
        originalTranscript: text,
        translatedText,
        clinicalNote: parsed.clinicalNote || '',
        suggestedQuestions: Array.isArray(parsed.suggestedQuestions)
          ? parsed.suggestedQuestions.slice(0, 3)
          : [],
        audioWavBase64,
      });
    } catch (err) {
      handleGeminiError(res, err, 'Text translation failed');
    }
  });

  // 3. Dedicated Gemini TTS Endpoint
  app.post('/api/gemini/tts', async (req: Request, res: Response) => {
    if (!ensureApiKey(res)) return;

    const { text, languageName = 'English', voiceName = 'Kore' } = req.body ?? {};
    if (!text || typeof text !== 'string') {
      res.status(400).json({ error: 'Text is required for speech generation.' });
      return;
    }

    try {
      const audioWavBase64 = await generateSpeechWav(text, languageName, voiceName);
      if (!audioWavBase64) {
        res.status(500).json({ error: 'Unable to synthesize speech audio.' });
        return;
      }
      res.json({ audioWavBase64 });
    } catch (err) {
      handleGeminiError(res, err, 'Speech synthesis failed');
    }
  });

  // 4. Dynamic Full-App UI Localization to ANY World Language
  app.post('/api/gemini/translate-ui', async (req: Request, res: Response) => {
    if (!ensureApiKey(res)) return;

    const { targetLanguage, strings } = req.body ?? {};
    if (!targetLanguage || !strings || typeof strings !== 'object') {
      res.status(400).json({ error: 'targetLanguage and strings object are required.' });
      return;
    }

    try {
      const entries = Object.entries(strings as Record<string, string>);
      const keys = entries.map(([k]) => k);

      const response = await generateContentWithRetryFallback({
        contents: [
          `Translate every UI label in the following JSON object from English into natural, idiomatic ${targetLanguage} suitable for a clean medical PWA interface.`,
          'Keep labels concise so buttons stay single-line.',
          'Also report whether the target language uses right-to-left (RTL) script (isRtl: boolean) and provide the native language name (nativeName).',
          `Input JSON:\n${JSON.stringify(strings)}`,
        ].join('\n\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              nativeName: { type: Type.STRING },
              isRtl: { type: Type.BOOLEAN },
              translations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    key: { type: Type.STRING },
                    value: { type: Type.STRING },
                  },
                  required: ['key', 'value'],
                },
              },
            },
            required: ['nativeName', 'isRtl', 'translations'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
      const translatedMap: Record<string, string> = {};
      if (Array.isArray(parsed.translations)) {
        for (const item of parsed.translations) {
          if (item && typeof item.key === 'string' && typeof item.value === 'string') {
            translatedMap[item.key] = item.value;
          }
        }
      }
      for (const k of keys) {
        if (!translatedMap[k]) {
          translatedMap[k] = (strings as Record<string, string>)[k];
        }
      }

      res.json({
        nativeName: parsed.nativeName || targetLanguage,
        isRtl: Boolean(parsed.isRtl),
        translatedStrings: translatedMap,
      });
    } catch (err) {
      handleGeminiError(res, err, 'UI language translation failed');
    }
  });

  // 5. Medical Image Analyzer (Prescription Reader, Multi-Drug Interaction Checker, Lab Tracker)
  app.post('/api/gemini/analyze-medical-image', async (req: Request, res: Response) => {
    if (!ensureApiKey(res)) return;

    const {
      images,
      mode = 'prescription',
      uiLanguage = 'English',
      previousLabs = [],
    } = req.body ?? {};

    if (!Array.isArray(images) || images.length === 0) {
      res.status(400).json({ error: 'At least one medical image is required.' });
      return;
    }

    try {
      const imageParts = images.slice(0, 6).map((img: { base64: string; mimeType?: string }) => ({
        inlineData: {
          mimeType: cleanMimeType(img.mimeType || 'image/jpeg'),
          data: img.base64,
        },
      }));

      const modeInstructions =
        mode === 'drug-interaction'
          ? [
              'MODE: MULTI-DRUG INTERACTION CHECKER.',
              'Examine all provided medication boxes, bottles, blister packs, or labels.',
              'Identify every readable medication name and active ingredient.',
              'Evaluate pairwise or combined drug-drug interactions and classify each finding strictly as:',
              '- "safe": No significant known interaction (safe together under standard dosing).',
              '- "caution": Moderate interaction — monitor, separate dosing times, or adjust with clinician guidance.',
              '- "danger": Major/contraindicated interaction — serious risk, consult doctor or pharmacist immediately before combining.',
              'Even if only 1 drug is shown, analyze its key safety warnings and return at least 1 card explaining single-drug precautions or interaction check status.',
            ].join('\n')
          : mode === 'lab-tracker'
            ? [
                'MODE: LAB REPORT ANALYZER & TREND TRACKER.',
                'Extract all readable biomarkers, measured numeric values, units, and reference ranges.',
                'Classify status strictly as "normal", "low", or "high".',
                `Compare against the user's previous saved lab history: ${JSON.stringify(previousLabs).slice(0, 4000)}.`,
                'For each biomarker, set trend ("improved", "increased", "decreased", "unchanged", or "new") and write a short comparisonNote.',
              ].join('\n')
            : [
                'MODE: PRESCRIPTION & MEDICATION READER.',
                'Extract every readable medication name, dosage, frequency, duration, intended purpose, and clear patient instructions.',
                'Include important safety warnings (e.g., take with food, avoid driving, complete antibiotic course).',
              ].join('\n');

      const prompt = [
        `You are a careful clinical medical document analyst. Respond completely in ${uiLanguage}.`,
        'CRITICAL SAFETY RULE: First verify image clarity and legibility.',
        'If ANY text/numbers needed for safe interpretation are blurry, out of focus, glinting, cropped, too dark, or illegible—DO NOT GUESS OR FABRICATE ANY MEDICATION OR LAB VALUE.',
        'Instead, set isClearAndReadable = false, leave clinical arrays empty, and give clear instructions in clarityMessage telling the user to retake a sharp, well-lit photo.',
        modeInstructions,
        `Also provide 3 practical questions the patient should ask their doctor or pharmacist in suggestedQuestions (in ${uiLanguage}).`,
      ].join('\n\n');

      const response = await generateContentWithRetryFallback({
        contents: { parts: [...imageParts, { text: prompt }] },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              isClearAndReadable: { type: Type.BOOLEAN },
              clarityMessage: { type: Type.STRING },
              title: { type: Type.STRING },
              summary: { type: Type.STRING },
              medications: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    dosage: { type: Type.STRING },
                    frequency: { type: Type.STRING },
                    duration: { type: Type.STRING },
                    purpose: { type: Type.STRING },
                    instructions: { type: Type.STRING },
                  },
                  required: ['name', 'dosage', 'frequency', 'instructions'],
                },
              },
              identifiedDrugs: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              interactions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    drugs: { type: Type.ARRAY, items: { type: Type.STRING } },
                    severity: { type: Type.STRING },
                    title: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                    recommendation: { type: Type.STRING },
                  },
                  required: ['drugs', 'severity', 'title', 'explanation', 'recommendation'],
                },
              },
              labDate: { type: Type.STRING },
              biomarkers: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    value: { type: Type.STRING },
                    unit: { type: Type.STRING },
                    referenceRange: { type: Type.STRING },
                    status: { type: Type.STRING },
                    trend: { type: Type.STRING },
                    comparisonNote: { type: Type.STRING },
                  },
                  required: ['name', 'value', 'status', 'trend'],
                },
              },
              warnings: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              suggestedQuestions: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['isClearAndReadable', 'clarityMessage', 'title', 'summary'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
      res.json(parsed);
    } catch (err) {
      handleGeminiError(res, err, 'Medical image analysis failed');
    }
  });

  // 6. Smart 3-Question Doctor Visit Preparer
  app.post('/api/gemini/smart-questions', async (req: Request, res: Response) => {
    if (!ensureApiKey(res)) return;

    const {
      symptoms,
      uiLanguage = 'English',
      doctorLanguage = 'English',
      generateAudio = false,
    } = req.body ?? {};

    if (!symptoms || typeof symptoms !== 'string') {
      res.status(400).json({ error: 'Symptoms description is required.' });
      return;
    }

    try {
      const response = await generateContentWithRetryFallback({
        contents: [
          'You help patients prepare for medical appointments.',
          `Patient symptoms/context: """${symptoms}"""`,
          `Generate exactly 3 high-value, focused questions to ask the doctor.`,
          `Provide each question in ${uiLanguage} (patientQuestion) AND translated into ${doctorLanguage} (doctorQuestion), plus a brief reason why it matters (rationale in ${uiLanguage}).`,
        ].join('\n'),
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    patientQuestion: { type: Type.STRING },
                    doctorQuestion: { type: Type.STRING },
                    rationale: { type: Type.STRING },
                  },
                  required: ['patientQuestion', 'doctorQuestion', 'rationale'],
                },
              },
            },
            required: ['questions'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim() || '{}');
      const questions = Array.isArray(parsed.questions)
        ? parsed.questions.slice(0, 3)
        : [];

      let audioWavBase64: string | null = null;
      if (generateAudio && questions.length > 0) {
        const spokenText = questions
          .map((q: { doctorQuestion: string }, idx: number) => `${idx + 1}. ${q.doctorQuestion}`)
          .join(' ');
        audioWavBase64 = await generateSpeechWav(spokenText, doctorLanguage);
      }

      res.json({ questions, audioWavBase64 });
    } catch (err) {
      handleGeminiError(res, err, 'Smart questions generation failed');
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Global Medical Guide server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
