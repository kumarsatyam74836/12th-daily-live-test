import { useState, type ChangeEvent } from 'react';
import { Loader2, Upload, X } from 'lucide-react';
import { SUBJECT_MAP } from '../constants/subjects';
import type { OptionLetter, SubjectId } from '../types';
import { apiJson } from '../utils/client';
import {
  destroyPdfDoc,
  extractPdfTextAllPages,
  fileToBase64,
  isTextClearlyReadable,
  openPdfFromFile,
  renderPdfPageToJpegBase64,
} from '../utils/pdfLoader';

interface AddAnswerKeyModalProps {
  testId: string;
  subject: SubjectId;
  testName: string;
  ownerToken: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}

const MAX_BYTES = 2 * 1024 * 1024 * 1024;

export function AddAnswerKeyModal({
  testId,
  subject,
  testName,
  ownerToken,
  onClose,
  onSaved,
}: AddAnswerKeyModalProps) {
  const sub = SUBJECT_MAP[subject];
  const [answerText, setAnswerText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] || null;
    if (!f) return;
    if (f.size > MAX_BYTES) {
      setError('File size 2 GB से ज्यादा नहीं हो सकता।');
      return;
    }
    setError(null);
    setFile(f);
  };

  const handleSave = async () => {
    if (!answerText.trim() && !file) {
      setError('Answer key file चुनें या text लिखें।');
      return;
    }

    setBusy(true);
    setError(null);
    const mergedAnswers: Record<string, OptionLetter> = {};
    const mergedNotes: Record<string, string> = {};

    try {
      if (answerText.trim()) {
        setProgress('Answer key पढ़ा जा रहा है…');
        const res = await apiJson<{
          answers: Record<string, OptionLetter>;
          solutionNotes: Record<string, string>;
        }>(
          '/api/owner/extract-answers',
          { method: 'POST', body: JSON.stringify({ text: answerText.trim() }) },
          ownerToken
        );
        Object.assign(mergedAnswers, res.answers);
        Object.assign(mergedNotes, res.solutionNotes);
      }

      if (file) {
        const lowerName = file.name.toLowerCase();
        const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf');
        const isImage = file.type.startsWith('image/');

        if (isPdf) {
          setProgress('PDF answer key खोला जा रहा है…');
          const pdf = await openPdfFromFile(file);
          const extractedText = await extractPdfTextAllPages(pdf);
          if (isTextClearlyReadable(extractedText, pdf.numPages)) {
            setProgress('Answer key निकाला जा रहा है…');
            const res = await apiJson<{
              answers: Record<string, OptionLetter>;
              solutionNotes: Record<string, string>;
            }>(
              '/api/owner/extract-answers',
              { method: 'POST', body: JSON.stringify({ text: extractedText }) },
              ownerToken
            );
            Object.assign(mergedAnswers, res.answers);
            Object.assign(mergedNotes, res.solutionNotes);
          } else {
            for (let p = 1; p <= pdf.numPages; p++) {
              setProgress(`Answer key का page ${p}/${pdf.numPages} पढ़ा जा रहा है…`);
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
              for (const [k, v] of Object.entries(res.answers)) {
                if (!mergedAnswers[k]) mergedAnswers[k] = v;
              }
              for (const [k, v] of Object.entries(res.solutionNotes)) {
                if (!mergedNotes[k]) mergedNotes[k] = v;
              }
            }
          }
          destroyPdfDoc(pdf);
        } else if (isImage) {
          setProgress('Answer photo पढ़ा जा रहा है…');
          const b64 = await fileToBase64(file);
          const res = await apiJson<{
            answers: Record<string, OptionLetter>;
            solutionNotes: Record<string, string>;
          }>(
            '/api/owner/extract-answers',
            {
              method: 'POST',
              body: JSON.stringify({ imageBase64: b64, mimeType: file.type || 'image/jpeg' }),
            },
            ownerToken
          );
          Object.assign(mergedAnswers, res.answers);
          Object.assign(mergedNotes, res.solutionNotes);
        } else {
          setProgress('Answer text file पढ़ी जा रही है…');
          const txt = await file.text();
          const res = await apiJson<{
            answers: Record<string, OptionLetter>;
            solutionNotes: Record<string, string>;
          }>(
            '/api/owner/extract-answers',
            { method: 'POST', body: JSON.stringify({ text: txt }) },
            ownerToken
          );
          Object.assign(mergedAnswers, res.answers);
          Object.assign(mergedNotes, res.solutionNotes);
        }
      }

      if (Object.keys(mergedAnswers).length === 0) {
        setError('कोई clear answer नहीं मिल सका। जैसे "1-B, 2-A, 3-C" लिखकर कोशिश करें।');
        setBusy(false);
        setProgress('');
        return;
      }

      setProgress('सभी छात्रों के स्कोर अपने आप calculate हो रहे हैं…');
      const saveRes = await apiJson<{
        addedCount: number;
        totalAnswers: number;
        totalQuestions: number;
        recomputedSubmissions: number;
      }>(
        `/api/owner/tests/${encodeURIComponent(testId)}/answer-key`,
        {
          method: 'POST',
          body: JSON.stringify({
            answers: mergedAnswers,
            solutionNotes: mergedNotes,
          }),
        },
        ownerToken
      );

      onSaved(
        `${saveRes.addedCount} नए answer जोड़े गए (${saveRes.totalAnswers}/${saveRes.totalQuestions})। ${saveRes.recomputedSubmissions} submissions के स्कोर अपडेट हो गए।`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Answer key save नहीं हो सकी।');
    } finally {
      setBusy(false);
      setProgress('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Answer Key जोड़ो"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#3a2013] border border-[#5a3620] p-5 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <span
              className="inline-block text-[11px] font-bold px-2 py-0.5 rounded-md mb-1"
              style={{
                backgroundColor: sub.color,
                color: sub.darkTextOnColor ? '#2b1a12' : '#ffffff',
              }}
            >
              {sub.englishName}
            </span>
            <h2 className="text-lg font-bold text-[#fff3e8]">
              Answer Key जोड़ो
            </h2>
            {testName && <p className="text-xs text-[#d8b49c]">{testName}</p>}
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

        <p className="text-xs text-[#d8b49c] leading-relaxed">
          पहले से मौजूद answer कभी नहीं बदलते — सिर्फ खाली answers भरे जाएंगे। Submit कर चुके सभी छात्रों के स्कोर अपने आप calculate हो जाएंगे।
        </p>

        <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-dashed border-[#5a3620] bg-[#2a1408] hover:border-[#f97316] text-sm text-[#fff3e8] cursor-pointer">
          <Upload className="w-4 h-4 text-[#f97316]" />
          <span className="truncate">
            {file ? file.name : 'PDF / Photo / TXT Answer Key चुनें (Max 2 GB)'}
          </span>
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.txt,.md,application/pdf,image/*"
            onChange={handleFile}
            className="hidden"
          />
        </label>

        <textarea
          value={answerText}
          onChange={(e) => setAnswerText(e.target.value)}
          rows={4}
          placeholder="या paste करें जैसे: 1-B, 2-A, 3-C, 4-D"
          className="w-full px-3.5 py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#fff3e8] placeholder-[#d8b49c]/50 text-sm focus:outline-none focus:border-[#f97316]"
        />

        {progress && (
          <div className="flex items-center gap-2 text-xs text-[#fde68a]">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span>{progress}</span>
          </div>
        )}

        {error && (
          <p className="text-xs text-[#fca5a5] bg-[#dc2626]/15 border border-[#dc2626]/40 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="flex-1 py-2.5 rounded-xl bg-[#2a1408] border border-[#5a3620] text-[#d8b49c] text-sm font-semibold"
          >
            रद्द करो
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={busy}
            className="flex-[2] py-2.5 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60"
            style={{
              backgroundColor: sub.color,
              color: sub.darkTextOnColor ? '#2b1a12' : '#ffffff',
            }}
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            Save करो
          </button>
        </div>
      </div>
    </div>
  );
}
