import { describe, expect, it } from "vitest";
import { createDefaultScoringProfile } from "../scoring.js";
import type { PlayerRecord, Question, RoundState } from "../types.js";
import { classicMode } from "./classic.js";
import {
  createDefaultModeSettings,
  createPresetModeSettings,
  findDuplicateGlobalModeSettings,
  getQuizMode,
  validateModeSettings,
} from "./registry.js";
import { findDuplicateGlobalScoringProfile, partitionPresetsByScope } from "../scoring.js";

const sampleQuestion: Question = {
  id: "q1",
  type: "TRUE_FALSE",
  prompt: "2 + 2 = 4",
  trueLabel: "True",
  falseLabel: "False",
  correctValue: true,
};

function makePlayer(playerId: string, connected = true, joinQuestionIndex = 0): PlayerRecord {
  return {
    playerId,
    nickname: playerId,
    connected,
    joinQuestionIndex,
    score: 0,
    correctCount: 0,
    fffWins: 0,
    totalCorrectTimeMs: 0,
    outcomes: {},
  };
}

describe("classic mode and registry", () => {
  it("resolves classic mode and validates mode settings", () => {
    expect(getQuizMode("classic")).toBe(classicMode);
    expect(getQuizMode("nonexistent")).toBeNull();

    const defaults = createDefaultModeSettings();
    expect(validateModeSettings(defaults).valid).toBe(true);
    expect(defaults.options.autoAdvance).toBe(false);
    expect(defaults.options.autoAdvanceDelaySec).toBe(7);
    expect(validateModeSettings({ ...defaults, timeLimitSec: 2 }).valid).toBe(false);
    expect(validateModeSettings({ ...defaults, modeId: "buzzer" }).valid).toBe(false);

    // Auto-advance options validation
    expect(
      validateModeSettings({
        ...defaults,
        options: { allowEarlyEnd: true, autoAdvance: true, autoAdvanceDelaySec: 3 },
      }).valid
    ).toBe(true);
    expect(
      validateModeSettings({
        ...defaults,
        options: { allowEarlyEnd: true, autoAdvance: true, autoAdvanceDelaySec: 30 },
      }).valid
    ).toBe(true);
    expect(
      validateModeSettings({
        ...defaults,
        options: { allowEarlyEnd: true, autoAdvance: true, autoAdvanceDelaySec: 2 },
      }).valid
    ).toBe(false);
    expect(
      validateModeSettings({
        ...defaults,
        options: { allowEarlyEnd: true, autoAdvance: true, autoAdvanceDelaySec: 31 },
      }).valid
    ).toBe(false);
    expect(
      validateModeSettings({
        ...defaults,
        options: { allowEarlyEnd: true, autoAdvance: "yes" },
      }).valid
    ).toBe(false);

    // Seeded Classic presets
    const presets = createPresetModeSettings(1000);
    expect(presets.map((p) => ({ id: p.id, name: p.name, timeLimitSec: p.timeLimitSec }))).toEqual([
      { id: "default-mode", name: "Classic 30s", timeLimitSec: 30 },
      { id: "classic-60s", name: "Classic 60s", timeLimitSec: 60 },
    ]);

    // Scoped presets and duplicate global detection
    const scopedMode = { ...defaults, id: "scoped-1", name: "Sheet A Mode", scopedBankId: "bank_a" };
    expect(validateModeSettings(scopedMode).valid).toBe(true);
    expect(findDuplicateGlobalModeSettings({ ...defaults, id: "dup", name: "Copy" }, [defaults, scopedMode])?.id).toBe(
      defaults.id
    );
    expect(findDuplicateGlobalModeSettings({ ...defaults, id: "dup", timeLimitSec: 45 }, [defaults])).toBeNull();

    const scopedModeB = { ...defaults, id: "scoped-2", name: "Sheet B Mode", scopedBankId: "bank_b" };
    const partitioned = partitionPresetsByScope([defaults, scopedMode, scopedModeB], "bank_a");
    expect(partitioned.global.map((p) => p.id)).toEqual([defaults.id]);
    expect(partitioned.scoped.map((p) => p.id)).toEqual(["scoped-1"]);

    const pGlobal = createDefaultScoringProfile("g1");
    const pDup = { ...createDefaultScoringProfile("g2"), name: "Duplicate Global" };
    expect(findDuplicateGlobalScoringProfile(pDup, [pGlobal])?.id).toBe("g1");
    expect(
      findDuplicateGlobalScoringProfile({ ...pDup, basePoints: 2000 }, [pGlobal])
    ).toBeNull();
  });

  it("checks canAnswer and shouldEndRound rules", () => {
    const p1 = makePlayer("p1", true, 0);
    const p2 = makePlayer("p2", true, 0);
    const pOffline = makePlayer("p3", false, 0);
    const pFuture = makePlayer("p4", true, 1);

    const state: RoundState = {
      phase: "QUESTION_ACTIVE",
      questionIndex: 0,
      question: sampleQuestion,
      startedAtMs: 1000,
      endsAtMs: 31_000,
      lateGraceMs: 500,
      nowMs: 5000,
      players: [p1, p2, pOffline, pFuture],
      submissionsByPlayerId: {
        p1: {
          playerId: "p1",
          questionId: "q1",
          payload: { kind: "TRUE_FALSE", value: true },
          receivedAtMs: 2000,
        },
      },
    };

    expect(classicMode.canAnswer(p1, state)).toBe(false); // already answered
    expect(classicMode.canAnswer(p2, state)).toBe(true);
    expect(classicMode.canAnswer(pOffline, state)).toBe(false);
    expect(classicMode.canAnswer(pFuture, state)).toBe(false);
    expect(classicMode.canAnswer(p2, { ...state, nowMs: 31_600 })).toBe(false); // late

    expect(classicMode.shouldEndRound(state, classicMode.defaultSettings)).toBe(false);

    const allAnswered: RoundState = {
      ...state,
      submissionsByPlayerId: {
        ...state.submissionsByPlayerId,
        p2: {
          playerId: "p2",
          questionId: "q1",
          payload: { kind: "TRUE_FALSE", value: false },
          receivedAtMs: 4000,
        },
      },
    };
    expect(classicMode.shouldEndRound(allAnswered, classicMode.defaultSettings)).toBe(true);
    expect(classicMode.shouldEndRound({ ...allAnswered, players: [pOffline] }, classicMode.defaultSettings)).toBe(
      false
    );
  });

  it("scores round and leaves players unchanged in afterRound", () => {
    const p1 = makePlayer("p1");
    const outcomes = classicMode.scoreRound(
      {
        question: sampleQuestion,
        questionIndex: 0,
        startedAtMs: 1000,
        durationMs: 10_000,
        lateGraceMs: 500,
        players: [p1],
        submissionsByPlayerId: {
          p1: {
            playerId: "p1",
            questionId: "q1",
            payload: { kind: "TRUE_FALSE", value: true },
            receivedAtMs: 1000,
          },
        },
      },
      classicMode.defaultSettings,
      createDefaultScoringProfile()
    );
    expect(outcomes[0]?.pointsAwarded).toBe(1250);
    expect(classicMode.afterRound([p1], classicMode.defaultSettings)).toEqual([p1]);
  });
});
