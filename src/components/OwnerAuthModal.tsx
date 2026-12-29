import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, Lock, RefreshCw, Server, X } from 'lucide-react';
import type { OwnerStatusResponse } from '../types';
import {
  apiJson,
  getConfiguredServerUrl,
  isNativeApp,
  saveConfiguredServerUrl,
} from '../utils/client';

interface OwnerAuthModalProps {
  onClose: () => void;
  onAuthenticated: (token: string) => void;
  onServerUrlSaved?: () => void;
}

export function OwnerAuthModal({
  onClose,
  onAuthenticated,
  onServerUrlSaved,
}: OwnerAuthModalProps) {
  const [status, setStatus] = useState<OwnerStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [confirmCode, setConfirmCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockSeconds, setLockSeconds] = useState(0);

  const [serverUrlInput, setServerUrlInput] = useState(() => getConfiguredServerUrl());
  const [serverUrlError, setServerUrlError] = useState<string | null>(null);
  const nativeMode = isNativeApp();

  const loadStatus = async () => {
    setLoading(true);
    setLoadError(null);
    setError(null);
    try {
      const res = await apiJson<OwnerStatusResponse>('/api/owner/status');
      setStatus(res);
      setLockSeconds(res.lockRemainingSeconds || 0);
    } catch (err) {
      setStatus(null);
      setLoadError(
        err instanceof Error ? err.message : 'Server से संपर्क नहीं हो पाया। दोबारा कोशिश करें।'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  useEffect(() => {
    if (lockSeconds <= 0) return;
    const id = window.setInterval(() => {
      setLockSeconds((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [lockSeconds]);

  const formatLock = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const handleSaveServerUrl = () => {
    const saved = saveConfiguredServerUrl(serverUrlInput);
    if (!saved.ok) {
      setServerUrlError(saved.error || 'सही URL डालें।');
      return;
    }
    setServerUrlError(null);
    onServerUrlSaved?.();
    loadStatus();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!status || submitting || lockSeconds > 0) return;

    const trimmed = code.trim();
    if (trimmed.length < 8 || !/[a-zA-Z]/.test(trimmed) || !/[0-9]/.test(trimmed)) {
      setError('Owner Code कम से कम 8 अक्षर का हो और उसमें letters व numbers दोनों हों।');
      return;
    }

    if (!status.configured && trimmed !== confirmCode.trim()) {
      setError('दोनों Owner Code एक जैसे नहीं हैं।');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const endpoint = status.configured ? '/api/owner/verify' : '/api/owner/setup';
      const res = await apiJson<{ ok: boolean; token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ code: trimmed }),
      });
      setCode('');
      setConfirmCode('');
      onAuthenticated(res.token);
    } catch (err) {
      const e2 = err as Error & { payload?: { locked?: boolean; lockRemainingSeconds?: number } };
      setError(e2.message || 'गलत Owner Code।');
      if (e2.payload?.lockRemainingSeconds) {
        setLockSeconds(e2.payload.lockRemainingSeconds);
      }
      setCode('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Owner Code Verification"
    >
      <div className="w-full max-w-sm rounded-2xl bg-[#3a2013] border border-[#5a3620] p-5 shadow-2xl">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <Lock className="w-5 h-5 text-[#f97316]" />
            <h2 className="text-lg font-bold text-[#fff3e8]">
              {status && !status.configured ? 'Owner Code सेट करो' : 'Owner Code डालो'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#d8b49c] hover:bg-black/20"
            aria-label="बंद करो"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading ? (
          <div className="py-8 flex flex-col items-center gap-2 text-[#d8b49c] text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-[#f97316]" />
            <span>जाँच हो रही है…</span>
          </div>
        ) : loadError || !status ? (
          <div className="space-y-4">
            <p className="text-xs sm:text-sm text-[#fca5a5] bg-[#dc2626]/15 border border-[#dc2626]/40 rounded-xl px-3.5 py-2.5 leading-relaxed">
              {loadError || 'Server से connect नहीं हो पाया।'}
            </p>

            {nativeMode && (
              <div className="space-y-2 rounded-xl bg-[#2a1408] border border-[#5a3620] p-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#fff3e8]">
                  <Server className="w-3.5 h-3.5 text-[#f97316]" />
                  <span>Published Server Link जोड़ें</span>
                </div>
                <input
                  type="url"
                  value={serverUrlInput}
                  onChange={(e) => setServerUrlInput(e.target.value)}
                  placeholder="https://your-published-app.run.app"
                  className="w-full px-3 py-2 rounded-lg bg-[#3a2013] border border-[#5a3620] text-[#fff3e8] placeholder-[#d8b49c]/45 text-xs focus:outline-none focus:border-[#f97316]"
                />
                {serverUrlError && (
                  <p className="text-[11px] text-[#fca5a5]">{serverUrlError}</p>
                )}
                <button
                  type="button"
                  onClick={handleSaveServerUrl}
                  className="w-full py-2.5 rounded-lg gradient-main-btn text-white text-xs font-bold"
                >
                  Server जोड़ो और आगे बढ़ो
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={loadStatus}
              className="w-full py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] text-sm font-semibold flex items-center justify-center gap-2 min-h-[44px]"
            >
              <RefreshCw className="w-4 h-4" />
              दोबारा कोशिश करो
            </button>
          </div>
        ) : lockSeconds > 0 ? (
          <div className="py-5 text-center space-y-3">
            <p className="text-sm text-[#fff3e8]">
              5 गलत कोशिशों के कारण लॉक है।
            </p>
            <p className="text-3xl font-extrabold text-[#f97316] tabular-nums">
              {formatLock(lockSeconds)}
            </p>
            <p className="text-xs text-[#d8b49c]">इतने समय बाद दोबारा कोशिश करें।</p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 w-full py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] text-sm font-semibold"
            >
              ठीक है
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-xs text-[#d8b49c] leading-relaxed">
              {!status.configured
                ? 'पहली बार के लिए कम से कम 8 अक्षर का Owner Code बनाएँ (अक्षर और अंक दोनों जरूरी)। यह सुरक्षित तरीके से hashed save होगा।'
                : 'Owner Setting खोलने के लिए अपना Owner Code डालें।'}
            </p>

            <div>
              <label className="block text-xs font-semibold text-[#d8b49c] mb-1.5">
                Owner Code
              </label>
              <input
                type="password"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                autoFocus
                placeholder="कम से कम 8 अक्षर (A-Z + 0-9)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] placeholder-[#d8b49c]/50 text-sm focus:outline-none focus:border-[#f97316]"
              />
            </div>

            {!status.configured && (
              <div>
                <label className="block text-xs font-semibold text-[#d8b49c] mb-1.5">
                  दोबारा लिखो (Confirm)
                </label>
                <input
                  type="password"
                  value={confirmCode}
                  onChange={(e) => setConfirmCode(e.target.value)}
                  autoComplete="off"
                  placeholder="वही Code फिर से लिखें"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] placeholder-[#d8b49c]/50 text-sm focus:outline-none focus:border-[#f97316]"
                />
              </div>
            )}

            {error && (
              <p className="text-xs text-[#fca5a5] bg-[#dc2626]/15 border border-[#dc2626]/40 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl gradient-main-btn text-white text-sm font-bold shadow-lg disabled:opacity-60 flex items-center justify-center gap-2 min-h-[46px]"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {!status.configured ? 'Code सेव करो और खोलो' : 'Unlock करो'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
