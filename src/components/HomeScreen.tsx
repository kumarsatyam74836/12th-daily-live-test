import { useRef } from 'react';
import { RefreshCw } from 'lucide-react';
import { SUBJECT_MAP } from '../constants/subjects';
import type { TestSummary } from '../types';
import { AppLogo } from './AppLogo';
import { LiveClockBox } from './LiveClockBox';
import { PWAInstallButton } from './PWAInstallButton';

interface HomeScreenProps {
  tests: TestSummary[];
  loadError: string | null;
  onRetryLoad: () => void;
  onOpenHistory: () => void;
  onOpenOwnerSetting: () => void;
  onSecretTitleTap: () => void;
  onStartTest: (test: TestSummary) => void;
  isOwnerMode: boolean;
}

export function HomeScreen({
  tests,
  loadError,
  onRetryLoad,
  onOpenHistory,
  onOpenOwnerSetting,
  onSecretTitleTap,
  onStartTest,
  isOwnerMode,
}: HomeScreenProps) {
  const tapTimesRef = useRef<number[]>([]);

  const handleTitleClick = () => {
    const now = Date.now();
    const recent = tapTimesRef.current.filter((t) => now - t < 3000);
    recent.push(now);
    tapTimesRef.current = recent;
    if (recent.length >= 5) {
      tapTimesRef.current = [];
      onSecretTitleTap();
    }
  };

  return (
    <div className="min-h-screen w-full px-4 sm:px-6 lg:px-8 pt-4 pb-12">
      <div className="max-w-3xl lg:max-w-5xl mx-auto">
        {/* Top Row: Left Logo/Title + Buttons, Right Live Clock Box */}
        <header className="flex items-start justify-between gap-3 sm:gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-3">
              <AppLogo size={46} />
              <div
                onClick={handleTitleClick}
                className="select-none leading-[1.08] font-extrabold text-[#fff3e8] text-[19px] sm:text-[22px] tracking-tight"
                aria-label="12th Daily Live Test"
              >
                <span className="block">12th Daily</span>
                <span className="block">Live Test</span>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenHistory}
                className="px-4 py-1.5 rounded-full bg-[#ec4899] hover:bg-[#db2777] text-white text-xs sm:text-[13px] font-bold shadow-md shadow-[#ec4899]/25 transition-colors whitespace-nowrap shrink-0 min-h-[34px]"
              >
                History
              </button>

              <PWAInstallButton />

              {isOwnerMode && (
                <button
                  type="button"
                  onClick={onOpenOwnerSetting}
                  className="px-3.5 py-1.5 rounded-full bg-[#3a2013] hover:bg-[#4b2a19] border border-[#5a3620] text-[#fff3e8] text-xs sm:text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[34px]"
                >
                  Owner Setting
                </button>
              )}
            </div>
          </div>

          <LiveClockBox />
        </header>

        {/* Hero Heading & Owner Signature */}
        <section className="mt-8 sm:mt-10 text-center">
          <div className="inline-flex items-center gap-2.5 justify-center">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ec4899] shrink-0" aria-hidden="true" />
            <h1 className="text-[22px] sm:text-[28px] font-extrabold tracking-[0.06em] text-[#fff3e8]">
              LIVE TEST
            </h1>
          </div>

          <div className="mt-4">
            <p className="font-owner-georgia gradient-owner-text text-[34px] sm:text-[44px] font-bold leading-[1.15] px-2">
              Satyam Kumar
            </p>
          </div>
        </section>

        {/* Error state if no cache could load */}
        {loadError && tests.length === 0 && (
          <div className="mt-8 rounded-2xl bg-[#3a2013] border border-[#5a3620] p-6 text-center space-y-3">
            <p className="text-sm text-[#fff3e8]">{loadError}</p>
            <button
              type="button"
              onClick={onRetryLoad}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl gradient-main-btn text-white text-sm font-bold shadow-md active:scale-[0.98] transition-transform"
            >
              <RefreshCw className="w-4 h-4" />
              दोबारा कोशिश करो
            </button>
          </div>
        )}

        {/* Subject Test Cards */}
        <main className="mt-8">
          {tests.length === 0 && !loadError ? (
            <div className="rounded-2xl bg-[#3a2013] border border-[#5a3620] px-5 py-10 text-center">
              <p className="text-base sm:text-lg font-medium text-[#d8b49c]">
                अभी कोई Live Test नहीं है।
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {tests.map((test) => {
                const sub = SUBJECT_MAP[test.subject];
                return (
                  <button
                    key={test.id}
                    type="button"
                    onClick={() => onStartTest(test)}
                    className="w-full text-left rounded-2xl bg-[#3a2013] hover:bg-[#442516] border border-[#5a3620] px-5 py-4 transition-all active:scale-[0.99] shadow-md shadow-black/25 flex flex-col justify-between min-h-[118px]"
                    style={{
                      borderLeftWidth: '6px',
                      borderLeftColor: sub.color,
                    }}
                  >
                    <div>
                      <h2 className="text-[15px] sm:text-base font-bold text-[#fff3e8] leading-snug">
                        {sub.displayLabel} | LIVE TEST
                      </h2>
                      {test.testName && (
                        <p className="mt-1 text-xs sm:text-[13px] text-[#d8b49c] leading-snug">
                          {test.testName}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 text-sm tabular-nums">
                      <span className="text-[#d8b49c] font-medium">
                        {test.questionCount} Qs • {test.totalMarks} Marks
                      </span>
                      <span
                        className="font-bold whitespace-nowrap shrink-0"
                        style={{ color: sub.color }}
                      >
                        Start Test
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
