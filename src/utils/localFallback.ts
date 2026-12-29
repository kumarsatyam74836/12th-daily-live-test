import type {
  GradedQuestionItem,
  HistoryRow,
  OptionLetter,
  OwnerStatusResponse,
  PaperFileInfo,
  PublicQuestion,
  SubmissionResult,
  SubjectId,
  TestDetailPublic,
  TestSummary,
} from '../types';

const LOCAL_DB_KEY = 'dlt_local_db_v1';
const LOCAL_OWNER_KEY = 'dlt_local_owner_v1';
const MAX_WRONG_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

interface LocalTest {
  id: string;
  subject: SubjectId;
  testName: string;
  paperMode: boolean;
  questionCount: number;
  questions: PublicQuestion[];
  answers: Record<string, OptionLetter>;
  solutionNotes: Record<string, string>;
  explanations: Record<string, string>;
  paperFile: PaperFileInfo | null;
  answerFile: PaperFileInfo | null;
  createdAt: number;
}

interface LocalSubmission {
  submissionId: string;
  testId: string;
  deviceId: string;
  submittedAt: number;
  autoSubmitted: boolean;
  responses: Record<string, OptionLetter>;
  totalQuestions: number;
  filledCount: number;
  blankCount: number;
  keyedCount: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
}

interface LocalDb {
  tests: LocalTest[];
  submissions: LocalSubmission[];
  settings: { apkUrl: string };
}

interface LocalOwnerRecord {
  saltHex: string;
  hashHex: string;
  wrongAttempts: number;
  lockedUntil: number;
}

// In-memory owner session tokens for local mode (never persisted in localStorage)
const localSessions = new Map<string, number>();

function randomHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `loc_${Date.now()}_${randomHex(8)}`;
}

