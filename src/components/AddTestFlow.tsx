import { useEffect, useState, type ChangeEvent } from 'react';
import { ArrowLeft, Check, FileText, Loader2, Upload } from 'lucide-react';
import { SUBJECTS, SUBJECT_MAP } from '../constants/subjects';
import type {
  ConvertedPreview,
  OptionLetter,
  PaperFileInfo,
  PublicQuestion,
  SubjectId,
  TestSummary,
} from '../types';
import { apiJson, clearDraft, loadDraft, saveDraft } from '../utils/client';
import {
  destroyPdfDoc,
  extractPdfTextAllPages,
  fileToBase64,
  isTextClearlyReadable,
  openPdfFromFile,
  renderPdfPageToJpegBase64,
} from '../utils/pdfLoader';

interface AddTestFlowProps {
  ownerToken: string;
  onBack: () => void;
  onTestPublished: (test: TestSummary) => void;
}

const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

interface ExtractedQuestionItem {
  number: number;
  text: string;
  options: { A: string; B: string; C: string; D: string };
  correct: OptionLetter | null;
}

export function AddTestFlow({ ownerToken, onBack, onTestPublished }: AddTestFlowProps) {
  const initialDraft = loadDraft();
  const [subject, setSubject] = useState<SubjectId | ''>(initialDraft.subject);
  const [testName, setTestName] = useState(initialDraft.testName);
  const [paperText, setPaperText] = useState(initialDraft.paperText);
  const [answerText, setAnswerText] = useState(initialDraft.answerText);

  const [paperFile, setPaperFile] = useState<File | null>(null);
  const [answerFile, setAnswerFile] = useState<File | null>(null);

  const [converting, setConverting] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [preview, setPreview] = useState<ConvertedPreview | null>(null);
  const [paperModeCount, setPaperModeCount] = useState('40');
  const [publishing, setPublishing] = useState(false);

  // Persist draft (NEVER Owner Code)
  useEffect(() => {
    saveDraft({ subject, testName, paperText, answerText });
  }, [subject, testName, paperText, answerText]);

  const activeSubjectConfig = subject ? SUBJECT_MAP[subject] : null;
  const accentColor = activeSubjectConfig?.color || '#f97316';
  const accentTextColor = activeSubjectConfig?.darkTextOnColor ? '#2b1a12' : '#ffffff';

  const handlePaperFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null;
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) {
      setError('Paper file size 2 GB से ज्यादा नहीं हो सकता।');
      return;
    }
    setError(null);
    setPaperFile(f);
  };

  const handleAnswerFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null;
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) {
      setError('Answer key file size 2 GB से ज्यादा नहीं हो सकता।');
      return;
    }
    setError(null);
    setAnswerFile(f);
  };

  const uploadSingleFile = async (file: File): Promise<PaperFileInfo> => {
    const fd = new FormData();
    fd.append('file', file);
    const res = await apiJson<{ file: PaperFileInfo }>(
      '/api/owner/upload-file',
      { method: 'POST', body: fd },
      ownerToken
    );
    return res.file;
  };

  const handleConvert = async () => {
    if (!subject) {
      setError('पहले Step 1 में कोई 1 subject चुनें।');
      return;
    }
    if (!paperFile && !paperText.trim()) {
      setError('Step 2 में Test paper upload करें या text paste करें।');
      return;
    }

    setConverting(true);
    setError(null);
    setProgressMsg('शुरू हो रहा है…');

    let uploadedPaperInfo: PaperFileInfo | null = null;
    let uploadedAnswerInfo: PaperFileInfo | null = null;
    const extractedQuestions: ExtractedQuestionItem[] = [];
    const answersMap: Record<string, OptionLetter> = {};
    const solutionNotes: Record<string, string> = {};
    const warnings: string[] = [];

    try {
      // 1. Process paper file (upload original for "Paper देखो" + extract MCQs)
      if (paperFile) {
        setProgressMsg('Paper upload हो रहा है…');
        uploadedPaperInfo = await uploadSingleFile(paperFile);

        const lowerName = paperFile.name.toLowerCase();
        const isPdf = paperFile.type === 'application/pdf' || lowerName.endsWith('.pdf');
        const isImage = paperFile.type.startsWith('image/');

        if (isPdf) {
          setProgressMsg('PDF खोला जा रहा है…');
          const pdf = await openPdfFromFile(paperFile);
          const textLayer = await extractPdfTextAllPages(pdf);
          if (isTextClearlyReadable(textLayer, pdf.numPages)) {
            setProgressMsg(`Paper का text (${pdf.numPages} page) पढ़ा जा रहा है…`);
            const res = await apiJson<{ questions: ExtractedQuestionItem[] }>(
              '/api/owner/extract-text',
              { method: 'POST', body: JSON.stringify({ subject, text: textLayer }) },
              ownerToken
            );
            extractedQuestions.push(...res.questions);
          } else {
            for (let p = 1; p <= pdf.numPages; p++) {
              setProgressMsg(`Paper का page ${p}/${pdf.numPages} पढ़ा जा रहा है…`);
              const b64 = await renderPdfPageToJpegBase64(pdf, p);
              const res = await apiJson<{ questions: ExtractedQuestionItem[] }>(
                '/api/owner/extract-page',
                {
                  method: 'POST',
                  body: JSON.stringify({
                    subject,
                    imageBase64: b64,
                    mimeType: 'image/jpeg',
                    pageNumber: p,
                    totalPages: pdf.numPages,
                  }),
                },
                ownerToken
              );
              extractedQuestions.push(...res.questions);
            }
          }
          destroyPdfDoc(pdf);
        } else if (isImage) {
          setProgressMsg('Paper photo पढ़ा जा रहा है…');
          const b64 = await fileToBase64(paperFile);
          const res = await apiJson<{ questions: ExtractedQuestionItem[] }>(
            '/api/owner/extract-page',
            {
              method: 'POST',
              body: JSON.stringify({
                subject,
                imageBase64: b64,
                mimeType: paperFile.type || 'image/jpeg',
                pageNumber: 1,
                totalPages: 1,
              }),
            },
            ownerToken
          );
          extractedQuestions.push(...res.questions);
        } else {
          setProgressMsg('Paper text file पढ़ी जा रही है…');
          const txt = await paperFile.text();
          const res = await apiJson<{ questions: ExtractedQuestionItem[] }>(
            '/api/owner/extract-text',
            { method: 'POST', body: JSON.stringify({ subject, text: txt }) },
            ownerToken
          );
          extractedQuestions.push(...res.questions);
        }
      }

      // 2. Also process pasted paper text if provided
      if (paperText.trim()) {
        setProgressMsg('Paste किया हुआ paper पढ़ा जा रहा है…');
        const res = await apiJson<{ questions: ExtractedQuestionItem[] }>(
          '/api/owner/extract-text',
          { method: 'POST', body: JSON.stringify({ subject, text: paperText.trim() }) },
          ownerToken
        );
        extractedQuestions.push(...res.questions);
      }

      // Deduplicate & sequentially number extracted questions while preserving marked answers
      const finalQuestions: PublicQuestion[] = [];
      const seenTexts = new Set<string>();
      for (const q of extractedQuestions) {
        const keyText = q.text.replace(/\s+/g, ' ').trim().toLowerCase();
        if (!keyText || seenTexts.has(keyText)) continue;
        seenTexts.add(keyText);
        const newNumber = finalQuestions.length + 1;
        finalQuestions.push({
          number: newNumber,
          text: q.text,
          options: q.options,
        });
        if (q.correct) {
          answersMap[String(newNumber)] = q.correct;
        }
      }

      // 3. Process optional answer key file
      if (answerFile) {
        setProgressMsg('Answer key upload हो रही है…');
        uploadedAnswerInfo = await uploadSingleFile(answerFile);

        const lowerName = answerFile.name.toLowerCase();
        const isPdf = answerFile.type === 'application/pdf' || lowerName.endsWith('.pdf');
        const isImage = answerFile.type.startsWith('image/');

        if (isPdf) {
          const pdf = await openPdfFromFile(answerFile);
          const textLayer = await extractPdfTextAllPages(pdf);
          if (isTextClearlyReadable(textLayer, pdf.numPages)) {
            setProgressMsg('Answer key पढ़ी जा रही है…');
            const res = await apiJson<{
              answers: Record<string, OptionLetter>;
              solutionNotes: Record<string, string>;
            }>(
              '/api/owner/extract-answers',
              { method: 'POST', body: JSON.stringify({ text: textLayer }) },
              ownerToken
            );
            Object.assign(answersMap, res.answers);
            Object.assign(solutionNotes, res.solutionNotes);
          } else {
            for (let p = 1; p <= pdf.numPages; p++) {
              setProgressMsg(`Answer key का page ${p}/${pdf.numPages} पढ़ा जा रहा है…`);
              const b64 = await renderPdfPageToJpegBase64(pdf, p);
              const res = await apiJson<{
                answers: Record<string, OptionLetter>;
                solutionNotes: Record<string, string>;
              }>(
                '/api/owner/extract-answers',
                {
                  method: 'POST',
                  body: JSON.stringify({ imageBase64: b64, mimeType: 'image/jpeg' }),
                },
                ownerToken
              );
              Object.assign(answersMap, res.answers);
              Object.assign(solutionNotes, res.solutionNotes);
            }
          }
          destroyPdfDoc(pdf);
        } else if (isImage) {
          setProgressMsg('Answer key photo पढ़ा जा रहा है…');
          const b64 = await fileToBase64(answerFile);
          const res = await apiJson<{
            answers: Record<string, OptionLetter>;
            solutionNotes: Record<string, string>;
          }>(
            '/api/owner/extract-answers',
            {
              method: 'POST',
              body: JSON.stringify({ imageBase64: b64, mimeType: answerFile.type || 'image/jpeg' }),
            },
            ownerToken
          );
          Object.assign(answersMap, res.answers);
          Object.assign(solutionNotes, res.solutionNotes);
        } else {
          setProgressMsg('Answer key text file पढ़ी जा रही है…');
          const txt = await answerFile.text();
          const res = await apiJson<{
            answers: Record<string, OptionLetter>;
            solutionNotes: Record<string, string>;
          }>(
            '/api/owner/extract-answers',
            { method: 'POST', body: JSON.stringify({ text: txt }) },
            ownerToken
          );
          Object.assign(answersMap, res.answers);
          Object.assign(solutionNotes, res.solutionNotes);
        }
      }

      // 4. Process pasted answer key text
      if (answerText.trim()) {
        setProgressMsg('Paste किए गए answers पढ़े जा रहे हैं…');
        const res = await apiJson<{
          answers: Record<string, OptionLetter>;
          solutionNotes: Record<string, string>;
        }>(
          '/api/owner/extract-answers',
          { method: 'POST', body: JSON.stringify({ text: answerText.trim() }) },
          ownerToken
        );
        Object.assign(answersMap, res.answers);
        Object.assign(solutionNotes, res.solutionNotes);
      }

      const isPaperMode = finalQuestions.length === 0;
      if (isPaperMode && !uploadedPaperInfo) {
        setError('कोई question नहीं निकल पाया। कृपया साफ text, photo या PDF upload करें।');
        setConverting(false);
        setProgressMsg('');
        return;
      }

      if (isPaperMode) {
        warnings.push(
          'Paper से questions अपने आप नहीं निकल पाए। इसलिए यह Test Paper Mode में खुलेगा — छात्र original paper देखकर OMR गोले भरेंगे।'
        );
      }

      setPreview({
        subject,
        testName: testName.trim(),
        paperMode: isPaperMode,
        questions: finalQuestions,
        answers: answersMap,
        solutionNotes,
        paperFile: uploadedPaperInfo,
        answerFile: uploadedAnswerInfo,
        warnings,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Paper convert नहीं हो पाया। दोबारा कोशिश करें।');
    } finally {
      setConverting(false);
      setProgressMsg('');
    }
  };

  const handlePublish = async () => {
    if (!preview || publishing) return;

    let count = preview.questions.length;
    if (preview.paperMode) {
      const parsed = Number(paperModeCount);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
        setError('कुल प्रश्न संख्या 1 से 500 के बीच लिखें।');
        return;
      }
      count = parsed;
    }

    setPublishing(true);
    setError(null);
    try {
      const res = await apiJson<{ test: TestSummary }>(
        '/api/owner/tests',
        {
          method: 'POST',
          body: JSON.stringify({
            subject: preview.subject,
            testName: preview.testName,
            paperMode: preview.paperMode,
            questionCount: count,
            questions: preview.questions,
            answers: preview.answers,
            solutionNotes: preview.solutionNotes,
            paperFile: preview.paperFile,
            answerFile: preview.answerFile,
          }),
        },
        ownerToken
      );
      clearDraft();
      onTestPublished(res.test);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test save नहीं हो पाया। दोबारा कोशिश करें।');
    } finally {
      setPublishing(false);
    }
  };

  // Preview Screen
  if (preview) {
    const sub = SUBJECT_MAP[preview.subject];
    const effectiveTotal = preview.paperMode
      ? Math.max(0, Math.min(500, Number(paperModeCount) || 0))
      : preview.questions.length;
    const answerCount = Object.keys(preview.answers).filter((k) => {
      const n = Number(k);
      return effectiveTotal === 0 || (n >= 1 && n <= effectiveTotal);
    }).length;

    return (
      <div className="min-h-screen w-full px-4 sm:px-6 pt-4 pb-12">
        <div className="max-w-2xl mx-auto space-y-5">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setPreview(null)}
              disabled={publishing}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#3a2013] border border-[#5a3620] text-[#fff3e8] text-sm font-semibold min-h-[42px]"
            >
              <ArrowLeft className="w-4 h-4" />
              बदलो
            </button>
            <h1 className="text-lg font-bold text-[#fff3e8]">Test Preview</h1>
            <div className="w-16" aria-hidden="true" />
          </div>

          <div
            className="rounded-2xl bg-[#3a2013] border border-[#5a3620] p-5 space-y-5"
            style={{ borderTopWidth: '5px', borderTopColor: sub.color }}
          >
            <div>
              <span
                className="inline-block text-xs font-bold px-3 py-1 rounded-lg"
                style={{
                  backgroundColor: sub.color,
                  color: sub.darkTextOnColor ? '#2b1a12' : '#ffffff',
                }}
              >
                {sub.displayLabel}
              </span>
              {preview.testName && (
                <h2 className="mt-2.5 text-xl font-bold text-[#fff3e8]">{preview.testName}</h2>
              )}
            </div>

            {preview.warnings.length > 0 && (
              <div className="rounded-xl bg-[#f59e0b]/15 border border-[#f59e0b]/40 px-4 py-3 text-xs sm:text-sm text-[#fde68a] leading-relaxed">
                {preview.warnings[0]}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-[#2a1408] border border-[#5a3620] p-4 text-center">
                <p className="text-3xl font-extrabold text-[#fff3e8] tabular-nums">
                  {preview.paperMode ? paperModeCount || '0' : preview.questions.length}
                </p>
                <p className="mt-1 text-xs sm:text-sm font-semibold text-[#d8b49c]">
                  {preview.paperMode ? 'OMR प्रश्न (Paper Mode)' : `${preview.questions.length} question मिले`}
                </p>
              </div>

              <div className="rounded-2xl bg-[#2a1408] border border-[#5a3620] p-4 text-center">
                <p className="text-3xl font-extrabold text-[#15803d] tabular-nums" style={{ color: '#4ade80' }}>
                  {answerCount}
                </p>
                <p className="mt-1 text-xs sm:text-sm font-semibold text-[#d8b49c]">
                  {answerCount} answer मिले
                </p>
              </div>
            </div>

            {preview.paperMode && (
              <div>
                <label className="block text-sm font-semibold text-[#fff3e8] mb-2">
                  कुल प्रश्न संख्या (1 से 500)
                </label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={paperModeCount}
                  onChange={(e) => setPaperModeCount(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] text-lg font-bold tabular-nums focus:outline-none focus:border-[#f97316]"
                />
              </div>
            )}

            {error && (
              <p className="text-xs text-[#fca5a5] bg-[#dc2626]/15 border border-[#dc2626]/40 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="button"
              onClick={handlePublish}
              disabled={publishing}
              className="w-full py-4 rounded-2xl text-base font-extrabold shadow-lg flex items-center justify-center gap-2 min-h-[52px] active:scale-[0.98] transition-transform disabled:opacity-60"
              style={{
                backgroundColor: sub.color,
                color: sub.darkTextOnColor ? '#2b1a12' : '#ffffff',
              }}
            >
              {publishing && <Loader2 className="w-5 h-5 animate-spin" />}
              Test तैयार करो
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen w-full px-4 sm:px-6 pt-4 pb-16">
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            disabled={converting}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#3a2013] border border-[#5a3620] text-[#fff3e8] text-sm font-semibold min-h-[42px]"
          >
            <ArrowLeft className="w-4 h-4" />
            वापस
          </button>
          <h1 className="text-lg sm:text-xl font-bold text-[#fff3e8]">नया Live Test</h1>
          <div className="w-16" aria-hidden="true" />
        </div>

        {/* Step 1: Subject Grid */}
        <section className="rounded-2xl bg-[#3a2013] border border-[#5a3620] p-4 sm:p-5">
          <h2 className="text-sm font-bold text-[#fff3e8] mb-3">
            Step 1: Subject चुनो
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {SUBJECTS.map((item) => {
              const selected = subject === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSubject(item.id)}
                  className="relative rounded-xl px-3 py-3 text-left border transition-all min-h-[60px] flex flex-col justify-center"
                  style={
                    selected
                      ? {
                          backgroundColor: item.color,
                          borderColor: item.color,
                          color: item.darkTextOnColor ? '#2b1a12' : '#ffffff',
                        }
                      : {
                          backgroundColor: '#2a1408',
                          borderColor: '#5a3620',
                          color: '#fff3e8',
                        }
                  }
                >
                  {selected && (
                    <span className="absolute top-2 right-2">
                      <Check className="w-4 h-4" strokeWidth={3} />
                    </span>
                  )}
                  <span className="text-sm font-bold leading-tight">{item.englishName}</span>
                  {item.hindiName !== item.englishName && (
                    <span className={`text-xs mt-0.5 leading-tight ${selected ? 'opacity-90' : 'text-[#d8b49c]'}`}>
                      {item.hindiName}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* Step 2: Upload Test Paper */}
        <section className="rounded-2xl bg-[#3a2013] border border-[#5a3620] p-4 sm:p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#fff3e8]">
            Step 2: Test Paper upload करो (Max 2 GB)
          </h2>

          <label className="flex items-center justify-center gap-2 px-4 py-3.5 rounded-xl border border-dashed border-[#5a3620] bg-[#2a1408] hover:border-[#f97316] text-sm text-[#fff3e8] cursor-pointer min-h-[52px]">
            {paperFile ? (
              <FileText className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
            ) : (
              <Upload className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
            )}
            <span className="truncate">
              {paperFile ? paperFile.name : 'PDF, Photo (JPG/PNG), या TXT/MD file चुनें'}
            </span>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.txt,.md,application/pdf,image/*"
              onChange={handlePaperFileChange}
              className="hidden"
            />
          </label>

          <textarea
            value={paperText}
            onChange={(e) => setPaperText(e.target.value)}
            rows={4}
            placeholder="या पूरा paper text यहाँ paste करें…"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] placeholder-[#d8b49c]/50 text-sm focus:outline-none focus:border-[#f97316]"
          />
        </section>

        {/* Step 3: Optional Answer Key */}
        <section className="rounded-2xl bg-[#3a2013] border border-[#5a3620] p-4 sm:p-5 space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold text-[#fff3e8]">
              Step 3: Answer Key / Solution (Optional)
            </h2>
            <span className="text-[11px] text-[#d8b49c]">बाद में भी जोड़ सकते हो</span>
          </div>

          <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-dashed border-[#5a3620] bg-[#2a1408] hover:border-[#f97316] text-sm text-[#fff3e8] cursor-pointer min-h-[48px]">
            <Upload className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
            <span className="truncate">
              {answerFile ? answerFile.name : 'Answer Key PDF / Photo / TXT चुनें'}
            </span>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.txt,.md,application/pdf,image/*"
              onChange={handleAnswerFileChange}
              className="hidden"
            />
          </label>

          <textarea
            value={answerText}
            onChange={(e) => setAnswerText(e.target.value)}
            rows={2}
            placeholder="या paste करें जैसे: 1-B, 2-A, 3-C"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] placeholder-[#d8b49c]/50 text-sm focus:outline-none focus:border-[#f97316]"
          />
        </section>

        {/* Step 4: Optional Test Name + Convert Button */}
        <section className="rounded-2xl bg-[#3a2013] border border-[#5a3620] p-4 sm:p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-[#fff3e8] mb-2">
              Step 4: Test का नाम (Optional)
            </h2>
            <input
              type="text"
              value={testName}
              onChange={(e) => setTestName(e.target.value)}
              maxLength={120}
              placeholder="जैसे: chapter 1-3 test"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] placeholder-[#d8b49c]/50 text-sm focus:outline-none focus:border-[#f97316]"
            />
          </div>

          {converting && (
            <div className="flex items-center gap-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] px-4 py-3 text-sm text-[#fde68a]">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{progressMsg || 'Paper पढ़ा जा रहा है…'}</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-[#dc2626]/15 border border-[#dc2626]/40 px-3.5 py-2.5 text-xs sm:text-sm text-[#fca5a5]">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={handleConvert}
            disabled={converting}
            className="w-full py-4 rounded-2xl text-base font-extrabold shadow-lg flex items-center justify-center gap-2 min-h-[52px] active:scale-[0.98] transition-transform disabled:opacity-60"
            style={{
              backgroundColor: accentColor,
              color: accentTextColor,
            }}
          >
            {converting && <Loader2 className="w-5 h-5 animate-spin" />}
            Convert करो
          </button>
        </section>
      </div>
    </div>
  );
}
