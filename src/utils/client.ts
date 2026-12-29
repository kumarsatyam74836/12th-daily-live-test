import type { DraftData, OptionLetter, TestSummary } from '../types';
import { handleLocalApi } from './localFallback';

const DEVICE_ID_KEY = 'dlt_device_id_v1';
const TEST_CACHE_KEY = 'dlt_tests_cache_v1';
const DRAFT_KEY = 'dlt_upload_draft_v1';
const ATTEMPT_PREFIX = 'dlt_attempt_v1_';

export function getDeviceId(): string {
  try {
    let existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,100}$/.test(existing)) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '')
        : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(DEVICE_ID_KEY, generated);
    return generated;
  } catch {
    return `mem_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function loadCachedTests(): TestSummary[] {
  try {
    const raw = localStorage.getItem(TEST_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCachedTests(tests: TestSummary[]): void {
  try {
    localStorage.setItem(TEST_CACHE_KEY, JSON.stringify(tests));
  } catch {
    // ignore storage quota failures
  }
}

export function loadDraft(): DraftData {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return { subject: '', testName: '', paperText: '', answerText: '' };
    const parsed = JSON.parse(raw) as Partial<DraftData>;
    return {
      subject: (parsed.subject as DraftData['subject']) || '',
      testName: typeof parsed.testName === 'string' ? parsed.testName : '',
      paperText: typeof parsed.paperText === 'string' ? parsed.paperText : '',
      answerText: typeof parsed.answerText === 'string' ? parsed.answerText : '',
    };
  } catch {
    return { subject: '', testName: '', paperText: '', answerText: '' };
  }
}

export function saveDraft(draft: DraftData): void {
  try {
    // NEVER store Owner Code in draft
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({
        subject: draft.subject,
        testName: draft.testName,
        paperText: draft.paperText,
        answerText: draft.answerText,
      })
    );
  } catch {
    // ignore
  }
}

export function clearDraft(): void {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

export interface InProgressAttempt {
  startedAt: number;
  responses: Record<string, OptionLetter>;
}

export function loadInProgressAttempt(testId: string): InProgressAttempt | null {
  try {
    const raw = localStorage.getItem(`${ATTEMPT_PREFIX}${testId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<InProgressAttempt>;
    if (typeof parsed.startedAt !== 'number') return null;
    return {
      startedAt: parsed.startedAt,
      responses: parsed.responses && typeof parsed.responses === 'object' ? parsed.responses : {},
    };
  } catch {
    return null;
  }
}

export function saveInProgressAttempt(testId: string, data: InProgressAttempt): void {
  try {
    localStorage.setItem(`${ATTEMPT_PREFIX}${testId}`, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export function clearInProgressAttempt(testId: string): void {
  try {
    localStorage.removeItem(`${ATTEMPT_PREFIX}${testId}`);
  } catch {
    // ignore
  }
}

const BUILD_API_BASE = (
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL || ''
).replace(/\/+$/, '');

export const DEFAULT_NATIVE_API_BASE = 'https://service-12th-daily-live-test.ai.studio';

const SERVER_URL_KEY = 'dlt_server_url_v1';

export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (typeof win.Capacitor?.isNativePlatform === 'function') {
    return win.Capacitor.isNativePlatform();
  }
  return window.location.protocol === 'capacitor:' || window.location.hostname === 'localhost' && window.location.port === '';
}

export function getConfiguredServerUrl(): string {
  if (BUILD_API_BASE) return BUILD_API_BASE;
  if (!isNativeApp()) return '';
  try {
    const saved = (localStorage.getItem(SERVER_URL_KEY) || '').trim().replace(/\/+$/, '');
    if (saved.startsWith('https://') || saved.startsWith('http://localhost')) {
      return saved;
    }
    return DEFAULT_NATIVE_API_BASE;
  } catch {
    return DEFAULT_NATIVE_API_BASE;
  }
}

export function saveConfiguredServerUrl(raw: string): { ok: boolean; error?: string; url?: string } {
  const cleaned = raw.trim().replace(/\/+$/, '');
  if (!cleaned) {
    try {
      localStorage.removeItem(SERVER_URL_KEY);
    } catch {
      // ignore
    }
    return { ok: true, url: '' };
  }
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') {
      return { ok: false, error: 'कृपया https:// से शुरू होने वाला सही Server लिंक डालें।' };
    }
    const normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, '');
    localStorage.setItem(SERVER_URL_KEY, normalized);
    return { ok: true, url: normalized };
  } catch {
    return { ok: false, error: 'सही Server URL डालें (जैसे https://your-app.run.app)।' };
  }
}

export function apiUrl(path: string): string {
  if (!path.startsWith('/')) return path;
  const base = getConfiguredServerUrl();
  return base ? `${base}${path}` : path;
}

export function isApkMissingServer(): boolean {
  return isNativeApp() && !getConfiguredServerUrl();
}

export async function apiJson<T>(
  url: string,
  options: RequestInit = {},
  ownerToken?: string | null
): Promise<T> {
  if (isApkMissingServer()) {
    return handleLocalApi<T>(url, options, ownerToken);
  }

  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>),
  };
  if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (ownerToken) {
    headers['Authorization'] = `Bearer ${ownerToken}`;
  }

  let res: Response;
  try {
    res = await fetch(apiUrl(url), { ...options, headers });
  } catch {
    throw new Error('Server से connect नहीं हो पाया। Internet या Server लिंक जाँचें।');
  }

  const contentType = res.headers.get('content-type') || '';
  let data: unknown = null;
  if (contentType.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  } else {
    try {
      const text = await res.text();
      if (text.trim().startsWith('{') || text.trim().startsWith('[')) {
        data = JSON.parse(text);
      }
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const msg =
      (data &&
      typeof data === 'object' &&
      'error' in data &&
      typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : null) || 'कुछ गलत हो गया। दोबारा कोशिश करें।';
    const err = new Error(msg) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = data;
    throw err;
  }

  if (data === null || typeof data !== 'object') {
    throw new Error('Server से सही डेटा नहीं मिला। अपना Publish किया हुआ Server लिंक जाँचें।');
  }

  return data as T;
}
