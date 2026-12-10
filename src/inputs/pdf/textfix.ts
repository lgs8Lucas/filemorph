/**
 * Language detection and clean-up of common OCR misreadings.
 * Pure functions: no DOM or pdf.js dependencies.
 */

/** Tesseract language codes this module knows about. */
export const OCR_LANGUAGES = ['eng', 'por', 'spa', 'fra', 'deu', 'ita'] as const;
export type OcrLanguage = (typeof OCR_LANGUAGES)[number];

export const ISO_639_1: Record<OcrLanguage, string> = { eng: 'en', por: 'pt', spa: 'es', fra: 'fr', deu: 'de', ita: 'it' };

// Very frequent function words. Unaccented variants are included because a
// first OCR pass with the English model drops diacritics.
const STOPWORDS: Record<OcrLanguage, string> = {
  eng: 'the and of to in is was he it that you not with for his on at but had she her they be this have',
  por: 'de que não nao os as do da em um uma para com é se na no mas ele ela eu você voce dos das ao pelo pela',
  spa: 'de que el la los las y en un una por con es se lo su pero para del al como más mas yo',
  fra: 'le la les de des et un une est que qui dans pour pas ne il elle je vous au du sur avec',
  deu: 'der die das und ist nicht ein eine ich zu den mit sich von auf es dem im auch wie',
  ita: 'il di che non la le un una per con è sono del della gli ma io nel alla anche come',
};

const LISTS = Object.fromEntries(
  OCR_LANGUAGES.map((lang) => [lang, new Set(STOPWORDS[lang].split(' '))]),
) as Record<OcrLanguage, Set<string>>;

/**
 * Guess the language of a text from its function words.
 * Returns null when there is too little text to decide.
 */
export function detectLanguage(text: string): OcrLanguage | null {
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  if (words.length < 40) return null;
  let best: OcrLanguage | null = null;
  let bestScore = 0;
  for (const lang of OCR_LANGUAGES) {
    let hits = 0;
    for (const w of words) if (LISTS[lang].has(w)) hits++;
    const score = hits / words.length;
    if (score > bestScore) {
      best = lang;
      bestScore = score;
    }
  }
  return bestScore >= 0.08 ? best : null;
}

/**
 * Fix misreadings that are typical of OCR on serif book fonts.
 * The capital "I" is the usual victim: it comes out as "|", "[", "]", "l" or "T".
 */
// Words that very often follow the pronoun "I" in English. "1 could" is "I could".
const AFTER_I =
  'am|was|were|could|can|cannot|shall|should|would|will|must|might|may|know|knew|think|thought|had|have|has|did|do|' +
  'saw|see|said|say|went|go|felt|feel|heard|hear|found|began|got|looked|look|wanted|want|ran|told|took|need|needed|' +
  'tried|turned|stood|sat|lay|came|come|opened|asked|answered|replied|called|watched|waited|decided|remembered|' +
  'understood|love|loved|like|liked|hope|wish|never|always|also|just|only|still|really|then|believe|agreed|jumped|' +
  'pushed|wrote|write|slept|woke|walked|tell|met|left|promise|understand|don|didn|wasn|couldn|won|wouldn|haven|hadn';
const ONE_BEFORE_VERB = new RegExp(`(^|[\\s‘“"(])1(?= (?:${AFTER_I})\\b)`, 'g');

export function fixOcrLine(text: string, lang: string): string {
  let s = text
    // Stray spaces before punctuation ("word ,").
    .replace(/\s+([,.;:!?])(?=\s|$)/g, '$1');

  if (lang === 'eng') {
    s = s
      // Standalone "|", "[", "]" or "l" used as a word -> "I".
      .replace(/(^|[\s‘’“”"'(])[|[\]l](?=$|[\s,.;:!?’'”"])/g, '$1I')
      // "|t", "[f", "|'m" at the start of a word -> "It", "If", "I'm".
      .replace(/(^|[\s‘“"(])[|[\]](?=['’]?[a-z])/g, '$1I')
      // "T agreed" -> "I agreed": a lone capital T before a lowercase word.
      .replace(/(^|[\s‘“"(])T(?= [a-z]{2,})/g, '$1I')
      // "1 jumped" -> "I jumped", only where a number is unlikely: at the start
      // of the line, after a quote or after punctuation ("men, 1 pushed").
      .replace(/(^|[‘“"(]|[,.;:!?] )1(?= [a-z]{2,})/g, '$1I')
      // "and 1 know" -> "and I know": a lone 1 before a typical verb.
      .replace(ONE_BEFORE_VERB, '$1I')
      // "And TI held" -> "And I held".
      .replace(/(^|[\s‘“"(])TI(?= [a-z]{2,})/g, '$1I')
      // "if 1 escape" -> "if I escape": after a conjunction a number is unlikely.
      .replace(/\b(if|when|but|so|that|because|where|why|until|before|after|while|and|then|what|how) 1(?= [a-z]{2,})/g, '$1 I')
      // "1’m", "|’ll" -> "I’m", "I’ll".
      .replace(/(^|[\s‘“"(])[1|[\]l](?=['’](?:m|ll|ve|d)\b)/g, '$1I');
  } else {
    // In other languages a lone bar is never a word; drop it.
    s = s.replace(/(^|\s)\|(?=\s|$)/g, '$1').replace(/\s{2,}/g, ' ');
  }
  return s.trim();
}

/**
 * OCR mixes up single and double curly quotes. When a document clearly uses
 * one style (like British books with ‘single quotes’), normalize to it.
 */
export function normalizeQuotes(texts: string[]): (s: string) => string {
  let single = 0;
  let double = 0;
  for (const t of texts) {
    single += (t.match(/‘/g) ?? []).length;
    double += (t.match(/“/g) ?? []).length;
  }
  if (single >= 3 * double && single >= 10) return (s) => s.replace(/“/g, '‘').replace(/”/g, '’');
  if (double >= 3 * single && double >= 10) return (s) => s.replace(/‘(?=\p{L})/gu, '“').replace(/(?<=[\p{L}.,!?])’(?=\s|$)/gu, '”');
  return (s) => s;
}
