export const SCHEMA_VERSION = 1 as const;

export type GamePhase =
  | "LOBBY"
  | "QUESTION_INTRO"
  | "QUESTION_ACTIVE"
  | "QUESTION_REVEAL"
  | "LEADERBOARD"
  | "RACE_ACTIVE"
  | "PODIUM";

export type QuestionType =
  | "MULTIPLE_CHOICE"
  | "IMAGE_BASED"
  | "TRUE_FALSE"
  | "FILL_IN_THE_BLANK"
  | "ORDERING"
  | "NUMERIC";

export type AssetRef =
  | { url: string; assetId?: never }
  | { assetId: string; url?: never };

export type AllowedImageMimeType = "image/jpeg" | "image/png" | "image/webp";

export interface ImageAssetRecord {
  assetId: string;
  mimeType: AllowedImageMimeType;
  dataBase64: string;
  width: number;
  height: number;
  byteLength: number;
  createdAtMs: number;
}

export interface QuestionOption {
  id: string;
  text: string;
}

export interface OrderingItem {
  id: string;
  label: string;
}

interface QuestionBase {
  id: string;
  type: QuestionType;
  prompt: string;
  image?: AssetRef;
  imageAlt?: string;
  explanation?: string;
}

export interface MultipleChoiceQuestion extends QuestionBase {
  type: "MULTIPLE_CHOICE";
  options: QuestionOption[];
  correctOptionId: string;
}

export interface ImageBasedQuestion extends QuestionBase {
  type: "IMAGE_BASED";
  image: AssetRef;
  options: QuestionOption[];
  correctOptionId: string;
}

export interface TrueFalseQuestion extends QuestionBase {
  type: "TRUE_FALSE";
  trueLabel: string;
  falseLabel: string;
  correctValue: boolean;
}

export interface FillInTheBlankQuestion extends QuestionBase {
  type: "FILL_IN_THE_BLANK";
  acceptedAnswers: string[];
  caseSensitive: boolean;
  trimWhitespace: boolean;
  collapseInternalWhitespace: boolean;
  placeholder?: string;
}

export interface OrderingQuestion extends QuestionBase {
  type: "ORDERING";
  items: OrderingItem[];
  correctOrderIds: string[];
}

export interface NumericQuestion extends QuestionBase {
  type: "NUMERIC";
  unit?: string;
  targetValue: number;
  tolerance: number;
}

export type Question =
  | MultipleChoiceQuestion
  | ImageBasedQuestion
  | TrueFalseQuestion
  | FillInTheBlankQuestion
  | OrderingQuestion
  | NumericQuestion;

export interface QuestionBank {
  id: string;
  schemaVersion: typeof SCHEMA_VERSION;
  title: string;
  questions: Question[];
  createdAtMs: number;
  updatedAtMs: number;
}

interface PublicQuestionBase {
  id: string;
  type: QuestionType;
  prompt: string;
  image?: AssetRef;
  imageAlt?: string;
}

export interface PublicMultipleChoiceQuestion extends PublicQuestionBase {
  type: "MULTIPLE_CHOICE";
  options: QuestionOption[];
}

export interface PublicImageBasedQuestion extends PublicQuestionBase {
  type: "IMAGE_BASED";
  image: AssetRef;
  options: QuestionOption[];
}

export interface PublicTrueFalseQuestion extends PublicQuestionBase {
  type: "TRUE_FALSE";
  trueLabel: string;
  falseLabel: string;
}

export interface PublicFillInTheBlankQuestion extends PublicQuestionBase {
  type: "FILL_IN_THE_BLANK";
  placeholder?: string;
}

export interface PublicOrderingQuestion extends PublicQuestionBase {
  type: "ORDERING";
  items: OrderingItem[];
}

export interface PublicNumericQuestion extends PublicQuestionBase {
  type: "NUMERIC";
  unit?: string;
}

export type PublicQuestion =
  | PublicMultipleChoiceQuestion
  | PublicImageBasedQuestion
  | PublicTrueFalseQuestion
  | PublicFillInTheBlankQuestion
  | PublicOrderingQuestion
  | PublicNumericQuestion;

export type AnswerPayload =
  | { kind: "MULTIPLE_CHOICE"; optionId: string }
  | { kind: "IMAGE_BASED"; optionId: string }
  | { kind: "TRUE_FALSE"; value: boolean }
  | { kind: "FILL_IN_THE_BLANK"; text: string }
  | { kind: "ORDERING"; orderedIds: string[] }
  | { kind: "NUMERIC"; value: number };

export interface QuestionScoringOverride {
  basePoints?: number;
  multiplier?: number;
}

export type MultiplierMode = "LINEAR" | "INCREASING_LIMIT" | "INCREASING_STEP";

export type FffConfig =
  | { mode: "TOP_3"; bonusPoints: [number, number, number] }
  | { mode: "TOP_N_DECAY"; maxBonus: number; topN: number }
  | { mode: "AUTO"; maxBonus: number };

export interface BankScoringOverridesRecord {
  bankId: string;
  overrides: Record<string, QuestionScoringOverride>;
  updatedAtMs: number;
}

