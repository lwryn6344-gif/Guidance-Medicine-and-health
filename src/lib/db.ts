export interface QueuedVoiceItem {
  id: string;
  createdAt: number;
  durationSec: number;
  mimeType: string;
  audioBlob: Blob;
  targetLanguage: string;
  sourceLanguageHint: string;
  speakerRole: 'translator' | 'patient' | 'doctor';
  status: 'pending' | 'syncing' | 'failed';
  error?: string;
}

export interface VoiceTranslationRecord {
  id: string;
  createdAt: number;
  speakerRole: 'translator' | 'patient' | 'doctor';
  detectedLanguage: string;
  detectedDialect: string;
  originalTranscript: string;
  translatedText: string;
  clinicalNote: string;
  suggestedQuestions: string[];
  targetLanguage: string;
  audioWavBase64?: string | null;
}

export interface MedicationEntry {
  name: string;
  dosage: string;
  frequency: string;
  duration?: string;
  purpose?: string;
  instructions: string;
}

export interface DrugInteractionItem {
  drugs: string[];
  severity: 'safe' | 'caution' | 'danger';
  title: string;
  explanation: string;
  recommendation: string;
}

export interface LabBiomarker {
  name: string;
  value: string;
  unit?: string;
  referenceRange?: string;
  status: 'normal' | 'low' | 'high';
  trend: 'improved' | 'increased' | 'decreased' | 'unchanged' | 'new';
  comparisonNote?: string;
}

export interface MedicalScanRecord {
  id: string;
  createdAt: number;
  mode: 'prescription' | 'drug-interaction' | 'lab-tracker';
  title: string;
  summary: string;
  thumbnails: string[];
  medications?: MedicationEntry[];
  identifiedDrugs?: string[];
  interactions?: DrugInteractionItem[];
  labDate?: string;
  biomarkers?: LabBiomarker[];
  warnings?: string[];
  suggestedQuestions?: string[];
}

export interface MedicationReminder {
  id: string;
  drugName: string;
  dosage: string;
  time: string;
  frequency: string;
  notes: string;
  enabled: boolean;
  takenDates: string[];
}

export interface EmergencyHealthCard {
  id: string;
  fullName: string;
  dateOfBirth: string;
  bloodType: string;
  conditions: string;
  allergies: string;
  medications: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  notes: string;
  updatedAt: number;
}

const DB_NAME = 'medguide-offline-db';
const DB_VERSION = 1;

const STORES = {
  voiceQueue: 'voiceQueue',
  voiceHistory: 'voiceHistory',
  scanHistory: 'scanHistory',
  reminders: 'reminders',
  kv: 'kv',
} as const;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.voiceQueue)) {
        db.createObjectStore(STORES.voiceQueue, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.voiceHistory)) {
        db.createObjectStore(STORES.voiceHistory, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.scanHistory)) {
        db.createObjectStore(STORES.scanHistory, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.reminders)) {
        db.createObjectStore(STORES.reminders, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.kv)) {
        db.createObjectStore(STORES.kv, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDB();
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function putInStore<T>(storeName: string, value: T): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteFromStore(storeName: string, key: string): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Voice Queue
export async function getVoiceQueue(): Promise<QueuedVoiceItem[]> {
  const items = await getAllFromStore<QueuedVoiceItem>(STORES.voiceQueue);
  return items.sort((a, b) => a.createdAt - b.createdAt);
}

export async function addVoiceToQueue(item: QueuedVoiceItem): Promise<void> {
  await putInStore(STORES.voiceQueue, item);
}

export async function updateVoiceQueueItem(item: QueuedVoiceItem): Promise<void> {
  await putInStore(STORES.voiceQueue, item);
}

export async function removeVoiceFromQueue(id: string): Promise<void> {
  await deleteFromStore(STORES.voiceQueue, id);
}

export async function requestPersistentStorage(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const alreadyPersisted = await navigator.storage.persisted();
      if (!alreadyPersisted) {
        await navigator.storage.persist();
      }
    }
  } catch {
    // Ignore storage persistence errors on unsupported browsers
  }
}

