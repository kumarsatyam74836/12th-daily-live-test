import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full gradient-main-btn text-white text-xs sm:text-[13px] font-bold shadow-md shadow-[#f97316]/25 active:scale-[0.97] transition-transform whitespace-nowrap shrink-0 min-h-[34px]"
      >
        <Download className="w-3.5 h-3.5" strokeWidth={2.5} />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#3a2013] border border-[#5a3620] text-[#fff3e8] text-xs sm:text-[13px] font-semibold whitespace-nowrap shrink-0 min-h-[34px]"
        >
          <Download className="w-3.5 h-3.5 text-[#f97316]" strokeWidth={2.3} />
          Install App
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-sm rounded-2xl bg-[#3a2013] border border-[#5a3620] p-5 shadow-2xl space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#fff3e8]">
                  iPhone में App Install करो
                </h2>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-[#d8b49c] hover:bg-black/20"
                  aria-label="बंद करो"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#d8b49c] leading-relaxed">
                1. Safari में नीचे <strong>Share</strong> बटन दबाएँ।<br />
                2. फिर <strong>Add to Home Screen</strong> चुनें।
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 rounded-xl gradient-main-btn text-white text-sm font-bold"
              >
                ठीक है
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
