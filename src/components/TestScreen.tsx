import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileText, Loader2 } from 'lucide-react';
import {
  EXAM_DURATION_SECONDS,
  OPTION_LETTERS,
  SUBJECT_MAP,
  formatCountdown,
} from '../constants/subjects';
import type { OptionLetter, TestDetailPublic } from '../types';
import {
  clearInProgressAttempt,
  loadInProgressAttempt,
  saveInProgressAttempt,
} from '../utils/client';
import { PaperViewer } from './PaperViewer';

interface TestScreenProps {
  test: TestDetailPublic;
  onBack: () => void;
  onSubmit: (responses: Record<string, OptionLetter>, autoSubmitted: boolean) => Promise<void>;
}

export function TestScreen({ test, onBack, onSubmit }: TestScreenProps) {
  const sub = SUBJECT_MAP[test.subject];

  // Restore timer & in-progress selections if refreshed mid-test
  const savedRef = useRef(loadInProgressAttempt(test.id));
  const startedAtRef = useRef(savedRef.current?.startedAt ?? Date.now());
  const [responses, setResponses] = useState<Record<string, OptionLetter>>(
    savedRef.current?.responses ?? {}
  );
  const [remainingSeconds, setRemainingSeconds] = useState(() => {
    const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
    return Math.max(0, EXAM_DURATION_SECONDS - elapsed);
  });

  const [showPaper, setShowPaper] = useState(test.paperMode);
  const [submitting, setSubmitting] = useState(false);
  const [confirmBlankOpen, setConfirmBlankOpen] = useState(false);
  const [confirmBackOpen, setConfirmBackOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const autoSubmittedRef = useRef(false);

  // Persist responses & timer locally until submitted
  useEffect(() => {
    saveInProgressAttempt(test.id, {
      startedAt: startedAtRef.current,
      responses,
    });
  }, [test.id, responses]);

  const executeSubmit = useCallback(
    async (isAuto: boolean) => {
      if (submitting) return;
      setSubmitting(true);
      setSubmitError(null);
      try {
        await onSubmit(responses, isAuto);
        clearInProgressAttempt(test.id);
      } catch (err) {
        setSubmitError(err instanceof Error ? err.message : 'Submit नहीं हो पाया। दोबारा कोशिश करें।');
        setSubmitting(false);
        autoSubmittedRef.current = false;
      }
    },
    [onSubmit, responses, submitting, test.id]
  );

  // Countdown ticking every second
  useEffect(() => {
    const id = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
      const next = Math.max(0, EXAM_DURATION_SECONDS - elapsed);
      setRemainingSeconds(next);
      if (next === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        window.clearInterval(id);
        executeSubmit(true);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [executeSubmit]);

  const toggleBubble = (qNum: number, letter: OptionLetter) => {
    const key = String(qNum);
    setResponses((prev) => {
      if (prev[key] === letter) {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: letter };
    });
  };

  const filledCount = Object.keys(responses).length;
  const blankCount = Math.max(0, test.questionCount - filledCount);
  const isDangerTime = remainingSeconds <= 60;

  const handleSubmitButton = () => {
    if (blankCount > 0) {
      setConfirmBlankOpen(true);
    } else {
      executeSubmit(false);
    }
  };

  const handleBackButton = () => {
    if (filledCount > 0) {
      setConfirmBackOpen(true);
    } else {
      clearInProgressAttempt(test.id);
      onBack();
    }
  };

  return (
    <div className="min-h-screen w-full px-2 sm:px-4 pt-3 pb-24">
      <div className="max-w-3xl mx-auto">
        {/* Compact Top Controls */}
        <div className="flex items-center justify-between gap-2 mb-3 px-1">
          <button
            type="button"
            onClick={handleBackButton}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#3a2013] border border-[#5a3620] text-[#fff3e8] text-xs sm:text-sm font-semibold min-h-[38px]"
          >
            <ArrowLeft className="w-4 h-4" />
            वापस
          </button>

          {test.hasPaperFile && test.paperFile && (
            <button
              type="button"
              onClick={() => setShowPaper((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-bold min-h-[38px] border transition-colors"
              style={
                showPaper
                  ? {
                      backgroundColor: sub.color,
                      borderColor: sub.color,
                      color: sub.darkTextOnColor ? '#2b1a12' : '#ffffff',
                    }
                  : {
                      backgroundColor: '#3a2013',
                      borderColor: '#5a3620',
                      color: '#fff3e8',
                    }
              }
            >
              <FileText className="w-4 h-4" />
              {showPaper ? 'Paper छिपाओ' : 'Paper देखो'}
            </button>
          )}
        </div>

        {/* Printed White Exam Paper Sheet */}
        <article
          className="paper-sheet-shadow bg-white text-[#2b1a12] font-exam-serif rounded-2xl overflow-hidden"
          style={{ borderTop: `8px solid ${sub.color}` }}
        >
          <div className="px-4 sm:px-7 py-6">
            {/* Paper Header */}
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

              <h1 className="mt-3 text-xl sm:text-2xl font-bold text-[#2b1a12] leading-snug">
                {test.testName || `${sub.displayLabel} • LIVE TEST`}
              </h1>

              <p className="mt-1 text-sm sm:text-base font-semibold text-[#4b3123]">
                वस्तुनिष्ठ प्रश्न (Objective)
              </p>

              <div className="mt-4 py-2 border-y-2 border-[#2b1a12]/80 text-xs sm:text-sm font-semibold text-[#2b1a12] tabular-nums">
                समय : 1 घंटा 30 मिनट &nbsp;|&nbsp; कुल प्रश्न : {test.questionCount} &nbsp;|&nbsp; पूर्णांक : {test.totalMarks}
              </div>

              <p className="mt-3 text-xs sm:text-[13px] text-[#4b3123] leading-relaxed">
                निर्देश : प्रत्येक प्रश्न का सही उत्तर चुनकर दाईं ओर दिए गए OMR गोले को भरें। प्रत्येक प्रश्न 1 अंक का है।
              </p>
            </header>

            {submitError && (
              <div className="mt-4 rounded-xl bg-[#dc2626]/10 border border-[#dc2626] px-4 py-2.5 text-xs sm:text-sm text-[#dc2626] font-sans">
                {submitError}
              </div>
            )}

            {/* Lazy-loaded original uploaded paper */}
            {showPaper && test.paperFile && (
              <div className="mt-5 font-sans">
                <PaperViewer
                  paperFile={test.paperFile}
                  onClose={() => setShowPaper(false)}
                />
              </div>
            )}

            {/* Question List + Right Vertical OMR Bubble Column */}
            <div className="mt-6 divide-y divide-[#e6d7cb]">
              {test.questions.map((q) => {
                const chosen = responses[String(q.number)] || null;
                return (
                  <div
                    key={q.number}
                    className="py-4 sm:py-5 flex items-start justify-between gap-3 sm:gap-5"
                  >
                    {/* Left: Question & Options */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[15px] sm:text-base font-semibold leading-relaxed text-[#2b1a12] break-words">
                          <span className="font-bold mr-1.5 tabular-nums">{q.number}.</span>
                          {test.paperMode ? `प्रश्न ${q.number}` : q.text}
                        </p>
                        <span className="text-xs font-bold text-[#5a3620] shrink-0 tabular-nums mt-1">
                          [1]
                        </span>
                      </div>

                      {!test.paperMode && (
                        <div className="mt-2.5 pl-4 sm:pl-6 space-y-1.5 text-[14px] sm:text-[15px] text-[#2b1a12] leading-relaxed">
                          {OPTION_LETTERS.map((letter) => (
                            <p
                              key={letter}
                              className={`break-words ${chosen === letter ? 'font-bold text-[#1d4ed8]' : ''}`}
                            >
                              <span className="font-semibold mr-1.5">({letter})</span>
                              {q.options[letter]}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Right: Vertical 4-Bubble OMR Column */}
                    <div
                      className="shrink-0 flex flex-col items-center gap-2 pt-0.5 pl-2.5 border-l border-[#eadcd0] font-sans"
                      aria-label={`OMR for question ${q.number}`}
                    >
                      {OPTION_LETTERS.map((letter) => {
                        const isSelected = chosen === letter;
                        return (
                          <button
                            key={letter}
                            type="button"
                            onClick={() => toggleBubble(q.number, letter)}
                            aria-label={`Question ${q.number} option ${letter}`}
                            aria-pressed={isSelected}
                            className="w-10 h-10 sm:w-11 sm:h-11 rounded-full flex items-center justify-center text-sm font-extrabold transition-all active:scale-90 border-2 select-none"
                            style={
                              isSelected
                                ? {
                                    backgroundColor: '#1d4ed8',
                                    borderColor: '#1d4ed8',
                                    color: '#ffffff',
                                    boxShadow: 'inset 0 0 0 2px rgba(255,255,255,0.22)',
                                  }
                                : {
                                    backgroundColor: '#ffffff',
                                    borderColor: sub.color,
                                    color: '#2b1a12',
                                  }
                            }
                          >
                            {letter}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </article>
      </div>

      {/* Compact Fixed Bottom Bar (<= 15% mobile height) */}
      <div className="fixed bottom-0 left-0 right-0 z-40 bg-[#2a1408]/95 backdrop-blur-md border-t border-[#5a3620] px-3 sm:px-6 pt-2.5 pb-safe">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-2 sm:gap-4">
          <div className="min-w-0">
            <p
              className={`text-base sm:text-lg font-extrabold tabular-nums leading-none ${
                isDangerTime ? 'text-[#ef4444]' : 'text-[#fff3e8]'
              }`}
            >
              {formatCountdown(remainingSeconds)}
            </p>
            <p className="text-[11px] sm:text-xs font-semibold text-[#d8b49c] mt-1 tabular-nums leading-none">
              {filledCount}/{test.questionCount} भरे
            </p>
          </div>

          <button
            type="button"
            onClick={handleSubmitButton}
            disabled={submitting}
            className="px-5 sm:px-7 py-2.5 rounded-xl text-sm sm:text-base font-extrabold shadow-lg flex items-center justify-center gap-2 min-h-[44px] active:scale-[0.98] transition-transform disabled:opacity-60 whitespace-nowrap shrink-0"
            style={{
              backgroundColor: sub.color,
              color: sub.darkTextOnColor ? '#2b1a12' : '#ffffff',
            }}
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Submit करो
          </button>
        </div>
      </div>

      {/* Confirm Blank Submit Modal */}
      {confirmBlankOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#3a2013] border border-[#5a3620] p-5 shadow-2xl space-y-4">
            <p className="text-base font-bold text-[#fff3e8] leading-relaxed">
              {blankCount} प्रश्न खाली हैं — फिर भी submit कर दूँ?
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmBlankOpen(false)}
                className="flex-1 py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#d8b49c] text-sm font-semibold min-h-[44px]"
              >
                रुको
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmBlankOpen(false);
                  executeSubmit(false);
                }}
                className="flex-1 py-2.5 rounded-xl text-sm font-extrabold min-h-[44px]"
                style={{
                  backgroundColor: sub.color,
                  color: sub.darkTextOnColor ? '#2b1a12' : '#ffffff',
                }}
              >
                Submit करो
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Back Mid-Test Modal */}
      {confirmBackOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-2xl bg-[#3a2013] border border-[#5a3620] p-5 shadow-2xl space-y-4">
            <p className="text-base font-bold text-[#fff3e8] leading-relaxed">
              भरे हुए answers save नहीं होंगे। क्या आप वापस जाना चाहते हैं?
            </p>
            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmBackOpen(false)}
                className="flex-1 py-2.5 rounded-xl gradient-main-btn text-white text-sm font-bold min-h-[44px]"
              >
                Test जारी रखो
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmBackOpen(false);
                  clearInProgressAttempt(test.id);
                  onBack();
                }}
                className="flex-1 py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fca5a5] text-sm font-semibold min-h-[44px]"
              >
                वापस जाओ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
