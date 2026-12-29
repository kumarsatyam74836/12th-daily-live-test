import { useEffect, useState } from 'react';
import { ArrowLeft, Check, KeyRound, Loader2, RefreshCw, X } from 'lucide-react';
import { OPTION_LETTERS, SUBJECT_MAP, formatHindiDateTime } from '../constants/subjects';
import type { GradedQuestionItem, OptionLetter, SubmissionResult } from '../types';
import { apiJson } from '../utils/client';
import { PaperViewer } from './PaperViewer';

interface ResultScreenProps {
  result: SubmissionResult;
  deviceId: string;
  onBackHome: () => void;
  onOpenHistory: () => void;
  onUpdateResult: (next: SubmissionResult) => void;
  onRequestAddAnswerKey: (testId: string, subject: SubmissionResult['subject'], testName: string) => void;
}

export function ResultScreen({
  result,
  deviceId,
  onBackHome,
  onOpenHistory,
  onUpdateResult,
  onRequestAddAnswerKey,
}: ResultScreenProps) {
  const sub = SUBJECT_MAP[result.subject];
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [showPaper, setShowPaper] = useState(false);

  const triggerExplanationGeneration = async () => {
    if (result.paperMode || !result.explanationsPending || generating) return;
    setGenerating(true);
    setGenError(null);
    try {
      const res = await apiJson<{ result: SubmissionResult }>(
        `/api/submissions/${encodeURIComponent(result.submissionId)}/generate-explanations`,
        {
          method: 'POST',
          body: JSON.stringify({ deviceId }),
        }
      );
      onUpdateResult(res.result);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Explanation अभी तैयार नहीं हो पाया।');
    } finally {
      setGenerating(false);
    }
  };

  useEffect(() => {
    if (result.explanationsPending && !result.paperMode) {
      triggerExplanationGeneration();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result.submissionId, result.explanationsPending, result.paperMode]);

  const correctList = result.questions.filter((q) => q.status === 'correct');
  const wrongList = result.questions.filter((q) => q.status === 'wrong');
  const skippedList = result.questions.filter((q) => q.status === 'skipped');
  const pendingList = result.questions.filter((q) => q.status === 'pending');

  const formatAnswerWords = (q: GradedQuestionItem, letter: OptionLetter | null) => {
    if (!letter) return 'खाली';
    const text = q.options[letter];
    return text ? `(${letter}) ${text}` : `(${letter})`;
  };

  const renderQuestionCard = (q: GradedQuestionItem) => {
    return (
      <div
        key={q.number}
        className="rounded-xl border border-[#e5d5c8] bg-white p-4 space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          {/* Left: Status, Question, Options */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2 mb-1.5 font-sans">
              <div className="flex items-center gap-2">
                {q.status === 'correct' && (
                  <span className="text-xs font-extrabold text-[#15803d]">✓ सही</span>
                )}
                {q.status === 'wrong' && (
                  <span className="text-xs font-extrabold text-[#dc2626]">✗ गलत</span>
                )}
                {q.status === 'skipped' && (
                  <span className="text-xs font-extrabold text-[#6b7280]">खाली</span>
                )}
                {q.status === 'pending' && (
                  <span className="text-xs font-bold text-[#78716c]">answer key बाकी</span>
                )}
              </div>
              <span className="text-xs font-bold text-[#5a3620] tabular-nums">[1]</span>
            </div>

            <p className="text-[15px] font-semibold text-[#2b1a12] leading-relaxed break-words">
              <span className="font-bold mr-1.5 tabular-nums">{q.number}.</span>
              {result.paperMode ? `प्रश्न ${q.number}` : q.text}
            </p>

            {!result.paperMode && (
              <div className="mt-2.5 space-y-1.5 text-sm leading-relaxed">
                {OPTION_LETTERS.map((letter) => {
                  const isCorrectOpt = q.correct === letter;
                  const isWrongSelected = q.selected === letter && q.correct && q.correct !== letter;
                  return (
                    <p
                      key={letter}
                      className={`flex items-start gap-1.5 break-words ${
                        isCorrectOpt
                          ? 'text-[#15803d] font-bold'
                          : isWrongSelected
                          ? 'text-[#dc2626] font-bold'
                          : 'text-[#2b1a12]'
                      }`}
                    >
                      <span className="shrink-0 w-4 inline-flex justify-center mt-0.5">
                        {isCorrectOpt && <Check className="w-4 h-4 text-[#15803d]" strokeWidth={3} />}
                        {isWrongSelected && <X className="w-4 h-4 text-[#dc2626]" strokeWidth={3} />}
                      </span>
                      <span>
                        <span className="font-semibold mr-1">({letter})</span>
                        {q.options[letter]}
                      </span>
                    </p>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right: Vertical Result OMR Bubbles */}
          <div className="shrink-0 flex flex-col items-center gap-1.5 pl-2.5 border-l border-[#eadcd0] font-sans">
            {OPTION_LETTERS.map((letter) => {
              const isCorrectOpt = q.correct === letter;
              const isWrongSelected = q.selected === letter && q.correct && q.correct !== letter;
              const isPendingSelected = !q.correct && q.selected === letter;

              let bg = '#ffffff';
              let border = '#d6c3b5';
              let textCol = '#5a3620';

              if (isCorrectOpt) {
                bg = '#15803d';
                border = '#15803d';
                textCol = '#ffffff';
              } else if (isWrongSelected) {
                bg = '#dc2626';
                border = '#dc2626';
                textCol = '#ffffff';
              } else if (isPendingSelected) {
                bg = '#1d4ed8';
                border = '#1d4ed8';
                textCol = '#ffffff';
              }

              return (
                <div
                  key={letter}
                  className="w-9 h-9 rounded-full border-2 flex items-center justify-center text-xs font-extrabold"
                  style={{ backgroundColor: bg, borderColor: border, color: textCol }}
                >
                  {isCorrectOpt ? <Check className="w-4 h-4" strokeWidth={3} /> : isWrongSelected ? <X className="w-4 h-4" strokeWidth={3} /> : letter}
                </div>
              );
            })}
          </div>
        </div>

        {/* Text Answer Summary */}
        <div className="pt-2.5 border-t border-[#efe3d8] text-xs sm:text-[13px] space-y-1 font-sans">
          <p className="text-[#4b3123]">
            <span className="font-bold">तुम्हारा answer :</span>{' '}
            <span
              className={
                q.status === 'correct'
                  ? 'text-[#15803d] font-semibold'
                  : q.status === 'wrong'
                  ? 'text-[#dc2626] font-semibold'
                  : 'text-[#5a3620]'
              }
            >
              {formatAnswerWords(q, q.selected)}
            </span>
          </p>
          {q.correct && (
            <p className="text-[#4b3123]">
              <span className="font-bold">सही answer :</span>{' '}
              <span className="text-[#15803d] font-semibold">
                {formatAnswerWords(q, q.correct)}
              </span>
            </p>
          )}
        </div>

        {/* Textbook Explanation Box (NEVER invented in Paper Mode) */}
        {!result.paperMode && q.correct && (
          <div
            className="rounded-xl p-3.5 text-xs sm:text-[13.5px] leading-relaxed font-exam-serif"
            style={{
              backgroundColor: sub.lightBg,
              border: `1px solid ${sub.lightBorder}`,
              color: '#2b1a12',
            }}
          >
            <p className="font-sans font-bold text-xs sm:text-[13px] mb-1.5" style={{ color: sub.color }}>
              समझो — ये answer कैसे हुआ :
            </p>
            {q.explanation ? (
              <p className="whitespace-pre-line">{q.explanation}</p>
            ) : generating ? (
              <p className="font-sans text-xs text-[#5a3620] inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                विस्तार से उत्तर तैयार हो रहा है…
              </p>
            ) : (
              <p className="font-sans text-xs text-[#5a3620]">
                Explanation अभी तैयार नहीं हो पाया।
              </p>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-screen w-full px-2 sm:px-4 pt-3 pb-14">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between gap-2 mb-3 px-1">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#3a2013] border border-[#5a3620] text-[#fff3e8] text-xs sm:text-sm font-semibold min-h-[38px]"
          >
            <ArrowLeft className="w-4 h-4" />
            Home
          </button>

          <button
            type="button"
            onClick={onOpenHistory}
            className="px-4 py-1.5 rounded-full bg-[#ec4899] text-white text-xs sm:text-sm font-bold min-h-[34px]"
          >
            History
          </button>
        </div>

        {/* White Result Sheet */}
        <article
          className="paper-sheet-shadow bg-white text-[#2b1a12] font-exam-serif rounded-2xl overflow-hidden"
          style={{ borderTop: `8px solid ${sub.color}` }}
        >
          <div className="px-4 sm:px-7 py-6 space-y-6">
            <header className="text-center">
              <span
                className="inline-block text-[11px] sm:text-xs font-bold px-3 py-1 rounded-md font-sans"
                style={{
                  backgroundColor: sub.color,
                  color: sub.darkTextOnColor ? '#2b1a12' : '#ffffff',
                }}
              >
                {sub.displayLabel}
              </span>

              <p className="mt-2.5 text-xs sm:text-sm font-sans font-bold text-[#15803d]">
                Test submit हो गया • History में save हो गया
              </p>

              <h1 className="mt-2 text-xl sm:text-2xl font-bold text-[#2b1a12]">
                {result.testName || `${sub.displayLabel} • LIVE TEST`}
              </h1>

              <p className="mt-1 text-xs sm:text-sm font-sans text-[#5a3620] tabular-nums">
                {formatHindiDateTime(result.submittedAt)} &nbsp;•&nbsp; {result.totalQuestions} प्रश्न / {result.totalQuestions} अंक
              </p>
            </header>

            {/* Summary Boxes */}
            {result.hasAnyKey ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-sans">
                <div className="rounded-xl bg-[#15803d]/10 border border-[#15803d]/30 p-3 text-center">
                  <p className="text-xl sm:text-2xl font-extrabold text-[#15803d] tabular-nums">
                    {result.correctCount}/{result.hasFullKey ? result.totalQuestions : result.keyedCount}
                  </p>
                  <p className="text-xs font-bold text-[#15803d] mt-0.5">तुम्हारा स्कोर</p>
                </div>

                <div className="rounded-xl bg-[#f0fdf4] border border-[#bbf7d0] p-3 text-center">
                  <p className="text-xl sm:text-2xl font-extrabold text-[#15803d] tabular-nums">
                    {result.correctCount}
                  </p>
                  <p className="text-xs font-bold text-[#15803d] mt-0.5">सही</p>
                </div>

                <div className="rounded-xl bg-[#fef2f2] border border-[#fecaca] p-3 text-center">
                  <p className="text-xl sm:text-2xl font-extrabold text-[#dc2626] tabular-nums">
                    {result.wrongCount}
                  </p>
                  <p className="text-xs font-bold text-[#dc2626] mt-0.5">Wrong / गलत</p>
                </div>

                <div className="rounded-xl bg-[#faf7f4] border border-[#e5d5c8] p-3 text-center">
                  <p className="text-xl sm:text-2xl font-extrabold text-[#5a3620] tabular-nums">
                    {result.skippedCount}
                  </p>
                  <p className="text-xs font-bold text-[#5a3620] mt-0.5">छोड़े हुए</p>
                </div>
              </div>
            ) : (
              <div className="space-y-3 font-sans">
                <div className="grid grid-cols-3 gap-2.5">
                  <div className="rounded-xl bg-[#eff6ff] border border-[#bfdbfe] p-3 text-center">
                    <p className="text-xl font-extrabold text-[#1d4ed8] tabular-nums">{result.filledCount}</p>
                    <p className="text-xs font-bold text-[#1d4ed8] mt-0.5">भरे हुए</p>
                  </div>
                  <div className="rounded-xl bg-[#faf7f4] border border-[#e5d5c8] p-3 text-center">
                    <p className="text-xl font-extrabold text-[#5a3620] tabular-nums">{result.blankCount}</p>
                    <p className="text-xs font-bold text-[#5a3620] mt-0.5">खाली</p>
                  </div>
                  <div className="rounded-xl bg-[#faf7f4] border border-[#e5d5c8] p-3 text-center">
                    <p className="text-xl font-extrabold text-[#2b1a12] tabular-nums">{result.totalQuestions}</p>
                    <p className="text-xs font-bold text-[#5a3620] mt-0.5">कुल प्रश्न</p>
                  </div>
                </div>
                <p className="text-center text-sm font-semibold text-[#5a3620]">
                  Answer key अभी बाकी है। जैसे ही answer key जुड़ेगी, स्कोर अपने आप दिख जाएगा।
                </p>
              </div>
            )}

            {/* Add Answer Key Trigger when full key isn't present */}
            {!result.hasFullKey && (
              <div className="text-center font-sans">
                <button
                  type="button"
                  onClick={() => onRequestAddAnswerKey(result.testId, result.subject, result.testName)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#3a2013] text-[#fff3e8] text-xs sm:text-sm font-bold shadow-sm hover:bg-[#4c2b1a]"
                >
                  <KeyRound className="w-4 h-4" />
                  Answer Key जोड़ो
                </button>
              </div>
            )}

            {/* Optional Paper Toggle */}
            {result.hasPaperFile && result.paperFile && (
              <div className="font-sans">
                <button
                  type="button"
                  onClick={() => setShowPaper((v) => !v)}
                  className="px-4 py-2 rounded-xl border border-[#e5d5c8] bg-[#faf7f4] text-xs font-bold text-[#2b1a12]"
                >
                  {showPaper ? 'Paper छिपाओ' : 'Original Paper देखो'}
                </button>
                {showPaper && (
                  <div className="mt-3">
                    <PaperViewer paperFile={result.paperFile} onClose={() => setShowPaper(false)} />
                  </div>
                )}
              </div>
            )}

            {/* Retry button if explanation generation failed */}
            {genError && (
              <div className="rounded-xl bg-[#fef2f2] border border-[#fecaca] p-3 flex items-center justify-between gap-2 font-sans text-xs text-[#dc2626]">
                <span>{genError}</span>
                <button
                  type="button"
                  onClick={triggerExplanationGeneration}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#dc2626] text-white font-bold shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              </div>
            )}

            {/* 3 Separate Groups */}
            {result.hasAnyKey ? (
              <div className="space-y-7">
                <section className="space-y-3">
                  <h2 className="font-sans text-base font-extrabold text-[#15803d] pb-1.5 border-b-2 border-[#15803d]/30 tabular-nums">
                    सही वाले प्रश्न ({correctList.length})
                  </h2>
                  {correctList.length === 0 ? (
                    <p className="text-sm text-[#6b7280] font-sans">कोई प्रश्न नहीं।</p>
                  ) : (
                    <div className="space-y-3">{correctList.map(renderQuestionCard)}</div>
                  )}
                </section>

                <section className="space-y-3">
                  <h2 className="font-sans text-base font-extrabold text-[#dc2626] pb-1.5 border-b-2 border-[#dc2626]/30 tabular-nums">
                    Wrong / गलत वाले प्रश्न ({wrongList.length})
                  </h2>
                  {wrongList.length === 0 ? (
                    <p className="text-sm text-[#6b7280] font-sans">कोई प्रश्न नहीं।</p>
                  ) : (
                    <div className="space-y-3">{wrongList.map(renderQuestionCard)}</div>
                  )}
                </section>

                <section className="space-y-3">
                  <h2 className="font-sans text-base font-extrabold text-[#5a3620] pb-1.5 border-b-2 border-[#e5d5c8] tabular-nums">
                    छोड़े हुए प्रश्न ({skippedList.length})
                  </h2>
                  {skippedList.length === 0 ? (
                    <p className="text-sm text-[#6b7280] font-sans">कोई प्रश्न नहीं।</p>
                  ) : (
                    <div className="space-y-3">{skippedList.map(renderQuestionCard)}</div>
                  )}
                </section>

                {pendingList.length > 0 && (
                  <section className="space-y-3">
                    <h2 className="font-sans text-base font-extrabold text-[#78716c] pb-1.5 border-b-2 border-[#e5d5c8] tabular-nums">
                      Answer key बाकी ({pendingList.length})
                    </h2>
                    <div className="space-y-3">{pendingList.map(renderQuestionCard)}</div>
                  </section>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {pendingList.map(renderQuestionCard)}
              </div>
            )}
          </div>
        </article>
      </div>
    </div>
  );
}
