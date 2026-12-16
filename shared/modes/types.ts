import type {
  GradedQuestionOutcome,
  PlayerRecord,
  RoundInput,
  RoundState,
  ScoringProfile,
} from "../types.js";

export interface QuizMode<S> {
  id: string;
  label: string;
  defaultSettings: S;
  validateSettings(input: unknown): S | null;
  canAnswer(player: PlayerRecord, state: RoundState): boolean;
  shouldEndRound(state: RoundState, settings: S): boolean;
  scoreRound(input: RoundInput, settings: S, scoring: ScoringProfile): GradedQuestionOutcome[];
  afterRound(players: PlayerRecord[], settings: S): PlayerRecord[];
}