async function hashCodeWithSalt(code: string, saltHex: string): Promise<string> {
  const input = new TextEncoder().encode(`${saltHex}:${code}`);
  if (typeof crypto !== 'undefined' && crypto.subtle?.digest) {
    const buf = await crypto.subtle.digest('SHA-256', input);
    return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Simple fallback if SubtleCrypto is unavailable on an older WebView
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function createLocalToken(): string {
  const token = `local_${randomHex(24)}`;
  localSessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function isValidLocalToken(token?: string | null): boolean {
  if (!token) return false;
  const expiresAt = localSessions.get(token);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    localSessions.delete(token);
    return false;
  }
  return true;
}

function loadOwnerRecord(): LocalOwnerRecord | null {
  try {
    const raw = localStorage.getItem(LOCAL_OWNER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalOwnerRecord>;
    if (typeof parsed.saltHex !== 'string' || typeof parsed.hashHex !== 'string') return null;
    return {
      saltHex: parsed.saltHex,
      hashHex: parsed.hashHex,
      wrongAttempts: typeof parsed.wrongAttempts === 'number' ? parsed.wrongAttempts : 0,
      lockedUntil: typeof parsed.lockedUntil === 'number' ? parsed.lockedUntil : 0,
    };
  } catch {
    return null;
  }
}

function saveOwnerRecord(rec: LocalOwnerRecord): void {
  try {
    localStorage.setItem(LOCAL_OWNER_KEY, JSON.stringify(rec));
  } catch {
    // ignore storage quota errors
  }
}

function loadLocalDb(): LocalDb {
  try {
    const raw = localStorage.getItem(LOCAL_DB_KEY);
    if (!raw) return { tests: [], submissions: [], settings: { apkUrl: '' } };
    const parsed = JSON.parse(raw) as Partial<LocalDb>;
    return {
      tests: Array.isArray(parsed.tests) ? parsed.tests : [],
      submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
      settings: {
        apkUrl: typeof parsed.settings?.apkUrl === 'string' ? parsed.settings.apkUrl : '',
      },
    };
  } catch {
    return { tests: [], submissions: [], settings: { apkUrl: '' } };
  }
}

function saveLocalDb(db: LocalDb): void {
  try {
    localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db));
  } catch {
    throw new Error('फोन की storage भर गई है।');
  }
}

function isValidSubject(val: unknown): val is SubjectId {
  return (
    val === 'physics' ||
    val === 'chemistry' ||
    val === 'biology' ||
    val === 'hindi' ||
    val === 'english' ||
    val === 'maths'
  );
}

function normalizeOptionLetter(raw: string): OptionLetter | null {
  const cleaned = raw.trim().toUpperCase();
  if (cleaned === 'A' || cleaned === 'क') return 'A';
  if (cleaned === 'B' || cleaned === 'ख') return 'B';
  if (cleaned === 'C' || cleaned === 'ग') return 'C';
  if (cleaned === 'D' || cleaned === 'घ') return 'D';
  return null;
}

function computeStats(
  questionCount: number,
  responses: Record<string, OptionLetter>,
  answers: Record<string, OptionLetter>
) {
  let filledCount = 0;
  let blankCount = 0;
  let keyedCount = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;

  for (let i = 1; i <= questionCount; i++) {
    const k = String(i);
    const sel = responses[k] || null;
    const ans = answers[k] || null;
    if (sel) filledCount += 1;
    else blankCount += 1;

    if (ans) {
      keyedCount += 1;
      if (!sel) skippedCount += 1;
      else if (sel === ans) correctCount += 1;
      else wrongCount += 1;
    }
  }

  return {
    totalQuestions: questionCount,
    filledCount,
    blankCount,
    keyedCount,
    correctCount,
    wrongCount,
    skippedCount,
  };
}

function toSummary(t: LocalTest): TestSummary {
  const answerCount = Object.keys(t.answers || {}).length;
  return {
    id: t.id,
    subject: t.subject,
    testName: t.testName,
    questionCount: t.questionCount,
    totalMarks: t.questionCount,
    paperMode: t.paperMode,
    hasPaperFile: Boolean(t.paperFile),
    hasAnswerKey: answerCount > 0,
    answerCount,
    createdAt: t.createdAt,
  };
}

function buildResult(test: LocalTest, sub: LocalSubmission): SubmissionResult {
  const stats = computeStats(test.questionCount, sub.responses, test.answers);
  const questions: GradedQuestionItem[] = [];

  for (let i = 1; i <= test.questionCount; i++) {
    const k = String(i);
    const q = test.questions.find((item) => item.number === i);
    const selected = sub.responses[k] || null;
    const correct = test.answers[k] || null;
    let status: GradedQuestionItem['status'] = 'pending';
    if (correct) {
      if (!selected) status = 'skipped';
      else if (selected === correct) status = 'correct';
      else status = 'wrong';
    }
    questions.push({
      number: i,
      text: q?.text || '',
      options: q?.options || { A: '', B: '', C: '', D: '' },
      selected,
      correct,
      status,
      explanation: test.paperMode ? '' : (test.explanations[k] || ''),
    });
  }

  return {
    submissionId: sub.submissionId,
    testId: test.id,
    subject: test.subject,
    testName: test.testName,
    paperMode: test.paperMode,
    hasPaperFile: Boolean(test.paperFile),
    paperFile: test.paperFile,
    submittedAt: sub.submittedAt,
    totalQuestions: stats.totalQuestions,
    filledCount: stats.filledCount,
    blankCount: stats.blankCount,
    keyedCount: stats.keyedCount,
    correctCount: stats.correctCount,
    wrongCount: stats.wrongCount,
    skippedCount: stats.skippedCount,
    hasFullKey: stats.keyedCount >= test.questionCount && test.questionCount > 0,
    hasAnyKey: stats.keyedCount > 0,
    autoSubmitted: sub.autoSubmitted,
    questions,
    // Never invent AI explanations offline
    explanationsPending: false,
  };
}

function parseAnswerKeyTextLocal(text: string): Record<string, OptionLetter> {
  const out: Record<string, OptionLetter> = {};
  const regex = /(?:^|[\s,;|])(?:Q\.?\s*|प्र\.?\s*)?(\d{1,3})\s*[\.\-:)=\s]\s*\(?([A-Da-dकखगघ])\)?(?=$|[\s,;|.)])/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const num = Number(m[1]);
    const letter = normalizeOptionLetter(m[2]);
    if (num >= 1 && num <= 500 && letter && !out[String(num)]) {
      out[String(num)] = letter;
    }
  }
  return out;
}

