import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import type {
  GradedQuestionItem,
  HistoryRow,
  OptionLetter,
  PaperFileInfo,
  PublicQuestion,
  SubmissionResult,
  SubjectId,
  TestSummary,
} from './src/types';
import {
  UPLOADS_DIR,
  computeStats,
  getOwnerLockStatus,
  loadDb,
  normalizeOptionLetter,
  parseAnswerKeyText,
  recomputeAllSubmissionsForTest,
  resolveSafeUploadPath,
  saveDb,
  setupOwnerCode,
  verifyOwnerCode,
  type StoredSubmission,
  type StoredTest,
} from './server/store';
import {
  extractAnswersFromImage,
  extractAnswersFromText,
  extractQuestionsFromImage,
  extractQuestionsFromText,
  generateTextbookExplanations,
} from './server/gemini';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

// Basic safe headers (avoid X-Frame-Options so iframe preview works cleanly)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  const origin = req.headers.origin;
  if (
    origin &&
    (origin === 'https://localhost' ||
      origin === 'http://localhost' ||
      origin === 'capacitor://localhost')
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

// Generous limit for base64 scanned page OCR requests from authenticated owner
app.use(express.json({ limit: '16mb' }));

// In-memory owner session tokens (never stored in browser localStorage)
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const ownerSessions = new Map<string, number>();

function createOwnerToken(): string {
  const token = crypto.randomBytes(32).toString('hex');
  ownerSessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function isValidOwnerToken(token: string | null): boolean {
  if (!token) return false;
  const expiresAt = ownerSessions.get(token);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    ownerSessions.delete(token);
    return false;
  }
  return true;
}

function requireOwner(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!isValidOwnerToken(token)) {
    res.status(401).json({ error: 'पहले Owner Code डालकर verify करें।' });
    return;
  }
  next();
}

