import { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, KeyRound, Link2, Loader2, Plus, Server } from 'lucide-react';
import { SUBJECT_MAP } from '../constants/subjects';
import type { TestSummary } from '../types';
import {
  apiJson,
  getConfiguredServerUrl,
  isNativeApp,
  saveConfiguredServerUrl,
} from '../utils/client';

interface OwnerPanelProps {
  tests: TestSummary[];
  ownerToken: string;
  onBack: () => void;
  onAddNewTest: () => void;
  onAddAnswerKey: (test: TestSummary) => void;
  onLogoutOwner: () => void;
  onServerUrlChanged?: () => void;
}

export function OwnerPanel({
  tests,
  ownerToken,
  onBack,
  onAddNewTest,
  onAddAnswerKey,
  onLogoutOwner,
  onServerUrlChanged,
}: OwnerPanelProps) {
  const missingKeyTests = tests.filter((t) => t.answerCount < t.questionCount);
  const nativeMode = isNativeApp();

  const [apkUrl, setApkUrl] = useState('');
  const [savingApk, setSavingApk] = useState(false);
  const [apkSavedMsg, setApkSavedMsg] = useState<string | null>(null);
  const [apkError, setApkError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [serverUrlInput, setServerUrlInput] = useState(() => getConfiguredServerUrl());
  const [serverSavedMsg, setServerSavedMsg] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const installLink = `${window.location.origin}/install`;

  useEffect(() => {
    apiJson<{ apkUrl: string }>('/api/app-settings')
      .then((res) => setApkUrl(res.apkUrl || ''))
      .catch(() => {});
  }, []);

  const handleCopyInstallLink = async () => {
    try {
      await navigator.clipboard.writeText(installLink);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleSaveApkUrl = async () => {
    setSavingApk(true);
    setApkSavedMsg(null);
    setApkError(null);
    try {
      const res = await apiJson<{ apkUrl: string }>(
        '/api/owner/app-settings',
        {
          method: 'POST',
          body: JSON.stringify({ apkUrl: apkUrl.trim() }),
        },
        ownerToken
      );
      setApkUrl(res.apkUrl);
      setApkSavedMsg(res.apkUrl ? 'APK लिंक save हो गया!' : 'APK लिंक हटा दिया गया।');
    } catch (err) {
      setApkError(err instanceof Error ? err.message : 'APK लिंक save नहीं हो पाया।');
    } finally {
      setSavingApk(false);
    }
  };

  const handleSaveServerUrl = () => {
    setServerSavedMsg(null);
    setServerError(null);
    const saved = saveConfiguredServerUrl(serverUrlInput);
    if (!saved.ok) {
      setServerError(saved.error || 'सही Server URL डालें।');
      return;
    }
    setServerSavedMsg(
      saved.url
        ? 'Shared Server Link जुड़ गया! अब दोबारा Owner Code से खोलें।'
        : 'Server लिंक हटा दिया गया। अब फोन के अंदर offline mode चालू है।'
    );
    window.setTimeout(() => {
      onServerUrlChanged?.();
    }, 600);
  };

  return (
    <div className="min-h-screen w-full px-4 sm:px-6 pt-4 pb-12">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-between gap-3 mb-6">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#3a2013] border border-[#5a3620] text-[#fff3e8] text-sm font-semibold min-h-[42px]"
          >
            <ArrowLeft className="w-4 h-4" />
            वापस
          </button>

          <h1 className="text-lg sm:text-xl font-bold text-[#fff3e8]">Owner Setting</h1>

          <button
            type="button"
            onClick={onLogoutOwner}
            className="text-xs font-semibold text-[#d8b49c] hover:text-[#fff3e8] px-2 py-2"
          >
            लॉक करो
          </button>
        </div>

        <div className="rounded-2xl bg-[#3a2013] border border-[#5a3620] p-5 sm:p-6 text-center">
          <button
            type="button"
            onClick={onAddNewTest}
            className="w-full py-4 px-5 rounded-2xl gradient-main-btn text-white text-base sm:text-lg font-extrabold shadow-lg shadow-[#f97316]/25 flex items-center justify-center gap-2 active:scale-[0.98] transition-transform min-h-[56px]"
          >
            <Plus className="w-5 h-5" strokeWidth={2.8} />
            नया Live Test Add करो
          </button>

          <p className="mt-3 text-xs sm:text-[13px] text-[#d8b49c] leading-relaxed">
            बस PDF और answer upload करो, सब कुछ अपने आप convert हो जाएगा।
          </p>
        </div>

        {/* Shareable Chrome Install & APK Link Card */}
        <div className="mt-6 rounded-2xl bg-[#3a2013] border border-[#5a3620] p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#fff3e8]">
            <Link2 className="w-4 h-4 text-[#f97316]" />
            <span>App Install / APK लिंक</span>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={installLink}
              className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#d8b49c] text-xs"
            />
            <button
              type="button"
              onClick={handleCopyInstallLink}
              className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ec4899] text-white text-xs font-bold min-h-[38px]"
            >
              {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedLink ? 'Copy हुआ' : 'Copy'}
            </button>
          </div>

          <div className="pt-2 border-t border-[#5a3620]/70 space-y-2">
            <label className="block text-xs font-semibold text-[#d8b49c]">
              GitHub Release APK Download लिंक (Optional)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={apkUrl}
                onChange={(e) => setApkUrl(e.target.value)}
                placeholder="https://github.com/.../12th-Daily-Live-Test.apk"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] placeholder-[#d8b49c]/45 text-xs focus:outline-none focus:border-[#f97316]"
              />
              <button
                type="button"
                onClick={handleSaveApkUrl}
                disabled={savingApk}
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl gradient-main-btn text-white text-xs font-bold min-h-[38px] disabled:opacity-60"
              >
                {savingApk && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save
              </button>
            </div>
            {apkSavedMsg && <p className="text-xs text-[#86efac]">{apkSavedMsg}</p>}
            {apkError && <p className="text-xs text-[#fca5a5]">{apkError}</p>}
          </div>
        </div>

        {/* Optional Shared Server Link for Native APK */}
        {nativeMode && (
          <div className="mt-6 rounded-2xl bg-[#3a2013] border border-[#5a3620] p-4 sm:p-5 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-[#fff3e8]">
              <Server className="w-4 h-4 text-[#f97316]" />
              <span>Shared Server Link (Optional)</span>
            </div>
            <p className="text-xs text-[#d8b49c] leading-relaxed">
              {getConfiguredServerUrl()
                ? 'यह APK अभी Shared Server से जुड़ा है। लिंक हटाने के लिए बॉक्स खाली करके Save दबाएँ।'
                : 'अभी यह APK सीधे इसी फोन में चल रहा है। सभी छात्रों के फोन में एक साथ Live Test और AI PDF पढ़ने के लिए Publish किया हुआ https:// लिंक यहाँ डालें।'}
            </p>
            <div className="flex items-center gap-2">
              <input
                type="url"
                value={serverUrlInput}
                onChange={(e) => setServerUrlInput(e.target.value)}
                placeholder="https://your-published-app.run.app"
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] placeholder-[#d8b49c]/45 text-xs focus:outline-none focus:border-[#f97316]"
              />
              <button
                type="button"
                onClick={handleSaveServerUrl}
                className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl gradient-main-btn text-white text-xs font-bold min-h-[38px]"
              >
                Save
              </button>
            </div>
            {serverSavedMsg && <p className="text-xs text-[#86efac]">{serverSavedMsg}</p>}
            {serverError && <p className="text-xs text-[#fca5a5]">{serverError}</p>}
          </div>
        )}

        {missingKeyTests.length > 0 && (
          <div className="mt-7 space-y-3">
            <h2 className="text-sm font-bold text-[#d8b49c]">
              Answer key बाकी वाले Tests ({missingKeyTests.length})
            </h2>
            {missingKeyTests.map((t) => {
              const sub = SUBJECT_MAP[t.subject];
              return (
                <div
                  key={t.id}
                  className="rounded-2xl bg-[#3a2013] border border-[#5a3620] px-4 py-3.5 flex items-center justify-between gap-3"
                  style={{ borderLeftWidth: '5px', borderLeftColor: sub.color }}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#fff3e8] truncate">
                      {sub.displayLabel}
                      {t.testName ? ` • ${t.testName}` : ''}
                    </p>
                    <p className="text-xs text-[#d8b49c] mt-0.5 tabular-nums">
                      {t.answerCount}/{t.questionCount} answer मिले हैं
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddAnswerKey(t)}
                    className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-white min-h-[38px]"
                    style={{ backgroundColor: sub.color }}
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    Key जोड़ो
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
