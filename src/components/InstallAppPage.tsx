import { useEffect, useState } from 'react';
import { ArrowLeft, Download, ExternalLink, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { apiJson } from '../utils/client';
import { AppLogo } from './AppLogo';

interface InstallAppPageProps {
  onBackHome: () => void;
}

export function InstallAppPage({ onBackHome }: InstallAppPageProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [apkUrl, setApkUrl] = useState('');

  useEffect(() => {
    apiJson<{ apkUrl: string }>('/api/app-settings')
      .then((res) => setApkUrl(res.apkUrl || ''))
      .catch(() => {});
  }, []);

  const safeApkHref =
    apkUrl && (apkUrl.startsWith('https://') || apkUrl.startsWith('http://'))
      ? apkUrl
      : '';

  return (
    <div className="min-h-screen w-full px-4 sm:px-6 py-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-md space-y-5">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#3a2013] border border-[#5a3620] text-[#fff3e8] text-sm font-semibold min-h-[42px]"
        >
          <ArrowLeft className="w-4 h-4" />
          Live Test खोलो
        </button>

        <div className="rounded-3xl bg-[#3a2013] border border-[#5a3620] p-6 sm:p-7 text-center shadow-2xl space-y-5">
          <div className="flex justify-center">
            <AppLogo size={76} />
          </div>

          <div>
            <h1 className="text-2xl font-extrabold text-[#fff3e8]">
              12th Daily Live Test
            </h1>
            <p className="font-owner-georgia gradient-owner-text text-xl font-bold mt-1">
              Satyam Kumar
            </p>
            <p className="mt-2 text-xs sm:text-sm text-[#d8b49c] leading-relaxed">
              Bihar Board Class 12 Science के रोज़ाना Live Test, OMR शीट और Result सीधे अपने मोबाइल ऐप में खोलें।
            </p>
          </div>

          <div className="space-y-3">
            {safeApkHref && (
              <a
                href={safeApkHref}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full py-3.5 px-5 rounded-2xl gradient-main-btn text-white text-base font-extrabold shadow-lg flex items-center justify-center gap-2 active:scale-[0.98] transition-transform min-h-[52px]"
              >
                <Download className="w-5 h-5" strokeWidth={2.5} />
                APK Download करो
                <ExternalLink className="w-4 h-4 opacity-90" />
              </a>
            )}

            {isInstallable && (
              <button
                type="button"
                onClick={install}
                className={`w-full py-3.5 px-5 rounded-2xl text-base font-extrabold shadow-lg flex items-center justify-center gap-2 active:scale-[0.98] transition-transform min-h-[52px] ${
                  safeApkHref
                    ? 'bg-[#2a1408] border border-[#f97316] text-[#fff3e8]'
                    : 'gradient-main-btn text-white'
                }`}
              >
                <Smartphone className="w-5 h-5" strokeWidth={2.4} />
                Chrome से App Install करो
              </button>
            )}

            {isInstalled && (
              <div className="rounded-xl bg-[#15803d]/20 border border-[#15803d]/50 px-4 py-3 text-sm font-bold text-[#86efac]">
                ✓ यह ऐप पहले से आपके फोन में install है।
              </div>
            )}
          </div>

          {!isInstalled && (
            <div className="rounded-2xl bg-[#2a1408] border border-[#5a3620] p-4 text-left space-y-2">
              <p className="text-xs font-bold text-[#fff3e8]">
                {isIOS
                  ? 'iPhone / Safari में install करने का तरीका:'
                  : 'Chrome Browser में सीधे install करने का तरीका:'}
              </p>
              {isIOS ? (
                <ol className="text-xs text-[#d8b49c] space-y-1 list-decimal list-inside leading-relaxed">
                  <li>Safari में नीचे <strong>Share</strong> बटन दबाएँ।</li>
                  <li><strong>Add to Home Screen</strong> चुनें और <strong>Add</strong> दबाएँ।</li>
                </ol>
              ) : (
                <ol className="text-xs text-[#d8b49c] space-y-1 list-decimal list-inside leading-relaxed">
                  <li>ऊपर दाईं ओर <strong>3 डॉट (⋮)</strong> दबाएँ।</li>
                  <li><strong>Install app</strong> या <strong>Add to Home screen</strong> चुनें।</li>
                  <li><strong>Install</strong> दबाते ही ऐप आपके मोबाइल में आ जाएगा।</li>
                </ol>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
