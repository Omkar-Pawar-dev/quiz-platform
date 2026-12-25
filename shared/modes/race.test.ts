import { describe, expect, it } from "vitest";
import { createDefaultScoringProfile } from "../scoring.js";
import { SCHEMA_VERSION, type PlayerRecord, type QuestionBank } from "../types.js";
import { findRaceLocalImageQuestions, raceMode, scoreRaceSession } from "./race.js";
import {
  createDefaultRaceModeSettings,
  getQuizMode,
  validateModeSettings,
} from "./registry.js";

function makePlayer(playerId: string): PlayerRecord {
  return {
    playerId,
    nickname: playerId,
    connected: true,
    joinQuestionIndex: 0,
    score: 0,
    correctCount: 0,
    fffWins: 0,
    totalCorrectTimeMs: 0,
    outcomes: {},
  };
}

const raceBank: QuestionBank = {
  id: "race-bank",
  schemaVersion: SCHEMA_VERSION,
  title: "Race Test",
  createdAtMs: 1000,
  updatedAtMs: 1000,
  questions: [
    {
      id: "q1",
      type: "TRUE_FALSE",
      prompt: "1 + 1 = 2",
      trueLabel: "True",
      falseLabel: "False",
      correctValue: true,
    },
    {
      id: "q2",
      type: "TRUE_FALSE",
      prompt: "2 + 2 = 5",
      trueLabel: "True",
      falseLabel: "False",
      correctValue: false,
    },
  ],
};

describe("race mode and registry", () => {
  it("resolves race mode, validates totalTimeLimitSec, and flags local image assets", () => {
    expect(getQuizMode("race")).toBe(raceMode);

    const defaults = createDefaultRaceModeSettings();
    expect(validateModeSettings(defaults).valid).toBe(true);
    expect(
      validateModeSettings({
        ...defaults,
        timeLimitSec: 900,
        options: { totalTimeLimitSec: 900 },
      }).valid
    ).toBe(true);
    expect(
      validateModeSettings({
        ...defaults,
        timeLimitSec: 5,
        options: { totalTimeLimitSec: 5 },
      }).valid
    ).toBe(false);
    expect(
      validateModeSettings({
        ...defaults,
        options: { totalTimeLimitSec: 4000 },
      }).valid
    ).toBe(false);

    expect(
      findRaceLocalImageQuestions([
        { ...raceBank.questions[0]!, image: { url: "https://example.com/a.png" } },
        { ...raceBank.questions[1]!, image: { assetId: "local-1" } },
      ])
    ).toEqual([2]);
  });

  it("scores finish-time speed bonus anti-gaming and leaves unfinished players UNANSWERED", () => {
    const scoring = createDefaultScoringProfile(); // base 1000, 0.5/0.5 weights
    const rusher = makePlayer("rusher"); // finishes fast, 0/2 correct
    const accurate = makePlayer("accurate"); // finishes slower, 2/2 correct
    const unfinished = makePlayer("unfinished"); // answers Q1 only

    const results = scoreRaceSession({
      bank: raceBank,
      players: [rusher, accurate, unfinished],
      startedAtMs: 0,
      durationMs: 100_000,
      scoringProfile: scoring,
      playerProgress: {
        rusher: { currentQuestionIndex: 2, finishedAtMs: 10_000 },
        accurate: { currentQuestionIndex: 2, finishedAtMs: 50_000 },
        unfinished: { currentQuestionIndex: 1, finishedAtMs: null },
      },
      answersByQuestionId: {
        q1: {
          rusher: {
            playerId: "rusher",
            questionId: "q1",
            payload: { kind: "TRUE_FALSE", value: false },
            receivedAtMs: 5_000,
          },
          accurate: {
            playerId: "accurate",
            questionId: "q1",
            payload: { kind: "TRUE_FALSE", value: true },
            receivedAtMs: 25_000,
          },
          unfinished: {
            playerId: "unfinished",
            questionId: "q1",
            payload: { kind: "TRUE_FALSE", value: true },
            receivedAtMs: 20_000,
          },
        },
        q2: {
          rusher: {
            playerId: "rusher",
            questionId: "q2",
            payload: { kind: "TRUE_FALSE", value: true },
            receivedAtMs: 10_000,
          },
          accurate: {
            playerId: "accurate",
            questionId: "q2",
            payload: { kind: "TRUE_FALSE", value: false },
            receivedAtMs: 50_000,
          },
        },
      },
    });

    const [r, a, u] = results;
    // Rusher gets 0 despite finishing fastest because accuracy is 0/2
    expect(r?.score).toBe(0);
    expect(r?.fffWins).toBe(0);

    // Accurate: Q1 base 500 + Q2 base 500 + finish speed bonus (1000 pool * 0.5 remaining * 1.0 accuracy = 500) = 1500
    expect(a?.score).toBe(1500);
    expect(a?.correctCount).toBe(2);
    expect(a?.totalCorrectTimeMs).toBe(50_000);
    expect(
      Object.values(a!.outcomes).reduce((sum, o) => sum + o.pointsAwarded, 0)
    ).toBe(a?.score);

    // Unfinished: Q1 base 500, Q2 UNANSWERED, 0 finish bonus
    expect(u?.score).toBe(500);
    expect(u?.outcomes["q2"]?.status).toBe("UNANSWERED");
    expect(u?.finishedAtMs).toBeNull();
  });
});
