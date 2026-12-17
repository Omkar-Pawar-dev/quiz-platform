import { hasDangerousKeys, isPlainObject } from "../protocol.js";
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

export const classicMode: QuizMode<ClassicModeOptions> = {
  id: "classic",
  label: "Classic",
  defaultSettings: {
    allowEarlyEnd: true,
  },
  validateSettings(input: unknown): ClassicModeOptions | null {
    if (!isPlainObject(input) || hasDangerousKeys(input)) {
      return null;
    }
    if (input.allowEarlyEnd === undefined) {
      return { allowEarlyEnd: true };
    }
    if (typeof input.allowEarlyEnd !== "boolean") {
      return null;
    }
    return { allowEarlyEnd: input.allowEarlyEnd };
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
