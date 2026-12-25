import { hasDangerousKeys, isFiniteNumber, isPlainObject } from "../protocol.js";
import { isAnswerCorrect, resolveQuestionScoring } from "../scoring.js";
import { clampElapsedMs } from "../timerSync.js";
import type {
  GradedQuestionOutcome,
  PlayerRecord,
  Question,
  QuestionBank,
  RaceModeOptions,
  RacePlayerProgress,
  RoundInput,
  RoundState,
  ScoringProfile,
  SubmissionRecord,
} from "../types.js";
import type { QuizMode } from "./types.js";

export const RACE_TOTAL_TIME_MIN_SEC = 10;
export const RACE_TOTAL_TIME_MAX_SEC = 3600;
export const RACE_TOTAL_TIME_DEFAULT_SEC = 180;

export interface RaceModePreset {
  id: string;
  label: string;
  totalTimeLimitSec: number;
}

export const RACE_MODE_PRESETS: readonly RaceModePreset[] = [
  { id: "race-3m", label: "Race 3 min", totalTimeLimitSec: 180 },
  { id: "race-5m", label: "Race 5 min", totalTimeLimitSec: 300 },
];

export const raceMode: QuizMode<RaceModeOptions> = {
  id: "race",
  label: "Race to Finish",
  defaultSettings: {
    totalTimeLimitSec: RACE_TOTAL_TIME_DEFAULT_SEC,
  },
  validateSettings(input: unknown): RaceModeOptions | null {
    if (!isPlainObject(input) || hasDangerousKeys(input)) {
      return null;
    }
    const totalTimeLimitSec =
      input.totalTimeLimitSec === undefined
        ? RACE_TOTAL_TIME_DEFAULT_SEC
        : input.totalTimeLimitSec;
    if (
      !isFiniteNumber(totalTimeLimitSec) ||
      totalTimeLimitSec < RACE_TOTAL_TIME_MIN_SEC ||
      totalTimeLimitSec > RACE_TOTAL_TIME_MAX_SEC
    ) {
      return null;
    }
    return { totalTimeLimitSec };
  },
  canAnswer(player: PlayerRecord, state: RoundState): boolean {
    if (!player.connected) {
      return false;
    }
    if (state.phase !== "RACE_ACTIVE") {
      return false;
    }
    if (player.playerId in state.submissionsByPlayerId) {
      return false;
    }
    if (state.nowMs !== undefined && state.nowMs > state.endsAtMs + state.lateGraceMs) {
      return false;
    }
    return true;
  },
  shouldEndRound(_state: RoundState, _settings: RaceModeOptions): boolean {
    // Race ends when the global timer expires, all connected players finish, or host ends early.
    return false;
  },
  scoreRound(
    _input: RoundInput,
    _settings: RaceModeOptions,
    _scoring: ScoringProfile
  ): GradedQuestionOutcome[] {
    // Race scoring happens once at the end of the quiz via scoreRaceSession().
    return [];
  },
  afterRound(players: PlayerRecord[], _settings: RaceModeOptions): PlayerRecord[] {
    return players;
  },
};

export function findLocalImageQuestions(questions: Question[]): number[] {
  const offending: number[] = [];
  questions.forEach((q, idx) => {
    if (q.image && "assetId" in q.image && q.image.assetId) {
      offending.push(idx + 1);
    }
  });
  return offending;
}

export const findRaceLocalImageQuestions = findLocalImageQuestions;

export interface RaceSessionScoringInput {
  bank: QuestionBank;
  players: PlayerRecord[];
  answersByQuestionId: Record<string, Record<string, SubmissionRecord>>;
  playerProgress: Record<string, RacePlayerProgress>;
  startedAtMs: number;
  durationMs: number;
  scoringProfile: ScoringProfile;
}

/**
 * Grades a completed Race to Finish session:
 * - No live-round Fastest Finger First bonuses.
 * - Base points per correct answer: round(basePoints * multiplier * baseWeight).
 * - Finish-time speed bonus is awarded ONLY to players who finished all questions,
 *   scaled by (remainingFraction * accuracyRatio) so rushing wrong answers cannot outscore accuracy.
 * - The finish-time bonus is attached to the final question's outcome so report row sums match scoreAfter.
 */