export interface ScoringProfile {
  id: string;
  schemaVersion: typeof SCHEMA_VERSION;
  name: string;
  basePoints: number;
  multiplier: number;
  baseWeight: number;
  timeWeight: number;
  fffBonusPoints: [number, number, number];
  multiplierMode?: MultiplierMode;
  endMultiplier?: number;
  multiplierStep?: number;
  fff?: FffConfig;
  overrides: Record<string, QuestionScoringOverride>;
  scopedBankId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ClassicModeOptions {
  allowEarlyEnd: boolean;
  autoAdvance?: boolean;
  autoAdvanceDelaySec?: number;
}

export interface RaceModeOptions {
  totalTimeLimitSec: number;
}

export interface RacePlayerProgress {
  currentQuestionIndex: number;
  finishedAtMs: number | null;
}

export interface ModeSettings<S = ClassicModeOptions> {
  id: string;
  schemaVersion: typeof SCHEMA_VERSION;
  name: string;
  modeId: string;
  timeLimitSec: number;
  perQuestionTimeLimitSec: Record<string, number>;
  introMs: number;
  lateGraceMs: number;
  options: S;
  scopedBankId?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type OutcomeStatus = "ANSWERED" | "UNANSWERED" | "NOT_JOINED";

export interface GradedQuestionOutcome {
  questionId: string;
  status: OutcomeStatus;
  payload: AnswerPayload | null;
  correct: boolean;
  elapsedMs: number | null;
  rank: number | null;
  basePoints: number;
  timePoints: number;
  multiplier: number;
  bonus: number;
  pointsAwarded: number;
  scoreAfter: number;
}

export interface TeamConfig {
  enabled: boolean;
  maxTeamSize: number;
  allowSolo: boolean;
}

export interface TeamRecord {
  teamId: string;
  name: string;
  memberIds: string[];
}

export interface TeamSummary {
  teamId: string;
  name: string;
  memberCount: number;
}

export interface TeamLeaderboardEntry {
  rank: number;
  teamId: string;
  name: string;
  avgScore: number;
  totalScore: number;
  memberCount: number;
  connectedCount: number;
  correctCount: number;
  totalCorrectTimeMs: number;
}

export interface PlayerRecord {
  playerId: string;
  nickname: string;
  connected: boolean;
  joinQuestionIndex: number;
  score: number;
  correctCount: number;
  fffWins: number;
  totalCorrectTimeMs: number;
  finishedAtMs?: number | null;
  teamId?: string | null;
  outcomes: Record<string, GradedQuestionOutcome>;
}

export interface SubmissionRecord {
  playerId: string;
  questionId: string;
  payload: AnswerPayload;
  receivedAtMs: number;
}

export interface RoundState {
  phase: GamePhase;
  questionIndex: number;
  question: Question;
  startedAtMs: number;
  endsAtMs: number;
  lateGraceMs: number;
  nowMs?: number;
  players: PlayerRecord[];
  submissionsByPlayerId: Record<string, SubmissionRecord>;
}

export interface RoundInput {
  question: Question;
  questionIndex: number;
  totalQuestions?: number;
  startedAtMs: number;
  durationMs: number;
  lateGraceMs: number;
  players: PlayerRecord[];
  submissionsByPlayerId: Record<string, SubmissionRecord>;
}

export interface QuestionReveal {
  questionId: string;
  type: QuestionType;
  explanation?: string;
  correctOptionId?: string;
  correctValue?: boolean;
  acceptedAnswers?: string[];
  correctOrderIds?: string[];
  targetValue?: number;
  tolerance?: number;
  totalResponses: number;
  correctCount: number;
  distribution: Record<string, number>;
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  nickname: string;
  score: number;
  correctCount: number;
  fffWins: number;
  totalCorrectTimeMs: number;
  connected: boolean;
}

export interface HostSessionSnapshot {
  sessionId: string;
  roomCode: string;
  hostToken: string;
  bank: QuestionBank;
  scoringProfile: ScoringProfile;
  modeSettings: ModeSettings<unknown>;
  assetIds: string[];
  orderingShuffles: Record<string, string[]>;
  phase: GamePhase;
  questionIndex: number;
  introStartedAtMs: number | null;
  questionStartedAtMs: number | null;
  questionEndsAtMs: number | null;
  players: Record<string, PlayerRecord>;
  playerTokens: Record<string, string>;
  answersByQuestionId: Record<string, Record<string, SubmissionRecord>>;
  gradedQuestionIds: string[];
  playerProgress?: Record<string, RacePlayerProgress>;
  teamConfig?: TeamConfig;
  teams?: Record<string, TeamRecord>;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ReportContestantQuestionRow {
  questionId: string;
  prompt: string;
  type: QuestionType;
  status: OutcomeStatus;
  playerAnswerDisplay: string;
  correctAnswerDisplay: string;
  correct: boolean;
  elapsedMs: number | null;
  basePoints: number;
  timePoints: number;
  multiplier: number;
  bonus: number;
  pointsAwarded: number;
  runningTotal: number;
}

export interface ReportContestantSummary {
  rank: number;
  playerId: string;
  nickname: string;
  teamName?: string;
  totalScore: number;
  correctCount: number;
  unansweredCount: number;
  avgCorrectTimeMs: number | null;
  rows: ReportContestantQuestionRow[];
}

export interface ReportQuestionSummary {
  questionId: string;
  prompt: string;
  type: QuestionType;
  totalEligible: number;
  answeredCount: number;
  correctCount: number;
  percentCorrect: number;
  distribution: Record<string, number>;
}

export interface SessionReport {
  sessionId: string;
  schemaVersion: typeof SCHEMA_VERSION;
  bankTitle: string;
  modeId: string;
  createdAtMs: number;
  finishedAtMs: number;
  teamConfig?: TeamConfig;
  teams?: TeamLeaderboardEntry[];
  contestants: ReportContestantSummary[];
  questionSummaries: ReportQuestionSummary[];
}

export interface IceServerConfig {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceServersResponse {
  iceServers: IceServerConfig[];
  hasTurn: boolean;
  ttlSec: number;
}
