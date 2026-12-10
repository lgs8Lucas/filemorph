import { describe, expect, it } from 'vitest';
import { detectLanguage, fixOcrLine, normalizeQuotes } from '../textfix';

describe('fixOcrLine (English)', () => {
  it.each([
    ['Count Dracula, and T agreed to help him.', 'Count Dracula, and I agreed to help him.'],
    ['the papers for it to Transylvania. | was not very pleased', 'the papers for it to Transylvania. I was not very pleased'],
    ['about this. [ was planning to get married', 'about this. I was planning to get married'],
    ['‘[ have to,’ I answered.', '‘I have to,’ I answered.'],
    ['|t was a dark night', 'It was a dark night'],
    ['and l did not want to leave', 'and I did not want to leave'],
    ['the other men, 1 pushed the coffin', 'the other men, I pushed the coffin'],
    ['1 jumped down to the ground', 'I jumped down to the ground'],
    ['could see nothing — but 1 could still hear', 'could see nothing — but I could still hear'],
    ['from old books, and 1 know that', 'from old books, and I know that'],
    ['‘1’m afraid,’ she said', '‘I’m afraid,’ she said'],
    ['with me — if 1 escape, perhaps', 'with me — if I escape, perhaps'],
    ['And TI held her in my arms', 'And I held her in my arms'],
  ])('%s', (input, expected) => expect(fixOcrLine(input, 'eng')).toBe(expected));

  it('keeps real words, numbers and capitals', () => {
    expect(fixOcrLine('Chapter 1 begins in 1875. The Count', 'eng')).toBe('Chapter 1 begins in 1875. The Count');
    expect(fixOcrLine('T-shirt and Tom', 'eng')).toBe('T-shirt and Tom');
    expect(fixOcrLine('see page 1 of the book', 'eng')).toBe('see page 1 of the book');
    expect(fixOcrLine('1 Read the story introduction', 'eng')).toBe('1 Read the story introduction');
  });

  it('does not apply English rules to other languages', () => {
    expect(fixOcrLine('e T disse', 'por')).toBe('e T disse');
    expect(fixOcrLine('ele | disse', 'por')).toBe('ele disse');
  });
});

describe('detectLanguage', () => {
  it('detects English and Portuguese', () => {
    const en = 'My story begins about seven years ago. My name is Jonathan Harker and I live and work in London. '.repeat(3);
    const pt = 'Minha história começa há cerca de sete anos. Meu nome é Jonathan Harker e eu moro e trabalho em Londres, que é a cidade da minha família. '.repeat(3);
    expect(detectLanguage(en)).toBe('eng');
    expect(detectLanguage(pt)).toBe('por');
  });
  it('returns null for too little text', () => expect(detectLanguage('Dracula')).toBeNull());
});

describe('normalizeQuotes', () => {
  it('turns stray double quotes into the single quotes the book uses', () => {
    const lines = Array.from({ length: 12 }, () => '‘Take this,’ she said.');
    const fix = normalizeQuotes([...lines, '‘Don’t go there,” someone said.']);
    expect(fix('‘Don’t go there,” someone said.')).toBe('‘Don’t go there,’ someone said.');
    expect(fix('“Where are you going?’')).toBe('‘Where are you going?’');
  });
});
