// Tiny 44-byte + 2-sample silent WAV to synchronously unlock <audio> autoplay on user gesture
const SILENT_WAV_DATA_URL =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

let sharedAudioCtx: AudioContext | null = null;
let activeHtmlAudio: HTMLAudioElement | null = null;
let activeBufferSource: AudioBufferSourceNode | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
  }
  return sharedAudioCtx;
}

export function base64WavToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64WavToBlobUrl(base64: string): string {
  const bytes = base64WavToBytes(base64);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'audio/wav' });
  return URL.createObjectURL(blob);
}

/**
 * Call synchronously inside a click/tap handler (e.g., startRecording, stopRecording, submit)
 * so browsers allow instant audio playback after async Gemini API calls finish.
 */
export function unlockAudioPlayback(audioEl?: HTMLAudioElement | null): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => undefined);
    }
  } catch {
    // Ignore AudioContext unlock errors
  }

  if (audioEl) {
    try {
      const hadSrc = Boolean(audioEl.getAttribute('src'));
      if (!hadSrc) {
        audioEl.src = SILENT_WAV_DATA_URL;
        audioEl.muted = true;
        const p = audioEl.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            audioEl.pause();
            audioEl.currentTime = 0;
            audioEl.muted = false;
          }).catch(() => {
            audioEl.muted = false;
          });
        } else {
          audioEl.muted = false;
        }
      }
    } catch {
      audioEl.muted = false;
    }
  }
}

export function stopActivePlayback(): void {
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.currentTime = 0;
    } catch {
      // Ignore
    }
  }
  if (activeBufferSource) {
    try {
      activeBufferSource.stop();
    } catch {
      // Ignore
    }
    activeBufferSource = null;
  }
}

/**
 * Plays WAV base64 immediately via the provided <audio> element (or a temporary one),
 * falling back to AudioContext buffer playback if HTMLAudioElement.play() is blocked.
 */
export async function playWavBase64Immediately(
  base64Wav: string,
  audioEl?: HTMLAudioElement | null
): Promise<string> {
  stopActivePlayback();

  const blobUrl = base64WavToBlobUrl(base64Wav);
  const targetEl = audioEl || new Audio();
  activeHtmlAudio = targetEl;

  targetEl.muted = false;
  targetEl.volume = 1;
  targetEl.playbackRate = 1;
  if (targetEl.src !== blobUrl) {
    targetEl.src = blobUrl;
  }

  try {
    await targetEl.play();
    return blobUrl;
  } catch {
    // Fallback to unlocked AudioContext so sound plays even if <audio> autoplay was throttled
    try {
      const ctx = getAudioContext();
      if (ctx) {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        const bytes = base64WavToBytes(base64Wav);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        const audioBuffer = await ctx.decodeAudioData(copy.buffer);
        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(ctx.destination);
        activeBufferSource = source;
        source.start(0);
      }
    } catch {
      // User can still press Play on the <audio controls> bar
    }
    return blobUrl;
  }
}