const LOCAL_HISTORY_KEY = 'medguide_translation_history_v1';
const MAX_LOCAL_HISTORY_ITEMS = 100;

export function getLocalTranslationHistory(): VoiceTranslationRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as VoiceTranslationRecord[]).sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export function saveLocalTranslationHistory(
  record: VoiceTranslationRecord
): VoiceTranslationRecord[] {
  try {
    const existing = getLocalTranslationHistory().filter((item) => item.id !== record.id);
    // Store lightweight copy in localStorage without large base64 WAV audio
    const compactRecord: VoiceTranslationRecord = {
      ...record,
      audioWavBase64: null,
    };
    const next = [compactRecord, ...existing].slice(0, MAX_LOCAL_HISTORY_ITEMS);
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

export function deleteLocalTranslationHistoryItem(id: string): VoiceTranslationRecord[] {
  try {
    const next = getLocalTranslationHistory().filter((item) => item.id !== id);
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(next));
    return next;
  } catch {
    return [];
  }
}

export async function clearAllTranslationHistory(): Promise<void> {
  try {
    localStorage.removeItem(LOCAL_HISTORY_KEY);
  } catch {
    // Ignore localStorage removal errors
  }
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORES.voiceHistory, 'readwrite');
      tx.objectStore(STORES.voiceHistory).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IndexedDB clear errors
  }
}

// Voice History
export async function getVoiceHistory(): Promise<VoiceTranslationRecord[]> {
  const [idbItems, localItems] = await Promise.all([
    getAllFromStore<VoiceTranslationRecord>(STORES.voiceHistory),
    Promise.resolve(getLocalTranslationHistory()),
  ]);

  const mergedMap = new Map<string, VoiceTranslationRecord>();
  for (const item of localItems) {
    mergedMap.set(item.id, item);
  }
  for (const item of idbItems) {
    mergedMap.set(item.id, item);
  }

  return Array.from(mergedMap.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveVoiceHistory(record: VoiceTranslationRecord): Promise<void> {
  saveLocalTranslationHistory(record);
  await putInStore(STORES.voiceHistory, record);
}

export async function deleteVoiceHistoryItem(id: string): Promise<void> {
  deleteLocalTranslationHistoryItem(id);
  await deleteFromStore(STORES.voiceHistory, id);
}

// Scan History (Prescriptions, Drug Interactions, Labs)
export async function getScanHistory(): Promise<MedicalScanRecord[]> {
  const items = await getAllFromStore<MedicalScanRecord>(STORES.scanHistory);
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveScanRecord(record: MedicalScanRecord): Promise<void> {
  await putInStore(STORES.scanHistory, record);
}

export async function deleteScanRecord(id: string): Promise<void> {
  await deleteFromStore(STORES.scanHistory, id);
}

// Medication Reminders
export async function getReminders(): Promise<MedicationReminder[]> {
  const items = await getAllFromStore<MedicationReminder>(STORES.reminders);
  return items.sort((a, b) => a.time.localeCompare(b.time));
}

export async function saveReminder(reminder: MedicationReminder): Promise<void> {
  await putInStore(STORES.reminders, reminder);
}

export async function deleteReminder(id: string): Promise<void> {
  await deleteFromStore(STORES.reminders, id);
}

// Key-Value (Emergency Card, Cached UI Translations)
export async function getKV<T>(key: string): Promise<T | null> {
  try {
    const db = await openDB();
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORES.kv, 'readonly');
      const req = tx.objectStore(STORES.kv).get(key);
      req.onsuccess = () => {
        const res = req.result as { key: string; value: T } | undefined;
        resolve(res ? res.value : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function setKV<T>(key: string, value: T): Promise<void> {
  await putInStore(STORES.kv, { key, value });
}
