const KNOWN_LANGUAGE_AR: Record<string, string> = {
  'arabic (all dialects & iraqi)': 'العربية (جميع اللهجات)',
  'arabic (all dialects)': 'العربية (جميع اللهجات)',
  arabic: 'العربية',
  'iraqi arabic': 'العربية العراقية',
  english: 'الإنجليزية',
  spanish: 'الإسبانية',
  french: 'الفرنسية',
  german: 'الألمانية',
  turkish: 'التركية',
  'persian (farsi)': 'الفارسية',
  persian: 'الفارسية',
  farsi: 'الفارسية',
  urdu: 'الأردية',
  'kurdish (sorani / kurmanji)': 'الكوردية',
  kurdish: 'الكوردية',
  'chinese (mandarin)': 'الصينية',
  chinese: 'الصينية',
  japanese: 'اليابانية',
  korean: 'الكورية',
  hindi: 'الهندية',
  russian: 'الروسية',
  portuguese: 'البرتغالية',
  italian: 'الإيطالية',
};

/**
 * Removes repeated adjacent phrases/words (e.g. "العربية العراقية العربية والعراقية" -> "العربية العراقية").
 */
export function dedupeLanguageTokens(input: string): string {
  const cleaned = input.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';

  // Remove exact half-string duplication if present
  const words = cleaned.split(' ');
  const seen = new Set<string>();
  const out: string[] = [];

  for (const w of words) {
    const norm = w
      .toLowerCase()
      .replace(/^و(?=ال)/, '') // treat "والعراقية" same stem as "العراقية" for deduplication
      .replace(/[()[\].,:؛،]/g, '');
    if (!norm) continue;
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(w);
  }

  return out.join(' ');
}

export function formatSingleLanguageLabel(raw: string, isArabicUi: boolean): string {
  const trimmed = (raw || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  if (isArabicUi && KNOWN_LANGUAGE_AR[lower]) {
    return KNOWN_LANGUAGE_AR[lower];
  }
  if (!isArabicUi && lower === 'arabic (all dialects & iraqi)') {
    return 'Arabic (All Dialects)';
  }

  return dedupeLanguageTokens(trimmed);
}

export function formatLanguagePairDisplay(
  detectedLanguage: string,
  detectedDialect: string,
  targetLanguage: string,
  isArabicUi: boolean
): { sourceLabel: string; targetLabel: string } {
  const baseSource = formatSingleLanguageLabel(detectedLanguage || 'Detected', isArabicUi);
  const rawDialect = (detectedDialect || '').replace(/\s+/g, ' ').trim();

  let sourceLabel = baseSource;
  if (rawDialect) {
    const dialectFormatted = formatSingleLanguageLabel(rawDialect, isArabicUi);
    const sourceLower = baseSource.toLowerCase();
    const dialectLower = dialectFormatted.toLowerCase();

    // Only append dialect if it adds genuinely new information not already in baseSource
    const dialectWords = dialectLower.split(/\s+/).filter(Boolean);
    const hasAllWordsAlready =
      dialectWords.length > 0 &&
      dialectWords.every((w) => sourceLower.includes(w.replace(/^و(?=ال)/, '')));

    if (
      dialectFormatted &&
      dialectLower !== sourceLower &&
      !sourceLower.includes(dialectLower) &&
      !hasAllWordsAlready
    ) {
      sourceLabel = dedupeLanguageTokens(`${baseSource} (${dialectFormatted})`);
    }
  }

  const targetLabel = formatSingleLanguageLabel(targetLanguage || 'English', isArabicUi);
  return { sourceLabel, targetLabel };
}

/**
 * Strips redundant "السياق الطبي:" / "Medical Context:" prefixes if returned inside note text
 * so the separate header never duplicates or collides with the sentence.
 */
export function cleanClinicalNoteText(note: string): string {
  return (note || '')
    .replace(
      /^\s*(?:السياق الطبي|التوضيح الطبي|ملاحظة طبية|Medical Context|Clinical Context|Clinical Note)\s*[:：\-–—]?\s*/i,
      ''
    )
    .trim();
}
