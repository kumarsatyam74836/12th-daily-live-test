import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  OptionLetter,
  PaperFileInfo,
  PublicQuestion,
  SubjectId,
} from '../src/types';

export interface StoredTest {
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

export interface StoredSubmission {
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

export interface OwnerAuthState {
  codeHash: string | null;
  salt: string | null;
  claimedAt: number | null;
  failedAttempts: number;
  lockedUntil: number | null;
}

export interface AppSettings {
  apkUrl: string;
}

interface DatabaseSchema {
  owner: OwnerAuthState;
  settings: AppSettings;
  tests: StoredTest[];
  submissions: StoredSubmission[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const DB_PATH = path.resolve(DATA_DIR, 'db.json');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

function ensureDirectories() {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function defaultDb(): DatabaseSchema {
  return {
    owner: {
      codeHash: null,
      salt: null,
      claimedAt: null,
      failedAttempts: 0,
      lockedUntil: null,
    },
    settings: {
      apkUrl: '',
    },
    tests: [],
    submissions: [],
  };
}

let dbCache: DatabaseSchema | null = null;

export function loadDb(): DatabaseSchema {
  if (dbCache) return dbCache;
  ensureDirectories();
  if (!fs.existsSync(DB_PATH)) {
    dbCache = defaultDb();
    saveDb(dbCache);
    return dbCache;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    dbCache = {
      owner: {
        codeHash: parsed.owner?.codeHash ?? null,
        salt: parsed.owner?.salt ?? null,
        claimedAt: parsed.owner?.claimedAt ?? null,
        failedAttempts: typeof parsed.owner?.failedAttempts === 'number' ? parsed.owner.failedAttempts : 0,
        lockedUntil: typeof parsed.owner?.lockedUntil === 'number' ? parsed.owner.lockedUntil : null,
      },
      settings: {
        apkUrl: typeof parsed.settings?.apkUrl === 'string' ? parsed.settings.apkUrl : '',
      },
      tests: Array.isArray(parsed.tests) ? parsed.tests : [],
      submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
    };
    return dbCache;
  } catch {
    dbCache = defaultDb();
    return dbCache;
  }
}

export function saveDb(next: DatabaseSchema): void {
  ensureDirectories();
  dbCache = next;
  const tmpPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf-8');
  fs.renameSync(tmpPath, DB_PATH);
}

export function validateOwnerCodeFormat(code: string): { valid: boolean; error?: string } {
  if (typeof code !== 'string') {
    return { valid: false, error: 'Owner Code सही से लिखें।' };
  }
  const trimmed = code.trim();
  if (trimmed.length < 8) {
    return { valid: false, error: 'Owner Code कम से कम 8 अक्षरों का होना चाहिए।' };
  }
  if (!/[a-zA-Z]/.test(trimmed) || !/[0-9]/.test(trimmed)) {
    return { valid: false, error: 'Owner Code में अक्षर (A-Z) और अंक (0-9) दोनों होने चाहिए।' };
  }
  return { valid: true };
}

function deriveScryptHex(code: string, salt: string): string {
  return crypto.scryptSync(code.trim(), salt, 64).toString('hex');
}

function timingSafeMatch(aHex: string, bHex: string): boolean {
  const aBuf = Buffer.from(aHex, 'hex');
  const bBuf = Buffer.from(bHex, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function getEnvOwnerCode(): string | null {
  const val = process.env.OWNER_CODE;
  if (typeof val === 'string' && val.trim().length > 0) {
    return val.trim();
  }
  return null;
}

export function getOwnerLockStatus() {
  const db = loadDb();
  const envCode = getEnvOwnerCode();
  const now = Date.now();
  if (db.owner.lockedUntil && db.owner.lockedUntil <= now) {
    db.owner.lockedUntil = null;
    db.owner.failedAttempts = 0;
    saveDb(db);
  }
  const locked = Boolean(db.owner.lockedUntil && db.owner.lockedUntil > now);
  const lockRemainingSeconds = locked
    ? Math.ceil((db.owner.lockedUntil! - now) / 1000)
    : 0;
  return {
    configured: Boolean(envCode || db.owner.codeHash),
    envManaged: Boolean(envCode),
    locked,
    lockRemainingSeconds,
    remainingAttempts: Math.max(0, MAX_FAILED_ATTEMPTS - db.owner.failedAttempts),
  };
}

export function setupOwnerCode(code: string): { ok: boolean; error?: string } {
  const db = loadDb();
  if (getEnvOwnerCode()) {
    return { ok: false, error: 'Owner Code पहले से Server में set है।' };
  }
  if (db.owner.codeHash) {
    return { ok: false, error: 'Owner Code पहले ही बनाया जा चुका है।' };
  }
  const check = validateOwnerCodeFormat(code);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  db.owner.salt = salt;
  db.owner.codeHash = deriveScryptHex(code, salt);
  db.owner.claimedAt = Date.now();
  db.owner.failedAttempts = 0;
  db.owner.lockedUntil = null;
  saveDb(db);
  return { ok: true };
}

export function verifyOwnerCode(code: string): {
  ok: boolean;
  error?: string;
  locked?: boolean;
  lockRemainingSeconds?: number;
  remainingAttempts?: number;
} {
  const db = loadDb();
  const now = Date.now();
  if (db.owner.lockedUntil && db.owner.lockedUntil > now) {
    return {
      ok: false,
      locked: true,
      lockRemainingSeconds: Math.ceil((db.owner.lockedUntil - now) / 1000),
      remainingAttempts: 0,
      error: '5 गलत कोशिशों के कारण 15 मिनट के लिए लॉक है।',
    };
  }
  if (db.owner.lockedUntil && db.owner.lockedUntil <= now) {
    db.owner.lockedUntil = null;
    db.owner.failedAttempts = 0;
  }

  const envCode = getEnvOwnerCode();
  const candidate = typeof code === 'string' ? code.trim() : '';
  let matched = false;

  if (envCode) {
    const salt = crypto.createHash('sha256').update('env-owner-salt').digest('hex');
    matched = timingSafeMatch(deriveScryptHex(candidate, salt), deriveScryptHex(envCode, salt));
  } else if (db.owner.codeHash && db.owner.salt) {
    matched = timingSafeMatch(deriveScryptHex(candidate, db.owner.salt), db.owner.codeHash);
  } else {
    return { ok: false, error: 'पहले Owner Code set करें।' };
  }

  if (matched) {
    db.owner.failedAttempts = 0;
    db.owner.lockedUntil = null;
    saveDb(db);
    return { ok: true, locked: false, lockRemainingSeconds: 0, remainingAttempts: MAX_FAILED_ATTEMPTS };
  }

  db.owner.failedAttempts += 1;
  if (db.owner.failedAttempts >= MAX_FAILED_ATTEMPTS) {
    db.owner.lockedUntil = now + LOCK_DURATION_MS;
    saveDb(db);
    return {
      ok: false,
      locked: true,
      lockRemainingSeconds: Math.ceil(LOCK_DURATION_MS / 1000),
      remainingAttempts: 0,
      error: '5 बार गलत Code डाला गया। अब 15 मिनट बाद कोशिश करें।',
    };
  }

  saveDb(db);
  const left = MAX_FAILED_ATTEMPTS - db.owner.failedAttempts;
  return {
    ok: false,
    locked: false,
    lockRemainingSeconds: 0,
    remainingAttempts: left,
    error: `गलत Owner Code। ${left} कोशिश बाकी है।`,
  };
}

export function resolveSafeUploadPath(fileId: string): string | null {
  if (!fileId || !/^[a-zA-Z0-9._-]+$/.test(fileId)) {
    return null;
  }
  const resolved = path.resolve(UPLOADS_DIR, fileId);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return resolved;
}

export function computeStats(
  totalQuestions: number,
  responses: Record<string, OptionLetter>,
  answers: Record<string, OptionLetter>
) {
  let filledCount = 0;
  let blankCount = 0;
  let keyedCount = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;

  for (let i = 1; i <= totalQuestions; i++) {
    const key = String(i);
    const chosen = responses[key] || null;
    const right = answers[key] || null;

    if (chosen) filledCount += 1;
    else blankCount += 1;

    if (right) {
      keyedCount += 1;
      if (!chosen) skippedCount += 1;
      else if (chosen === right) correctCount += 1;
      else wrongCount += 1;
    }
  }

  return {
    totalQuestions,
    filledCount,
    blankCount,
    keyedCount,
    correctCount,
    wrongCount,
    skippedCount,
  };
}

export function recomputeAllSubmissionsForTest(testId: string): number {
  const db = loadDb();
  const test = db.tests.find((t) => t.id === testId);
  if (!test) return 0;
  let updated = 0;
  for (const sub of db.submissions) {
    if (sub.testId !== testId) continue;
    const stats = computeStats(test.questionCount, sub.responses, test.answers);
    sub.totalQuestions = stats.totalQuestions;
    sub.filledCount = stats.filledCount;
    sub.blankCount = stats.blankCount;
    sub.keyedCount = stats.keyedCount;
    sub.correctCount = stats.correctCount;
    sub.wrongCount = stats.wrongCount;
    sub.skippedCount = stats.skippedCount;
    updated += 1;
  }
  saveDb(db);
  return updated;
}

export function normalizeOptionLetter(raw: string): OptionLetter | null {
  const s = raw.trim().toUpperCase();
  if (s === 'A' || s === 'क' || s === '1') return 'A';
  if (s === 'B' || s === 'ख' || s === '2') return 'B';
  if (s === 'C' || s === 'ग' || s === '3') return 'C';
  if (s === 'D' || s === 'घ' || s === '4') return 'D';
  return null;
}

export function parseAnswerKeyText(rawText: string): Record<string, OptionLetter> {
  const result: Record<string, OptionLetter> = {};
  if (!rawText || typeof rawText !== 'string') return result;

  // Match patterns like: 1-B, 2: A, 3.(C), Q4 - ख, 5 D, 6) ग
  const regex = /(?:^|[\s,;\n|])(?:Q\.?|प्रश्न\s*)?(\d{1,3})\s*(?:[-–—:.)=]+|\s+)\s*\(?([A-Da-dकखगघ])\)?(?=$|[\s,;\n|.)])/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawText)) !== null) {
    const num = Number(match[1]);
    const letter = normalizeOptionLetter(match[2]);
    if (num >= 1 && num <= 500 && letter) {
      result[String(num)] = letter;
    }
  }
  return result;
}
