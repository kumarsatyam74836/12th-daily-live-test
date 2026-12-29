import { GoogleGenAI } from '@google/genai';
import type { OptionLetter, PublicQuestion, SubjectId } from '../src/types';
import { SUBJECT_MAP } from '../src/constants/subjects';
import type { StoredTest } from './store';

const MODEL_NAME = 'gemini-helium';

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Server में AI service तैयार नहीं है। कृपया बाद में कोशिश करें।');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function safeJsonParse<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  let cleaned = text.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

export interface RawExtractedQuestion {
  number?: number;
  text: string;
  options: { A: string; B: string; C: string; D: string };
  correct?: string | null;
}

export interface ExtractionResult {
  questions: Array<{
    number: number;
    text: string;
    options: { A: string; B: string; C: string; D: string };
    correct: OptionLetter | null;
  }>;
}

const QUESTIONS_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          number: { type: 'integer', description: 'Question number written on the paper' },
          text: { type: 'string', description: 'Exact question text preserving Hindi Devanagari wording' },
          optionA: { type: 'string', description: 'Option A or क text exactly as written' },
          optionB: { type: 'string', description: 'Option B or ख text exactly as written' },
          optionC: { type: 'string', description: 'Option C or ग text exactly as written' },
          optionD: { type: 'string', description: 'Option D or घ text exactly as written' },
          markedCorrect: {
            type: 'string',
            description: 'If the paper itself visibly marks/ticks/bolds the correct answer, put A, B, C, or D; otherwise empty string',
          },
        },
        required: ['number', 'text', 'optionA', 'optionB', 'optionC', 'optionD', 'markedCorrect'],
      },
    },
  },
  required: ['questions'],
};

const ANSWERS_SCHEMA = {
  type: 'object',
  properties: {
    answers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          number: { type: 'integer' },
          correct: { type: 'string', description: 'A, B, C, or D only' },
          solutionNote: { type: 'string', description: 'Solution explanation text if visibly written, else empty string' },
        },
        required: ['number', 'correct', 'solutionNote'],
      },
    },
  },
  required: ['answers'],
};

function sanitizeLetter(val: string | undefined | null): OptionLetter | null {
  if (!val) return null;
  const v = val.trim().toUpperCase();
  if (v === 'A' || v === 'क') return 'A';
  if (v === 'B' || v === 'ख') return 'B';
  if (v === 'C' || v === 'ग') return 'C';
  if (v === 'D' || v === 'घ') return 'D';
  return null;
}

function normalizeExtractedArray(raw: unknown): ExtractionResult['questions'] {
  if (!raw || typeof raw !== 'object') return [];
  const arr = (raw as { questions?: unknown[] }).questions;
  if (!Array.isArray(arr)) return [];
  const out: ExtractionResult['questions'] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const text = String(obj.text ?? '').trim();
    const optionA = String(obj.optionA ?? '').trim();
    const optionB = String(obj.optionB ?? '').trim();
    const optionC = String(obj.optionC ?? '').trim();
    const optionD = String(obj.optionD ?? '').trim();
    const number = Number(obj.number);
    // Never accept fabricated/empty questions
    if (!text || (!optionA && !optionB && !optionC && !optionD)) continue;
    out.push({
      number: Number.isFinite(number) && number >= 1 && number <= 500 ? number : out.length + 1,
      text,
      options: { A: optionA, B: optionB, C: optionC, D: optionD },
      correct: sanitizeLetter(String(obj.markedCorrect ?? '')),
    });
  }
  return out;
}

const QUESTION_SYSTEM_INSTRUCTION = `You are a careful exam-paper extractor for Bihar Board Class 12 Science objective (MCQ) papers.
Rules:
1. Extract EVERY objective (multiple-choice) question present in the input in exact order.
2. Preserve exact wording including Hindi (Devanagari) script, formulas, units, and Latin digits (0-9).
3. If options are labelled क, ख, ग, घ (or a, b, c, d), map them strictly to optionA, optionB, optionC, optionD.
4. Keep numbers in Latin digits (1, 2, 3...) where appropriate.
5. If the paper itself visibly marks/ticks/highlights/prints the correct answer (like "Ans: B", tick mark, or bold answer key at the bottom), set markedCorrect to A, B, C, or D. Otherwise set markedCorrect to "".
6. NEVER invent, guess, or complete a question, option, or answer that is not clearly readable in the source. If no objective questions are readable, return {"questions": []}.
7. Ignore subjective/long-answer questions, cover headers, watermarks, page numbers, and general instructions.`;