interface ExtractedLocalQuestion {
  number: number;
  text: string;
  options: { A: string; B: string; C: string; D: string };
  correct: OptionLetter | null;
}

function parseQuestionsTextLocal(rawText: string): ExtractedLocalQuestion[] {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  if (!text) return [];

  const blocks = text
    .split(/(?=(?:^|\n)\s*(?:Q\.?\s*|प्र\.?\s*)?\d{1,3}\s*[\.\)]\s+)/i)
    .map((b) => b.trim())
    .filter(Boolean);

  const results: ExtractedLocalQuestion[] = [];
  for (const block of blocks) {
    const numMatch = block.match(/^(?:Q\.?\s*|प्र\.?\s*)?(\d{1,3})\s*[\.\)]\s*([\s\S]+)$/i);
    if (!numMatch) continue;
    const num = Number(numMatch[1]);
    let body = numMatch[2].trim();

    let correct: OptionLetter | null = null;
    const ansMatch = body.match(/(?:^|\n|\s)(?:Ans|Answer|उत्तर)\s*[:\-]?\s*\(?([A-Da-dकखगघ])\)?\s*$/i);
    if (ansMatch) {
      correct = normalizeOptionLetter(ansMatch[1]);
      body = body.slice(0, ansMatch.index).trim();
    }

    const optPattern = /(?:^|\n|\s)\(?([A-Da-dकखगघ])[\)\.\:]\s*/g;
    const matches: Array<{ letter: OptionLetter; index: number; contentStart: number }> = [];
    let om: RegExpExecArray | null;
    while ((om = optPattern.exec(body)) !== null) {
      const letter = normalizeOptionLetter(om[1]);
      if (!letter) continue;
      const expected = ['A', 'B', 'C', 'D'][matches.length];
      if (letter === expected) {
        matches.push({
          letter,
          index: om.index,
          contentStart: om.index + om[0].length,
        });
        if (matches.length === 4) break;
      }
    }

    const options = { A: '', B: '', C: '', D: '' };
    let qText = body;
    if (matches.length >= 2) {
      qText = body.slice(0, matches[0].index).trim();
      for (let i = 0; i < matches.length; i++) {
        const start = matches[i].contentStart;
        const end = i + 1 < matches.length ? matches[i + 1].index : body.length;
        options[matches[i].letter] = body.slice(start, end).replace(/\s+/g, ' ').trim();
      }
    }

    if (qText) {
      results.push({
        number: num || results.length + 1,
        text: qText.replace(/\s+/g, ' ').trim(),
        options,
        correct,
      });
    }
  }

  return results;
}

function makeHttpError(message: string, status = 400, payload?: unknown): Error {
  const err = new Error(message) as Error & { status?: number; payload?: unknown };
  err.status = status;
  err.payload = payload;
  return err;
}