export function scoreRaceSession(input: RaceSessionScoringInput): PlayerRecord[] {
  const {
    bank,
    players,
    answersByQuestionId,
    playerProgress,
    startedAtMs,
    durationMs,
    scoringProfile,
  } = input;

  const totalQuestions = bank.questions.length;
  const weightSum = Math.max(0.0001, scoringProfile.baseWeight + scoringProfile.timeWeight);
  const baseShare = scoringProfile.baseWeight / weightSum;
  const timeShare = scoringProfile.timeWeight / weightSum;

  let maxSpeedPool = 0;
  const questionScoring = bank.questions.map((q, idx) => {
    const resolved = resolveQuestionScoring(q.id, scoringProfile, idx, totalQuestions);
    maxSpeedPool += resolved.basePoints * resolved.multiplier * timeShare;
    return resolved;
  });

  return players.map((player) => {
    const progress = playerProgress[player.playerId];
    const finishedAtMs =
      progress?.finishedAtMs !== undefined && progress.finishedAtMs !== null
        ? progress.finishedAtMs
        : null;

    let runningScore = 0;
    let correctCount = 0;
    let lastAnsweredIdx = -1;
    const outcomes: Record<string, GradedQuestionOutcome> = {};

    const orderedOutcomes: GradedQuestionOutcome[] = bank.questions.map((q, idx) => {
      const resolved = questionScoring[idx]!;
      const sub = answersByQuestionId[q.id]?.[player.playerId];
      if (!sub) {
        return {
          questionId: q.id,
          status: "UNANSWERED",
          payload: null,
          correct: false,
          elapsedMs: null,
          rank: null,
          basePoints: 0,
          timePoints: 0,
          multiplier: resolved.multiplier,
          bonus: 0,
          pointsAwarded: 0,
          scoreAfter: runningScore,
        };
      }

      lastAnsweredIdx = idx;
      const elapsedMs = clampElapsedMs(sub.receivedAtMs - startedAtMs, durationMs);
      const correct = isAnswerCorrect(q, sub.payload);
      const basePoints = correct
        ? Math.round(resolved.basePoints * resolved.multiplier * baseShare)
        : 0;
      if (correct) {
        correctCount += 1;
      }
      runningScore += basePoints;
      return {
        questionId: q.id,
        status: "ANSWERED",
        payload: sub.payload,
        correct,
        elapsedMs,
        rank: null,
        basePoints,
        timePoints: 0,
        multiplier: resolved.multiplier,
        bonus: 0,
        pointsAwarded: basePoints,
        scoreAfter: runningScore,
      };
    });

    // Apply end-of-quiz finish-time speed bonus only for players who finished all questions
    const finishedAll = finishedAtMs !== null && totalQuestions > 0 && lastAnsweredIdx >= 0;
    let totalCorrectTimeMs = 0;
    if (finishedAll && durationMs > 0) {
      const totalElapsedMs = clampElapsedMs(finishedAtMs - startedAtMs, durationMs);
      totalCorrectTimeMs = totalElapsedMs;
      const remainingFraction = Math.max(0, Math.min(1, (durationMs - totalElapsedMs) / durationMs));
      const accuracyRatio = totalQuestions > 0 ? correctCount / totalQuestions : 0;
      const finishSpeedBonus = Math.round(maxSpeedPool * remainingFraction * accuracyRatio);

      const lastOutcome = orderedOutcomes[lastAnsweredIdx]!;
      lastOutcome.timePoints += finishSpeedBonus;
      lastOutcome.pointsAwarded += finishSpeedBonus;
      for (let i = lastAnsweredIdx; i < orderedOutcomes.length; i++) {
        orderedOutcomes[i]!.scoreAfter += finishSpeedBonus;
      }
      runningScore += finishSpeedBonus;
    }

    for (const outcome of orderedOutcomes) {
      outcomes[outcome.questionId] = outcome;
    }

    return {
      ...player,
      score: runningScore,
      correctCount,
      fffWins: 0,
      totalCorrectTimeMs,
      finishedAtMs,
      outcomes,
    };
  });
}