export async function extractQuestionsFromText(
  paperText: string,
  subject: SubjectId
): Promise<ExtractionResult> {
  const ai = getAiClient();
  const subjectLabel = SUBJECT_MAP[subject]?.displayLabel || subject;
  const trimmed = paperText.slice(0, 100000);
  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: QUESTION_SYSTEM_INSTRUCTION,
    input: `Subject: ${subjectLabel}\n\nExtract all objective MCQ questions from the text below:\n\n${trimmed}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: QUESTIONS_SCHEMA,
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = safeJsonParse<unknown>(interaction.output_text, { questions: [] });
  return { questions: normalizeExtractedArray(parsed) };
}

export async function extractQuestionsFromImage(
  base64Data: string,
  mimeType: string,
  subject: SubjectId,
  pageInfo?: { pageNumber: number; totalPages: number }
): Promise<ExtractionResult> {
  const ai = getAiClient();
  const subjectLabel = SUBJECT_MAP[subject]?.displayLabel || subject;
  const pageNote = pageInfo ? ` (Page ${pageInfo.pageNumber} of ${pageInfo.totalPages})` : '';
  const safeMime = mimeType.startsWith('image/') ? mimeType : 'image/jpeg';

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: QUESTION_SYSTEM_INSTRUCTION,
    input: [
      {
        type: 'image',
        mime_type: safeMime,
        data: base64Data,
      },
      {
        type: 'text',
        text: `Subject: ${subjectLabel}${pageNote}. Extract every clearly readable objective MCQ question from this exam paper image exactly as written. Do not invent unreadable content.`,
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: QUESTIONS_SCHEMA,
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = safeJsonParse<unknown>(interaction.output_text, { questions: [] });
  return { questions: normalizeExtractedArray(parsed) };
}

export async function extractAnswersFromImage(
  base64Data: string,
  mimeType: string
): Promise<{ answers: Record<string, OptionLetter>; solutionNotes: Record<string, string> }> {
  const ai = getAiClient();
  const safeMime = mimeType.startsWith('image/') ? mimeType : 'image/jpeg';

  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: `Extract ONLY clearly readable question-number-to-answer mappings (A, B, C, or D; map क=A, ख=B, ग=C, घ=D) and any visible written solution text for each question. NEVER guess or invent an answer that is not clearly shown.`,
    input: [
      {
        type: 'image',
        mime_type: safeMime,
        data: base64Data,
      },
      {
        type: 'text',
        text: 'Read the answer key / solution sheet in this image and return all question numbers with their correct option (A/B/C/D) and any written solution note.',
      },
    ],
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: ANSWERS_SCHEMA,
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = safeJsonParse<{
    answers?: Array<{ number?: number; correct?: string; solutionNote?: string }>;
  }>(interaction.output_text, { answers: [] });

  const answers: Record<string, OptionLetter> = {};
  const solutionNotes: Record<string, string> = {};
  if (Array.isArray(parsed.answers)) {
    for (const row of parsed.answers) {
      const num = Number(row.number);
      const letter = sanitizeLetter(row.correct);
      if (Number.isFinite(num) && num >= 1 && num <= 500 && letter) {
        answers[String(num)] = letter;
        if (row.solutionNote && row.solutionNote.trim()) {
          solutionNotes[String(num)] = row.solutionNote.trim();
        }
      }
    }
  }
  return { answers, solutionNotes };
}

export async function extractAnswersFromText(
  text: string
): Promise<{ answers: Record<string, OptionLetter>; solutionNotes: Record<string, string> }> {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: MODEL_NAME,
    system_instruction: `Extract ONLY clearly written question-number-to-answer mappings (A, B, C, or D; map क=A, ख=B, ग=C, घ=D) and any solution explanation text present. NEVER guess or invent answers.`,
    input: `Extract answer key and solution notes from this text:\n\n${text.slice(0, 60000)}`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: ANSWERS_SCHEMA,
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = safeJsonParse<{
    answers?: Array<{ number?: number; correct?: string; solutionNote?: string }>;
  }>(interaction.output_text, { answers: [] });

  const answers: Record<string, OptionLetter> = {};
  const solutionNotes: Record<string, string> = {};
  if (Array.isArray(parsed.answers)) {
    for (const row of parsed.answers) {
      const num = Number(row.number);
      const letter = sanitizeLetter(row.correct);
      if (Number.isFinite(num) && num >= 1 && num <= 500 && letter) {
        answers[String(num)] = letter;
        if (row.solutionNote && row.solutionNote.trim()) {
          solutionNotes[String(num)] = row.solutionNote.trim();
        }
      }
    }
  }
  return { answers, solutionNotes };
}

const EXPLANATION_SCHEMA = {
  type: 'object',
  properties: {
    explanations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          number: { type: 'integer' },
          explanation: {
            type: 'string',
            description: 'Multi-step textbook explanation with formula/rule, substitution/reasoning, calculation, and final conclusion',
          },
        },
        required: ['number', 'explanation'],
      },
    },
  },
  required: ['explanations'],
};

export async function generateTextbookExplanations(
  test: StoredTest,
  questionNumbers: number[]
): Promise<Record<string, string>> {
  // Never invent explanations in Paper Mode (no extracted question text)
  if (test.paperMode || questionNumbers.length === 0) {
    return {};
  }

  const ai = getAiClient();
  const isEnglish = test.subject === 'english';
  const subjectLabel = SUBJECT_MAP[test.subject]?.displayLabel || test.subject;
  const targetQuestions: Array<{
    q: PublicQuestion;
    correct: OptionLetter;
    solutionNote?: string;
  }> = [];

  for (const num of questionNumbers) {
    const q = test.questions.find((item) => item.number === num);
    const correct = test.answers[String(num)];
    if (!q || !correct || !q.text.trim()) continue;
    targetQuestions.push({
      q,
      correct,
      solutionNote: test.solutionNotes[String(num)],
    });
  }

  if (targetQuestions.length === 0) return {};

  const languageRule = isEnglish
    ? 'Write EVERY explanation ENTIRELY in clear, formal textbook English.'
    : 'Write EVERY explanation in clear, proper textbook Hindi (Devanagari script). Keep technical formulas/symbols in standard form.';

  const systemInstruction = `You are a senior Bihar Board Class 12 Science textbook author writing official step-by-step solutions.
Rules:
1. ${languageRule}
2. Always use Latin digits (0, 1, 2, 3, 4, 5, 6, 7, 8, 9), NEVER Devanagari digits.
3. For each question, write a thorough multi-step textbook (kitabi) explanation — NEVER a single line:
   - State the relevant formula, law, theorem, or grammar/literary rule.
   - Substitute the given values or apply the rule step by step.
   - Show the calculation or logical deduction clearly.
   - Conclude clearly why the given correct option is right.
4. If a teacher's solutionNote is provided, base the explanation accurately on it and structure it neatly step by step.
5. Output strictly valid JSON matching the schema.`;

  const results: Record<string, string> = {};
  const BATCH_SIZE = 6;

  for (let i = 0; i < targetQuestions.length; i += BATCH_SIZE) {
    const batch = targetQuestions.slice(i, i + BATCH_SIZE);
    const promptPayload = batch
      .map((item) => {
        const noteLine = item.solutionNote ? `\nTeacher Solution Note: ${item.solutionNote}` : '';
        return `Q${item.q.number}: ${item.q.text}\n(A) ${item.q.options.A}\n(B) ${item.q.options.B}\n(C) ${item.q.options.C}\n(D) ${item.q.options.D}\nCorrect Option: (${item.correct}) ${item.q.options[item.correct]}${noteLine}`;
      })
      .join('\n\n---\n\n');

    const interaction = await ai.interactions.create({
      model: MODEL_NAME,
      system_instruction: systemInstruction,
      input: `Subject: ${subjectLabel}\n\nWrite step-by-step textbook explanations for these questions:\n\n${promptPayload}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: EXPLANATION_SCHEMA,
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });

    const parsed = safeJsonParse<{
      explanations?: Array<{ number?: number; explanation?: string }>;
    }>(interaction.output_text, { explanations: [] });

    if (Array.isArray(parsed.explanations)) {
      for (const row of parsed.explanations) {
        const num = Number(row.number);
        const explanation = String(row.explanation ?? '').trim();
        if (Number.isFinite(num) && explanation) {
          results[String(num)] = explanation;
        }
      }
    }
  }

  return results;
}
