import { ArrowLeft, RefreshCw } from 'lucide-react';
import { SUBJECT_MAP, formatHindiDateTime } from '../constants/subjects';
import type { HistoryRow } from '../types';

interface HistoryScreenProps {
  rows: HistoryRow[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onBack: () => void;
  onOpenResult: (submissionId: string) => void;
}

export function HistoryScreen({
  rows,
  loading,
  error,
  onRetry,
  onBack,
  onOpenResult,
}: HistoryScreenProps) {
  return (
    <div className="min-h-screen w-full px-4 sm:px-6 pt-4 pb-12">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between gap-3 mb-6">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#3a2013] border border-[#5a3620] text-[#fff3e8] text-sm font-semibold min-h-[42px]"
          >
            <ArrowLeft className="w-4 h-4" />
            वापस
          </button>
          <h1 className="text-lg sm:text-xl font-bold text-[#fff3e8]">History</h1>
          <div className="w-16" aria-hidden="true" />
        </div>

        {error && (
          <div className="rounded-2xl bg-[#3a2013] border border-[#5a3620] p-5 text-center space-y-3 mb-4">
            <p className="text-sm text-[#fff3e8]">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl gradient-main-btn text-white text-xs font-bold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              दोबारा कोशिश करो
            </button>
          </div>
        )}

        {!loading && rows.length === 0 && !error && (
          <div className="rounded-2xl bg-[#3a2013] border border-[#5a3620] px-5 py-10 text-center">
            <p className="text-base text-[#d8b49c]">अभी कोई test submit नहीं हुआ है।</p>
          </div>
        )}

        <div className="space-y-3">
          {rows.map((row) => {
            const sub = SUBJECT_MAP[row.subject];
            return (
              <button
                key={row.submissionId}
                type="button"
                onClick={() => onOpenResult(row.submissionId)}
                className="w-full text-left rounded-2xl bg-[#3a2013] hover:bg-[#442516] border border-[#5a3620] px-4 py-4 flex items-center justify-between gap-3 transition-colors active:scale-[0.99]"
                style={{ borderLeftWidth: '5px', borderLeftColor: sub.color }}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="text-[11px] font-bold px-2 py-0.5 rounded-md"
                      style={{
                        backgroundColor: sub.color,
                        color: sub.darkTextOnColor ? '#2b1a12' : '#ffffff',
                      }}
                    >
                      {sub.englishName}
                    </span>
                    <span className="text-xs text-[#d8b49c] tabular-nums">
                      {row.totalQuestions} Qs
                    </span>
                  </div>

                  <p className="mt-1.5 text-sm sm:text-[15px] font-bold text-[#fff3e8] truncate">
                    {row.testName || `${sub.displayLabel} | LIVE TEST`}
                  </p>

                  <p className="mt-1 text-[11px] sm:text-xs text-[#d8b49c] tabular-nums">
                    {formatHindiDateTime(row.submittedAt)}
                  </p>
                </div>

                {row.hasAnyKey ? (
                  <div className="shrink-0 rounded-xl bg-[#15803d] text-white px-3.5 py-2 text-center min-w-[72px]">
                    <p className="text-base font-extrabold tabular-nums leading-none">
                      {row.correctCount}/{row.hasFullKey ? row.totalQuestions : row.keyedCount}
                    </p>
                    <p className="text-[10px] font-medium mt-1 opacity-90">
                      {row.hasFullKey ? 'स्कोर' : 'आंशिक'}
                    </p>
                  </div>
                ) : (
                  <div className="shrink-0 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#d8b49c] px-3 py-2 text-center text-xs font-semibold">
                    answer key बाकी
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
