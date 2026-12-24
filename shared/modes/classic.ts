import { hasDangerousKeys, isFiniteNumber, isPlainObject } from "../protocol.js";
import { gradeRoundAnswers } from "../scoring.js";
import type {
  ClassicModeOptions,
  GradedQuestionOutcome,
  PlayerRecord,
  RoundInput,
  RoundState,
  ScoringProfile,
} from "../types.js";
import type { QuizMode } from "./types.js";

export const AUTO_ADVANCE_MIN_SEC = 3;
export const AUTO_ADVANCE_MAX_SEC = 30;
export const AUTO_ADVANCE_DEFAULT_SEC = 7;

export interface ClassicModePreset {
  id: string;
  label: string;
  timeLimitSec: number;
}

export const CLASSIC_MODE_PRESETS: readonly ClassicModePreset[] = [
  { id: "default-mode", label: "Classic 30s", timeLimitSec: 30 },
  { id: "classic-60s", label: "Classic 60s", timeLimitSec: 60 },
];

export const classicMode: QuizMode<ClassicModeOptions> = {
  id: "classic",
  label: "Classic",
  defaultSettings: {
    allowEarlyEnd: true,
    autoAdvance: false,
    autoAdvanceDelaySec: AUTO_ADVANCE_DEFAULT_SEC,
  },
  validateSettings(input: unknown): ClassicModeOptions | null {
    if (!isPlainObject(input) || hasDangerousKeys(input)) {
      return null;
    }
    const allowEarlyEnd =
      input.allowEarlyEnd === undefined ? true : input.allowEarlyEnd;
    if (typeof allowEarlyEnd !== "boolean") {
      return null;
    }
    const autoAdvance =
      input.autoAdvance === undefined ? false : input.autoAdvance;
    if (typeof autoAdvance !== "boolean") {
      return null;
    }
    const autoAdvanceDelaySec =
      input.autoAdvanceDelaySec === undefined
        ? AUTO_ADVANCE_DEFAULT_SEC
        : input.autoAdvanceDelaySec;
    if (
      !isFiniteNumber(autoAdvanceDelaySec) ||
      autoAdvanceDelaySec < AUTO_ADVANCE_MIN_SEC ||
      autoAdvanceDelaySec > AUTO_ADVANCE_MAX_SEC
    ) {
      return null;
    }
    return { allowEarlyEnd, autoAdvance, autoAdvanceDelaySec };
  },
  canAnswer(player: PlayerRecord, state: RoundState): boolean {
    if (!player.connected) {
      return false;
    }
    if (state.phase !== "QUESTION_ACTIVE") {
      return false;
    }
    if (player.joinQuestionIndex > state.questionIndex) {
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
  shouldEndRound(state: RoundState, settings: ClassicModeOptions): boolean {
    if (!settings.allowEarlyEnd || state.phase !== "QUESTION_ACTIVE") {
      return false;
    }
    const eligibleConnected = state.players.filter(
      (p) => p.connected && p.joinQuestionIndex <= state.questionIndex
    );
    if (eligibleConnected.length === 0) {
      return false;
    }
    return eligibleConnected.every((p) => p.playerId in state.submissionsByPlayerId);
  },
  scoreRound(
    input: RoundInput,
    _settings: ClassicModeOptions,
    scoring: ScoringProfile
  ): GradedQuestionOutcome[] {
    return gradeRoundAnswers(input, scoring);
  },
  afterRound(players: PlayerRecord[], _settings: ClassicModeOptions): PlayerRecord[] {
    return players;
  },
};
