export type SubjectId =
  | 'physics'
  | 'chemistry'
  | 'biology'
  | 'hindi'
  | 'english'
  | 'maths';

export type OptionLetter = 'A' | 'B' | 'C' | 'D';

export interface SubjectConfig {
  id: SubjectId;
  englishName: string;
  hindiName: string;
  displayLabel: string;
  color: string;
  lightBg: string;
  lightBorder: string;
  darkTextOnColor: boolean;
}

export interface QuestionOptionMap {
  A: string;
  B: string;
  C: string;
  D: string;
}

export interface PublicQuestion {
  number: number;
  text: string;
  options: QuestionOptionMap;
}

export interface AnswerKeyEntry {
  correct?: OptionLetter | null;
  explanation?: string;
}

export interface PaperFileInfo {
  fileId: string;
  originalName: string;
  mimeType: string;
  size: number;
}

export interface TestSummary {
  id: string;
  subject: SubjectId;
  testName: string;
  questionCount: number;
  totalMarks: number;
  paperMode: boolean;
  hasPaperFile: boolean;
  hasAnswerKey: boolean;
  answerCount: number;
  createdAt: number;
}

export interface TestDetailPublic extends TestSummary {
  questions: PublicQuestion[];
  paperFile: PaperFileInfo | null;
  alreadySubmitted: boolean;
  existingSubmissionId: string | null;
}

export interface GradedQuestionItem {
  number: number;
  text: string;
  options: QuestionOptionMap;
  selected: OptionLetter | null;
  correct: OptionLetter | null;
  status: 'correct' | 'wrong' | 'skipped' | 'pending';
  explanation: string;
}

export interface SubmissionResult {
  submissionId: string;
  testId: string;
  subject: SubjectId;
  testName: string;
  paperMode: boolean;
  hasPaperFile: boolean;
  paperFile: PaperFileInfo | null;
  submittedAt: number;
  totalQuestions: number;
  filledCount: number;
  blankCount: number;
  keyedCount: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  hasFullKey: boolean;
  hasAnyKey: boolean;
  autoSubmitted: boolean;
  questions: GradedQuestionItem[];
  explanationsPending: boolean;
}

export interface HistoryRow {
  submissionId: string;
  testId: string;
  subject: SubjectId;
  testName: string;
  submittedAt: number;
  totalQuestions: number;
  filledCount: number;
  correctCount: number;
  keyedCount: number;
  hasAnyKey: boolean;
  hasFullKey: boolean;
}

export interface DraftData {
  subject: SubjectId | '';
  testName: string;
  paperText: string;
  answerText: string;
}

export interface ConvertedPreview {
  subject: SubjectId;
  testName: string;
  paperMode: boolean;
  questions: PublicQuestion[];
  answers: Record<string, OptionLetter>;
  solutionNotes: Record<string, string>;
  paperFile: PaperFileInfo | null;
  answerFile: PaperFileInfo | null;
  warnings: string[];
}

export interface OwnerStatusResponse {
  configured: boolean;
  envManaged: boolean;
  locked: boolean;
  lockRemainingSeconds: number;
  remainingAttempts: number;
  authenticated: boolean;
}
