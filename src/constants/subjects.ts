import type { OptionLetter, SubjectConfig, SubjectId } from '../types';

export const SUBJECTS: SubjectConfig[] = [
  {
    id: 'physics',
    englishName: 'Physics',
    hindiName: 'भौतिकी',
    displayLabel: 'PHYSICS (भौतिकी)',
    color: '#f97316',
    lightBg: '#fff7ed',
    lightBorder: '#fed7aa',
    darkTextOnColor: false,
  },
  {
    id: 'chemistry',
    englishName: 'Chemistry',
    hindiName: 'रसायन शास्त्र',
    displayLabel: 'CHEMISTRY (रसायन शास्त्र)',
    color: '#eab308',
    lightBg: '#fefce8',
    lightBorder: '#fef08a',
    darkTextOnColor: true,
  },
  {
    id: 'biology',
    englishName: 'Biology',
    hindiName: 'जीव विज्ञान',
    displayLabel: 'BIOLOGY (जीव विज्ञान)',
    color: '#ec4899',
    lightBg: '#fdf2f8',
    lightBorder: '#fbcfe8',
    darkTextOnColor: false,
  },
  {
    id: 'hindi',
    englishName: 'Hindi',
    hindiName: 'हिन्दी',
    displayLabel: 'HINDI (हिन्दी)',
    color: '#f43f5e',
    lightBg: '#fff1f2',
    lightBorder: '#fecdd3',
    darkTextOnColor: false,
  },
  {
    id: 'english',
    englishName: 'English',
    hindiName: 'English',
    displayLabel: 'ENGLISH',
    color: '#f59e0b',
    lightBg: '#fffbeb',
    lightBorder: '#fde68a',
    darkTextOnColor: false,
  },
  {
    id: 'maths',
    englishName: 'Maths',
    hindiName: 'गणित',
    displayLabel: 'MATHS (गणित)',
    color: '#c2410c',
    lightBg: '#fff4ed',
    lightBorder: '#fdba74',
    darkTextOnColor: false,
  },
];

export const SUBJECT_MAP: Record<SubjectId, SubjectConfig> = SUBJECTS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SubjectId, SubjectConfig>
);

export const OPTION_LETTERS: OptionLetter[] = ['A', 'B', 'C', 'D'];

export const EXAM_DURATION_SECONDS = 90 * 60; // 1 hour 30 minutes

const HINDI_WEEKDAYS: Record<string, string> = {
  Sunday: 'रविवार',
  Monday: 'सोमवार',
  Tuesday: 'मंगलवार',
  Wednesday: 'बुधवार',
  Thursday: 'गुरुवार',
  Friday: 'शुक्रवार',
  Saturday: 'शनिवार',
};

const HINDI_MONTHS: string[] = [
  'जनवरी',
  'फ़रवरी',
  'मार्च',
  'अप्रैल',
  'मई',
  'जून',
  'जुलाई',
  'अगस्त',
  'सितम्बर',
  'अक्टूबर',
  'नवम्बर',
  'दिसम्बर',
];

export function formatHindiDateTime(timestamp: number): string {
  const date = new Date(timestamp);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '0';
  const day = Number(get('day'));
  const monthIdx = Math.max(0, Math.min(11, Number(get('month')) - 1));
  const year = get('year');
  const hour24 = Number(get('hour')) % 24;
  const minute = get('minute').padStart(2, '0');

  let period = 'सुबह';
  if (hour24 >= 12 && hour24 < 16) period = 'दोपहर';
  else if (hour24 >= 16 && hour24 < 20) period = 'शाम';
  else if (hour24 >= 20 || hour24 < 4) period = 'रात';

  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  return `${day} ${HINDI_MONTHS[monthIdx]} ${year} • ${period} ${hour12}:${minute}`;
}

export function getLiveClockParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const hour24 = Number(get('hour')) % 24;
  const minute = get('minute');
  const second = get('second');
  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = String(hour24 % 12 === 0 ? 12 : hour24 % 12).padStart(2, '0');
  const isDaytime = hour24 >= 6 && hour24 < 18;
  const weekdayEn = get('weekday');
  const day = Number(get('day'));
  const monthIdx = Math.max(0, Math.min(11, Number(get('month')) - 1));
  const year = get('year');

  return {
    timeWithSeconds: `${hour12}:${minute}:${second}`,
    timeShort: `${hour12}:${minute}`,
    ampm,
    isDaytime,
    hindiDate: `${HINDI_WEEKDAYS[weekdayEn] || weekdayEn}, ${day} ${HINDI_MONTHS[monthIdx]} ${year}`,
  };
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