// Allowed upload types (max 2 GB)
const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'text/plain',
  'text/markdown',
]);

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const extMap: Record<string, string> = {
      'application/pdf': '.pdf',
      'image/jpeg': '.jpg',
      'image/jpg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
      'text/plain': '.txt',
      'text/markdown': '.md',
    };
    const origExt = path.extname(file.originalname || '').toLowerCase();
    const safeExt = extMap[file.mimetype] || (['.txt', '.md', '.pdf', '.jpg', '.jpeg', '.png'].includes(origExt) ? origExt : '.bin');
    cb(null, `${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage: uploadStorage,
  limits: { fileSize: MAX_FILE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ALLOWED_MIME_TYPES.has(file.mimetype) || ext === '.md' || ext === '.txt') {
      cb(null, true);
    } else {
      cb(new Error('केवल PDF, JPG, PNG, TXT या MD file ही upload कर सकते हैं।'));
    }
  },
});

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

function sanitizeDeviceId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < 8 || trimmed.length > 100 || !/^[a-zA-Z0-9_-]+$/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

function toTestSummary(t: StoredTest): TestSummary {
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

function buildSubmissionResult(test: StoredTest, sub: StoredSubmission): SubmissionResult {
  const stats = computeStats(test.questionCount, sub.responses, test.answers);
  const questions: GradedQuestionItem[] = [];
  let explanationsPending = false;

  for (let i = 1; i <= test.questionCount; i++) {
    const key = String(i);
    const q = test.questions.find((item) => item.number === i);
    const selected = sub.responses[key] || null;
    const correct = test.answers[key] || null;
    let status: GradedQuestionItem['status'] = 'pending';
    if (correct) {
      if (!selected) status = 'skipped';
      else if (selected === correct) status = 'correct';
      else status = 'wrong';
    }
    const explanation = test.paperMode ? '' : (test.explanations[key] || '');
    if (!test.paperMode && correct && q?.text?.trim() && !explanation) {
      explanationsPending = true;
    }

    questions.push({
      number: i,
      text: q?.text || '',
      options: q?.options || { A: '', B: '', C: '', D: '' },
      selected,
      correct,
      status,
      explanation,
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
    explanationsPending,
  };
}

// ---------- Public Routes ----------

app.get('/api/app-settings', (_req, res) => {
  const db = loadDb();
  res.json({ apkUrl: db.settings.apkUrl || '' });
});

app.get('/api/tests', (_req, res) => {
  const db = loadDb();
  const sorted = [...db.tests].sort((a, b) => b.createdAt - a.createdAt);
  res.json({ tests: sorted.map(toTestSummary) });
});

app.get('/api/tests/:id', (req, res) => {
  const db = loadDb();
  const test = db.tests.find((t) => t.id === req.params.id);
  if (!test) {
    res.status(404).json({ error: 'यह test नहीं मिला।' });
    return;
  }
  const deviceId = sanitizeDeviceId(req.query.deviceId);
  const existingSub = deviceId
    ? db.submissions.find((s) => s.testId === test.id && s.deviceId === deviceId)
    : undefined;

  // NEVER return answer keys, solution notes, or explanations here
  const questions: PublicQuestion[] = test.paperMode
    ? Array.from({ length: test.questionCount }, (_, idx) => ({
        number: idx + 1,
        text: '',
        options: { A: '', B: '', C: '', D: '' },
      }))
    : test.questions.map((q) => ({
        number: q.number,
        text: q.text,
        options: { A: q.options.A, B: q.options.B, C: q.options.C, D: q.options.D },
      }));

  res.json({
    ...toTestSummary(test),
    questions,
    paperFile: test.paperFile,
    alreadySubmitted: Boolean(existingSub),
    existingSubmissionId: existingSub?.submissionId ?? null,
  });
});

app.get('/api/files/:fileId', (req, res) => {
  const filePath = resolveSafeUploadPath(req.params.fileId);
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'File नहीं मिली।' });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mimeMap: Record<string, string> = {
    '.pdf': 'application/pdf',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
  };
  res.setHeader('Content-Type', mimeMap[ext] || 'application/octet-stream');
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.sendFile(filePath);
});

app.post('/api/tests/:id/submit', async (req, res) => {
  const db = loadDb();
  const test = db.tests.find((t) => t.id === req.params.id);
  if (!test) {
    res.status(404).json({ error: 'यह test नहीं मिला।' });
    return;
  }
  const deviceId = sanitizeDeviceId(req.body?.deviceId);
  if (!deviceId) {
    res.status(400).json({ error: 'Device पहचान नहीं मिल सकी। Page reload करें।' });
    return;
  }

  // Each device can submit a test only once
  const existing = db.submissions.find((s) => s.testId === test.id && s.deviceId === deviceId);
  if (existing) {
    res.json({ result: buildSubmissionResult(test, existing) });
    return;
  }

  const rawResponses = req.body?.responses;
  const responses: Record<string, OptionLetter> = {};
  if (rawResponses && typeof rawResponses === 'object') {
    for (const [k, v] of Object.entries(rawResponses)) {
      const num = Number(k);
      const letter = normalizeOptionLetter(String(v ?? ''));
      if (num >= 1 && num <= test.questionCount && letter) {
        responses[String(num)] = letter;
      }
    }
  }

  const stats = computeStats(test.questionCount, responses, test.answers);
  const sub: StoredSubmission = {
    submissionId: crypto.randomUUID(),
    testId: test.id,
    deviceId,
    submittedAt: Date.now(),
    autoSubmitted: Boolean(req.body?.autoSubmitted),
    responses,
    ...stats,
  };

  db.submissions.push(sub);
  saveDb(db);

  res.json({ result: buildSubmissionResult(test, sub) });
});

app.get('/api/history', (req, res) => {
  const deviceId = sanitizeDeviceId(req.query.deviceId);
  if (!deviceId) {
    res.json({ history: [] });
    return;
  }
  const db = loadDb();
  const rows: HistoryRow[] = db.submissions
    .filter((s) => s.deviceId === deviceId)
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
  res.json({ history: rows });
});

app.get('/api/submissions/:submissionId', (req, res) => {
  const deviceId = sanitizeDeviceId(req.query.deviceId);
  const db = loadDb();
  const sub = db.submissions.find((s) => s.submissionId === req.params.submissionId);
  if (!sub || (deviceId && sub.deviceId !== deviceId)) {
    res.status(404).json({ error: 'Result नहीं मिला।' });
    return;
  }
  const test = db.tests.find((t) => t.id === sub.testId);
  if (!test) {
    res.status(404).json({ error: 'Test डेटा नहीं मिला।' });
    return;
  }
  res.json({ result: buildSubmissionResult(test, sub) });
});

// Lazy/background generation of permanent textbook explanations ONLY after submit
const explanationInFlight = new Set<string>();

app.post('/api/submissions/:submissionId/generate-explanations', async (req, res) => {
  const deviceId = sanitizeDeviceId(req.body?.deviceId);
  const db = loadDb();
  const sub = db.submissions.find((s) => s.submissionId === req.params.submissionId);
  if (!sub || (deviceId && sub.deviceId !== deviceId)) {
    res.status(404).json({ error: 'Result नहीं मिला।' });
    return;
  }
  const test = db.tests.find((t) => t.id === sub.testId);
  if (!test) {
    res.status(404).json({ error: 'Test नहीं मिला।' });
    return;
  }
  if (test.paperMode) {
    res.json({ result: buildSubmissionResult(test, sub), skipped: true });
    return;
  }

  const missingNums: number[] = [];
  for (let i = 1; i <= test.questionCount; i++) {
    const key = String(i);
    if (test.answers[key] && !test.explanations[key]) {
      missingNums.push(i);
    }
  }

  if (missingNums.length === 0) {
    res.json({ result: buildSubmissionResult(test, sub) });
    return;
  }

  if (explanationInFlight.has(test.id)) {
    res.json({ result: buildSubmissionResult(test, sub), busy: true });
    return;
  }

  explanationInFlight.add(test.id);
  try {
    const generated = await generateTextbookExplanations(test, missingNums);
    const freshDb = loadDb();
    const freshTest = freshDb.tests.find((t) => t.id === test.id);
    if (freshTest) {
      for (const [k, v] of Object.entries(generated)) {
        if (!freshTest.explanations[k] && v) {
          freshTest.explanations[k] = v;
        }
      }
      saveDb(freshDb);
      res.json({ result: buildSubmissionResult(freshTest, sub) });
      return;
    }
    res.json({ result: buildSubmissionResult(test, sub) });
  } catch (err) {
    console.error('Explanation generation error:', err);
    res.status(502).json({
      error: 'Explanation अभी तैयार नहीं हो पाया। दोबारा कोशिश करें।',
    });
  } finally {
    explanationInFlight.delete(test.id);
  }
});

// ---------- Owner Auth Routes ----------

app.get('/api/owner/status', (req, res) => {
  const status = getOwnerLockStatus();
  const authenticated = isValidOwnerToken(extractBearerToken(req));
  res.json({ ...status, authenticated });
});

app.post('/api/owner/setup', (req, res) => {
  const code = String(req.body?.code ?? '');
  const setupRes = setupOwnerCode(code);
  if (!setupRes.ok) {
    res.status(400).json({ error: setupRes.error });
    return;
  }
  const token = createOwnerToken();
  res.json({ ok: true, token });
});

app.post('/api/owner/verify', (req, res) => {
  const code = String(req.body?.code ?? '');
  const check = verifyOwnerCode(code);
  if (!check.ok) {
    res.status(check.locked ? 429 : 401).json(check);
    return;
  }
  const token = createOwnerToken();
  res.json({ ok: true, token });
});

app.post('/api/owner/logout', (req, res) => {
  const token = extractBearerToken(req);
  if (token) ownerSessions.delete(token);
  res.json({ ok: true });
});

// ---------- Owner Protected Routes ----------

app.post('/api/owner/app-settings', requireOwner, (req, res) => {
  const raw = typeof req.body?.apkUrl === 'string' ? req.body.apkUrl.trim() : '';
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        res.status(400).json({ error: 'केवल https:// या http:// वाला valid APK लिंक डालें।' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'सही APK download लिंक डालें।' });
      return;
    }
  }
  const db = loadDb();
  db.settings.apkUrl = raw.slice(0, 500);
  saveDb(db);
  res.json({ ok: true, apkUrl: db.settings.apkUrl });
});

app.post('/api/owner/upload-file', requireOwner, (req, res) => {
  req.setTimeout(0);
  res.setTimeout(0);
  upload.single('file')(req, res, (err) => {
    if (err) {
      const msg =
        err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
          ? 'File size 2 GB से ज्यादा नहीं हो सकता।'
          : err.message || 'File upload नहीं हो सकी।';
      res.status(400).json({ error: msg });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: 'कोई file नहीं मिली।' });
      return;
    }
    const info: PaperFileInfo = {
      fileId: req.file.filename,
      originalName: req.file.originalname,
      mimeType: req.file.mimetype || 'application/octet-stream',
      size: req.file.size,
    };
    res.json({ file: info });
  });
});

app.post('/api/owner/extract-text', requireOwner, async (req, res) => {
  try {
    const subject = req.body?.subject;
    const text = String(req.body?.text ?? '').trim();
    if (!isValidSubject(subject)) {
      res.status(400).json({ error: 'सही subject चुनें।' });
      return;
    }
    if (!text) {
      res.json({ questions: [] });
      return;
    }
    const extracted = await extractQuestionsFromText(text, subject);
    res.json(extracted);
  } catch (err) {
    console.error('extract-text error:', err);
    res.status(502).json({ error: 'Paper text पढ़ने में दिक्कत आई। दोबारा कोशिश करें।' });
  }
});

app.post('/api/owner/extract-page', requireOwner, async (req, res) => {
  try {
    const subject = req.body?.subject;
    const imageBase64 = String(req.body?.imageBase64 ?? '').replace(/^data:[^;]+;base64,/, '');
    const mimeType = String(req.body?.mimeType ?? 'image/jpeg');
    const pageNumber = Number(req.body?.pageNumber || 1);
    const totalPages = Number(req.body?.totalPages || 1);
    if (!isValidSubject(subject)) {
      res.status(400).json({ error: 'सही subject चुनें।' });
      return;
    }
    if (!imageBase64) {
      res.status(400).json({ error: 'Page image नहीं मिली।' });
      return;
    }
    const extracted = await extractQuestionsFromImage(imageBase64, mimeType, subject, {
      pageNumber,
      totalPages,
    });
    res.json(extracted);
  } catch (err) {
    console.error('extract-page error:', err);
    res.status(502).json({ error: 'Paper का page पढ़ने में दिक्कत आई। दोबारा कोशिश करें।' });
  }
});

app.post('/api/owner/extract-answers', requireOwner, async (req, res) => {
  try {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    const imageBase64 =
      typeof req.body?.imageBase64 === 'string'
        ? req.body.imageBase64.replace(/^data:[^;]+;base64,/, '')
        : '';
    const mimeType = String(req.body?.mimeType ?? 'image/jpeg');

    let answers: Record<string, OptionLetter> = {};
    let solutionNotes: Record<string, string> = {};

    if (text) {
      // Deterministic fast parse first
      const quickParsed = parseAnswerKeyText(text);
      if (Object.keys(quickParsed).length > 0 && text.length < 2500 && !/[।a-zA-Z]{25,}/.test(text)) {
        answers = quickParsed;
      } else {
        const aiRes = await extractAnswersFromText(text);
        answers = { ...quickParsed, ...aiRes.answers };
        solutionNotes = aiRes.solutionNotes;
      }
    }

    if (imageBase64) {
      const imgRes = await extractAnswersFromImage(imageBase64, mimeType);
      answers = { ...imgRes.answers, ...answers };
      solutionNotes = { ...imgRes.solutionNotes, ...solutionNotes };
    }

    res.json({ answers, solutionNotes });
  } catch (err) {
    console.error('extract-answers error:', err);
    res.status(502).json({ error: 'Answer key पढ़ने में दिक्कत आई। दोबारा कोशिश करें।' });
  }
});

app.post('/api/owner/tests', requireOwner, (req, res) => {
  const subject = req.body?.subject;
  if (!isValidSubject(subject)) {
    res.status(400).json({ error: 'सही subject चुनें।' });
    return;
  }

  const testName = String(req.body?.testName ?? '').trim().slice(0, 120);
  const paperMode = Boolean(req.body?.paperMode);
  const paperFile: PaperFileInfo | null = req.body?.paperFile?.fileId
    ? {
        fileId: String(req.body.paperFile.fileId),
        originalName: String(req.body.paperFile.originalName || 'paper'),
        mimeType: String(req.body.paperFile.mimeType || 'application/pdf'),
        size: Number(req.body.paperFile.size || 0),
      }
    : null;
  const answerFile: PaperFileInfo | null = req.body?.answerFile?.fileId
    ? {
        fileId: String(req.body.answerFile.fileId),
        originalName: String(req.body.answerFile.originalName || 'answers'),
        mimeType: String(req.body.answerFile.mimeType || 'application/pdf'),
        size: Number(req.body.answerFile.size || 0),
      }
    : null;

  let questions: PublicQuestion[] = [];
  let questionCount = 0;

  if (paperMode) {
    const count = Number(req.body?.questionCount);
    if (!Number.isInteger(count) || count < 1 || count > 500) {
      res.status(400).json({ error: 'कुल प्रश्न संख्या 1 से 500 के बीच होनी चाहिए।' });
      return;
    }
    questionCount = count;
    questions = Array.from({ length: count }, (_, idx) => ({
      number: idx + 1,
      text: '',
      options: { A: '', B: '', C: '', D: '' },
    }));
  } else {
    const rawQs = Array.isArray(req.body?.questions) ? req.body.questions : [];
    if (rawQs.length === 0) {
      res.status(400).json({ error: 'कम से कम 1 question जरूरी है।' });
      return;
    }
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
  if (req.body?.answers && typeof req.body.answers === 'object') {
    for (const [k, v] of Object.entries(req.body.answers)) {
      const num = Number(k);
      const letter = normalizeOptionLetter(String(v ?? ''));
      if (num >= 1 && num <= questionCount && letter) {
        answers[String(num)] = letter;
      }
    }
  }

  const solutionNotes: Record<string, string> = {};
  if (req.body?.solutionNotes && typeof req.body.solutionNotes === 'object') {
    for (const [k, v] of Object.entries(req.body.solutionNotes)) {
      const num = Number(k);
      const note = String(v ?? '').trim();
      if (num >= 1 && num <= questionCount && note) {
        solutionNotes[String(num)] = note;
      }
    }
  }

  const newTest: StoredTest = {
    id: crypto.randomUUID(),
    subject,
    testName,
    paperMode,
    questionCount,
    questions,
    answers,
    solutionNotes,
    explanations: {},
    paperFile,
    answerFile,
    createdAt: Date.now(),
  };

  const db = loadDb();
  db.tests.unshift(newTest);
  saveDb(db);

  res.status(201).json({ test: toTestSummary(newTest) });
});

app.post('/api/owner/tests/:id/answer-key', requireOwner, async (req, res) => {
  const db = loadDb();
  const test = db.tests.find((t) => t.id === req.params.id);
  if (!test) {
    res.status(404).json({ error: 'यह test नहीं मिला।' });
    return;
  }

  const incomingAnswers = req.body?.answers;
  const incomingNotes = req.body?.solutionNotes;
  let addedCount = 0;

  // CRITICAL: An existing key can NEVER be changed — only blanks filled!
  if (incomingAnswers && typeof incomingAnswers === 'object') {
    for (const [k, v] of Object.entries(incomingAnswers)) {
      const num = Number(k);
      const letter = normalizeOptionLetter(String(v ?? ''));
      if (num >= 1 && num <= test.questionCount && letter) {
        const key = String(num);
        if (!test.answers[key]) {
          test.answers[key] = letter;
          addedCount += 1;
        }
      }
    }
  }

  if (incomingNotes && typeof incomingNotes === 'object') {
    for (const [k, v] of Object.entries(incomingNotes)) {
      const num = Number(k);
      const note = String(v ?? '').trim();
      if (num >= 1 && num <= test.questionCount && note && !test.solutionNotes[String(num)]) {
        test.solutionNotes[String(num)] = note;
      }
    }
  }

  saveDb(db);
  const recomputedSubmissions = recomputeAllSubmissionsForTest(test.id);

  res.json({
    ok: true,
    addedCount,
    totalAnswers: Object.keys(test.answers).length,
    totalQuestions: test.questionCount,
    recomputedSubmissions,
    test: toTestSummary(test),
  });
});

// Catch unknown API routes cleanly
app.all('/api/*', (_req, res) => {
  res.status(404).json({ error: 'API route नहीं मिला।' });
});

async function startServer() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    // Serve a WebSocket-free /@vite/client shim in dev mode so HMR stays disabled without console errors.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript; charset=utf-8').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const [pathname, rest] = url.split('?');
  return pathname + '?' + queryToInject + (rest ? '&' + rest : '');
}
export class ErrorOverlay {}
`);
    });
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`12th Daily Live Test server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