function parseBody(body: BodyInit | null | undefined): Record<string, unknown> {
  if (!body || typeof body !== 'string') return {};
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function requireLocalOwner(token?: string | null): void {
  if (!isValidLocalToken(token)) {
    throw makeHttpError('पहले Owner Code डालकर verify करें।', 401);
  }
}

export async function handleLocalApi<T>(
  rawUrl: string,
  options: RequestInit = {},
  ownerToken?: string | null
): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const parsedUrl = new URL(rawUrl, 'https://localhost');
  const pathname = parsedUrl.pathname;
  const searchParams = parsedUrl.searchParams;

  // ---------- Public Settings ----------
  if (method === 'GET' && pathname === '/api/app-settings') {
    const db = loadLocalDb();
    return { apkUrl: db.settings.apkUrl || '' } as T;
  }

  // ---------- Owner Auth ----------
  if (method === 'GET' && pathname === '/api/owner/status') {
    const rec = loadOwnerRecord();
    const now = Date.now();
    const locked = Boolean(rec && rec.lockedUntil > now);
    const lockRemainingSeconds = locked && rec ? Math.ceil((rec.lockedUntil - now) / 1000) : 0;
    const remainingAttempts = rec
      ? Math.max(0, MAX_WRONG_ATTEMPTS - (locked ? MAX_WRONG_ATTEMPTS : rec.wrongAttempts))
      : MAX_WRONG_ATTEMPTS;
    const status: OwnerStatusResponse = {
      configured: Boolean(rec),
      envManaged: false,
      locked,
      lockRemainingSeconds,
      remainingAttempts,
      authenticated: isValidLocalToken(ownerToken),
    };
    return status as T;
  }

  if (method === 'POST' && pathname === '/api/owner/setup') {
    if (loadOwnerRecord()) {
      throw makeHttpError('Owner Code पहले से सेट है।', 400);
    }
    const body = parseBody(options.body);
    const code = String(body.code ?? '').trim();
    if (code.length < 8 || !/[a-zA-Z]/.test(code) || !/[0-9]/.test(code)) {
      throw makeHttpError(
        'Owner Code कम से कम 8 अक्षर का हो और उसमें letters व numbers दोनों हों।',
        400
      );
    }
    const saltHex = randomHex(16);
    const hashHex = await hashCodeWithSalt(code, saltHex);
    saveOwnerRecord({
      saltHex,
      hashHex,
      wrongAttempts: 0,
      lockedUntil: 0,
    });
    return { ok: true, token: createLocalToken() } as T;
  }

  if (method === 'POST' && pathname === '/api/owner/verify') {
    const rec = loadOwnerRecord();
    if (!rec) {
      throw makeHttpError('पहले Owner Code सेट करें।', 401);
    }
    const now = Date.now();
    if (rec.lockedUntil > now) {
      const sec = Math.ceil((rec.lockedUntil - now) / 1000);
      throw makeHttpError(
        `5 गलत कोशिशों के कारण लॉक है। ${Math.ceil(sec / 60)} मिनट बाद कोशिश करें।`,
        429,
        { ok: false, locked: true, lockRemainingSeconds: sec, remainingAttempts: 0 }
      );
    }
    const body = parseBody(options.body);
    const code = String(body.code ?? '').trim();
    const candidateHash = await hashCodeWithSalt(code, rec.saltHex);
    if (!constantTimeEquals(candidateHash, rec.hashHex)) {
      const nextWrong = rec.wrongAttempts + 1;
      if (nextWrong >= MAX_WRONG_ATTEMPTS) {
        const lockedUntil = now + LOCK_DURATION_MS;
        saveOwnerRecord({ ...rec, wrongAttempts: 0, lockedUntil });
        throw makeHttpError(
          '5 गलत कोशिशों के कारण 15 मिनट के लिए लॉक हो गया।',
          429,
          {
            ok: false,
            locked: true,
            lockRemainingSeconds: Math.ceil(LOCK_DURATION_MS / 1000),
            remainingAttempts: 0,
          }
        );
      }
      saveOwnerRecord({ ...rec, wrongAttempts: nextWrong, lockedUntil: 0 });
      const remaining = MAX_WRONG_ATTEMPTS - nextWrong;
      throw makeHttpError(`गलत Owner Code। ${remaining} कोशिश बाकी हैं।`, 401, {
        ok: false,
        locked: false,
        lockRemainingSeconds: 0,
        remainingAttempts: remaining,
      });
    }
    saveOwnerRecord({ ...rec, wrongAttempts: 0, lockedUntil: 0 });
    return { ok: true, token: createLocalToken() } as T;
  }

  if (method === 'POST' && pathname === '/api/owner/logout') {
    if (ownerToken) localSessions.delete(ownerToken);
    return { ok: true } as T;
  }

  // ---------- Public Tests & History ----------
  if (method === 'GET' && pathname === '/api/tests') {
    const db = loadLocalDb();
    const sorted = [...db.tests].sort((a, b) => b.createdAt - a.createdAt);
    return { tests: sorted.map(toSummary) } as T;
  }

  const testDetailMatch = pathname.match(/^\/api\/tests\/([^/]+)$/);
  if (method === 'GET' && testDetailMatch) {
    const testId = decodeURIComponent(testDetailMatch[1]);
    const deviceId = searchParams.get('deviceId') || '';
    const db = loadLocalDb();
    const test = db.tests.find((t) => t.id === testId);
    if (!test) throw makeHttpError('यह test नहीं मिला।', 404);
    const existingSub = deviceId
      ? db.submissions.find((s) => s.testId === test.id && s.deviceId === deviceId)
      : undefined;
    const detail: TestDetailPublic = {
      ...toSummary(test),
      questions: test.paperMode
        ? Array.from({ length: test.questionCount }, (_, idx) => ({
            number: idx + 1,
            text: '',
            options: { A: '', B: '', C: '', D: '' },
          }))
        : test.questions.map((q) => ({
            number: q.number,
            text: q.text,
            options: { ...q.options },
          })),
      paperFile: test.paperFile,
      alreadySubmitted: Boolean(existingSub),
      existingSubmissionId: existingSub?.submissionId ?? null,
    };
    return detail as T;
  }

  const submitMatch = pathname.match(/^\/api\/tests\/([^/]+)\/submit$/);
  if (method === 'POST' && submitMatch) {
    const testId = decodeURIComponent(submitMatch[1]);
    const body = parseBody(options.body);
    const deviceId = String(body.deviceId ?? '').trim();
    if (!deviceId) throw makeHttpError('Device पहचान नहीं मिल सकी।', 400);

    const db = loadLocalDb();
    const test = db.tests.find((t) => t.id === testId);
    if (!test) throw makeHttpError('यह test नहीं मिला।', 404);

    const existing = db.submissions.find((s) => s.testId === test.id && s.deviceId === deviceId);
    if (existing) return { result: buildResult(test, existing) } as T;

    const responses: Record<string, OptionLetter> = {};
    const rawResponses = body.responses;
    if (rawResponses && typeof rawResponses === 'object') {
      for (const [k, v] of Object.entries(rawResponses as Record<string, unknown>)) {
        const num = Number(k);
        const letter = normalizeOptionLetter(String(v ?? ''));
        if (num >= 1 && num <= test.questionCount && letter) {
          responses[String(num)] = letter;
        }
      }
    }

    const stats = computeStats(test.questionCount, responses, test.answers);
    const sub: LocalSubmission = {
      submissionId: makeId(),
      testId: test.id,
      deviceId,
      submittedAt: Date.now(),
      autoSubmitted: Boolean(body.autoSubmitted),
      responses,
      ...stats,
    };
    db.submissions.push(sub);
    saveLocalDb(db);
    return { result: buildResult(test, sub) } as T;
  }

  if (method === 'GET' && pathname === '/api/history') {
    const deviceId = searchParams.get('deviceId') || '';
    const db = loadLocalDb();
    const rows: HistoryRow[] = db.submissions
      .filter((s) => !deviceId || s.deviceId === deviceId)
      .sort((a, b) => b.submittedAt - a.submittedAt)
      .map((s) => {
        const test = db.tests.find((t) => t.id === s.testId);
        const keyedCount = test ? Object.keys(test.answers).length : s.keyedCount;
        const total = test ? test.questionCount : s.totalQuestions;
        return {
          submissionId: s.submissionId,
          testId: s.testId,
          subject: test?.subject || 'physics',
          testName: test?.testName || '',
          submittedAt: s.submittedAt,
          totalQuestions: total,
          filledCount: s.filledCount,
          correctCount: s.correctCount,
          keyedCount,
          hasAnyKey: keyedCount > 0,
          hasFullKey: keyedCount >= total && total > 0,
        };
      });
    return { history: rows } as T;
  }

  const subDetailMatch = pathname.match(/^\/api\/submissions\/([^/]+)$/);
  if (method === 'GET' && subDetailMatch) {
    const submissionId = decodeURIComponent(subDetailMatch[1]);
    const db = loadLocalDb();
    const sub = db.submissions.find((s) => s.submissionId === submissionId);
    if (!sub) throw makeHttpError('Result नहीं मिला।', 404);
    const test = db.tests.find((t) => t.id === sub.testId);
    if (!test) throw makeHttpError('Test डेटा नहीं मिला।', 404);
    return { result: buildResult(test, sub) } as T;
  }

  const genExpMatch = pathname.match(/^\/api\/submissions\/([^/]+)\/generate-explanations$/);
  if (method === 'POST' && genExpMatch) {
    const submissionId = decodeURIComponent(genExpMatch[1]);
    const db = loadLocalDb();
    const sub = db.submissions.find((s) => s.submissionId === submissionId);
    if (!sub) throw makeHttpError('Result नहीं मिला।', 404);
    const test = db.tests.find((t) => t.id === sub.testId);
    if (!test) throw makeHttpError('Test नहीं मिला।', 404);
    return { result: buildResult(test, sub), skipped: true } as T;
  }

  // ---------- Owner Protected Routes ----------
  if (method === 'POST' && pathname === '/api/owner/app-settings') {
    requireLocalOwner(ownerToken);
    const body = parseBody(options.body);
    const raw = typeof body.apkUrl === 'string' ? body.apkUrl.trim() : '';
    if (raw) {
      try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          throw new Error('invalid');
        }
      } catch {
        throw makeHttpError('केवल https:// या http:// वाला सही APK लिंक डालें।', 400);
      }
    }
    const db = loadLocalDb();
    db.settings.apkUrl = raw.slice(0, 500);
    saveLocalDb(db);
    return { ok: true, apkUrl: db.settings.apkUrl } as T;
  }

  if (method === 'POST' && pathname === '/api/owner/upload-file') {
    requireLocalOwner(ownerToken);
    if (options.body instanceof FormData) {
      const f = options.body.get('file');
      if (f instanceof File) {
        return {
          file: {
            fileId: `local-only-${makeId()}`,
            originalName: f.name,
            mimeType: f.type || 'application/octet-stream',
            size: f.size,
          } satisfies PaperFileInfo,
        } as T;
      }
    }
    throw makeHttpError('कोई file नहीं मिली।', 400);
  }

  if (method === 'POST' && pathname === '/api/owner/extract-text') {
    requireLocalOwner(ownerToken);
    const body = parseBody(options.body);
    const text = String(body.text ?? '').trim();
    return { questions: parseQuestionsTextLocal(text) } as T;
  }

  if (method === 'POST' && pathname === '/api/owner/extract-page') {
    requireLocalOwner(ownerToken);
    throw makeHttpError(
      'Photo या scanned PDF पढ़ने के लिए Owner Setting में अपना Published Server Link जोड़ें। अभी आप text paste करके या Paper Mode से test बना सकते हैं।',
      400
    );
  }

  if (method === 'POST' && pathname === '/api/owner/extract-answers') {
    requireLocalOwner(ownerToken);
    const body = parseBody(options.body);
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    if (!text && imageBase64) {
      throw makeHttpError(
        'Photo answer key पढ़ने के लिए Owner Setting में Published Server Link जोड़ें। अभी text paste करें (जैसे 1-B, 2-A, 3-C)।',
        400
      );
    }
    return { answers: parseAnswerKeyTextLocal(text), solutionNotes: {} } as T;
  }

  if (method === 'POST' && pathname === '/api/owner/tests') {
    requireLocalOwner(ownerToken);
    const body = parseBody(options.body);
    const subject = body.subject;
    if (!isValidSubject(subject)) throw makeHttpError('सही subject चुनें।', 400);

    const testName = String(body.testName ?? '').trim().slice(0, 120);
    const paperMode = Boolean(body.paperMode);
    let questions: PublicQuestion[] = [];
    let questionCount = 0;

    if (paperMode) {
      const count = Number(body.questionCount);
      if (!Number.isInteger(count) || count < 1 || count > 500) {
        throw makeHttpError('कुल प्रश्न संख्या 1 से 500 के बीच होनी चाहिए।', 400);
      }
      questionCount = count;
      questions = Array.from({ length: count }, (_, idx) => ({
        number: idx + 1,
        text: '',
        options: { A: '', B: '', C: '', D: '' },
      }));
    } else {
      const rawQs = Array.isArray(body.questions) ? body.questions : [];
      if (rawQs.length === 0) throw makeHttpError('कम से कम 1 question जरूरी है।', 400);
      questions = rawQs.slice(0, 500).map((q: Record<string, unknown>, idx: number) => ({
        number: idx + 1,
        text: String(q.text ?? '').trim(),
        options: {
          A: String((q.options as Record<string, unknown>)?.A ?? '').trim(),
          B: String((q.options as Record<string, unknown>)?.B ?? '').trim(),
          C: String((q.options as Record<string, unknown>)?.C ?? '').trim(),
          D: String((q.options as Record<string, unknown>)?.D ?? '').trim(),
        },
      }));
      questionCount = questions.length;
    }

    const answers: Record<string, OptionLetter> = {};
    if (body.answers && typeof body.answers === 'object') {
      for (const [k, v] of Object.entries(body.answers as Record<string, unknown>)) {
        const num = Number(k);
        const letter = normalizeOptionLetter(String(v ?? ''));
        if (num >= 1 && num <= questionCount && letter) {
          answers[String(num)] = letter;
        }
      }
    }

    const solutionNotes: Record<string, string> = {};
    if (body.solutionNotes && typeof body.solutionNotes === 'object') {
      for (const [k, v] of Object.entries(body.solutionNotes as Record<string, unknown>)) {
        const num = Number(k);
        const note = String(v ?? '').trim();
        if (num >= 1 && num <= questionCount && note) {
          solutionNotes[String(num)] = note;
        }
      }
    }

    const newTest: LocalTest = {
      id: makeId(),
      subject,
      testName,
      paperMode,
      questionCount,
      questions,
      answers,
      solutionNotes,
      explanations: {},
      // Local standalone mode does not persist binary PDF/image files in localStorage
      paperFile: null,
      answerFile: null,
      createdAt: Date.now(),
    };

    const db = loadLocalDb();
    db.tests.unshift(newTest);
    saveLocalDb(db);
    return { test: toSummary(newTest) } as T;
  }

  const keyMatch = pathname.match(/^\/api\/owner\/tests\/([^/]+)\/answer-key$/);
  if (method === 'POST' && keyMatch) {
    requireLocalOwner(ownerToken);
    const testId = decodeURIComponent(keyMatch[1]);
    const body = parseBody(options.body);
    const db = loadLocalDb();
    const test = db.tests.find((t) => t.id === testId);
    if (!test) throw makeHttpError('यह test नहीं मिला।', 404);

    let addedCount = 0;
    if (body.answers && typeof body.answers === 'object') {
      for (const [k, v] of Object.entries(body.answers as Record<string, unknown>)) {
        const num = Number(k);
        const letter = normalizeOptionLetter(String(v ?? ''));
        if (num >= 1 && num <= test.questionCount && letter) {
          const key = String(num);
          // Never overwrite existing answer keys
          if (!test.answers[key]) {
            test.answers[key] = letter;
            addedCount += 1;
          }
        }
      }
    }

    if (body.solutionNotes && typeof body.solutionNotes === 'object') {
      for (const [k, v] of Object.entries(body.solutionNotes as Record<string, unknown>)) {
        const num = Number(k);
        const note = String(v ?? '').trim();
        if (num >= 1 && num <= test.questionCount && note && !test.solutionNotes[String(num)]) {
          test.solutionNotes[String(num)] = note;
        }
      }
    }

    let recomputedSubmissions = 0;
    for (const sub of db.submissions) {
      if (sub.testId === test.id) {
        const stats = computeStats(test.questionCount, sub.responses, test.answers);
        Object.assign(sub, stats);
        recomputedSubmissions += 1;
      }
    }

    saveLocalDb(db);
    return {
      ok: true,
      addedCount,
      totalAnswers: Object.keys(test.answers).length,
      totalQuestions: test.questionCount,
      recomputedSubmissions,
      test: toSummary(test),
    } as T;
  }

  throw makeHttpError('API route नहीं मिला।', 404);
}
