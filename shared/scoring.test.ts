import { describe, expect, it } from "vitest";
import {
  buildLeaderboardSync,
  buildQuestionReveal,
  computeFffBonus,
  createDefaultScoringProfile,
  gradeRoundAnswers,
  importQuestionBankFromJson,
  isAnswerCorrect,
  normalizeAnswerText,
  rankLeaderboard,
  resolveQuestionScoring,
  shuffleOrderingItems,
  toPublicQuestion,
  validateQuestionBank,
  validateScoringProfile,
} from "./scoring.js";
import {
  SCHEMA_VERSION,
  type PlayerRecord,
  type Question,
  type QuestionBank,
} from "./types.js";

function makePlayer(overrides: Partial<PlayerRecord> & { playerId: string; nickname: string }): PlayerRecord {
  return {
    connected: true,
    joinQuestionIndex: 0,
    score: 0,
    correctCount: 0,
    fffWins: 0,
    totalCorrectTimeMs: 0,
    outcomes: {},
    ...overrides,
  };
}

const sampleQuestions: Question[] = [
  {
    id: "q1",
    type: "MULTIPLE_CHOICE",
    prompt: "Capital of France?",
    explanation: "Paris is the capital.",
    options: [
      { id: "o1", text: "London" },
      { id: "o2", text: "Paris" },
    ],
    correctOptionId: "o2",
  },
  {
    id: "q2",
    type: "IMAGE_BASED",
    prompt: "Identify this landmark",
    image: { url: "https://example.com/tower.jpg" },
    imageAlt: "Tower",
    options: [
      { id: "o1", text: "Eiffel Tower" },
      { id: "o2", text: "Big Ben" },
    ],
    correctOptionId: "o1",
  },
  {
    id: "q3",
    type: "TRUE_FALSE",
    prompt: "Earth orbits the Sun.",
    trueLabel: "True",
    falseLabel: "False",
    correctValue: true,
  },
  {
    id: "q4",
    type: "FILL_IN_THE_BLANK",
    prompt: "Chemical symbol for water?",
    acceptedAnswers: ["H2O", "water"],
    caseSensitive: false,
    trimWhitespace: true,
    collapseInternalWhitespace: true,
  },
  {
    id: "q5",
    type: "ORDERING",
    prompt: "Order 1 to 3",
    items: [
      { id: "i1", label: "One" },
      { id: "i2", label: "Two" },
      { id: "i3", label: "Three" },
    ],
    correctOrderIds: ["i1", "i2", "i3"],
  },
  {
    id: "q6",
    type: "NUMERIC",
    prompt: "Pi to 2 decimals?",
    unit: "rad",
    targetValue: 3.14,
    tolerance: 0.01,
  },
];

describe("scoring", () => {
  it("validates banks, rejects invalid sheets/profiles, and reassigns IDs on import", () => {
    const bank: QuestionBank = {
      id: "b1",
      schemaVersion: SCHEMA_VERSION,
      title: "Sample",
      questions: sampleQuestions,
      createdAtMs: 100,
      updatedAtMs: 100,
    };
    expect(validateQuestionBank(bank).valid).toBe(true);
    expect(validateQuestionBank({ ...bank, questions: [] }).valid).toBe(false);

    const imported = importQuestionBankFromJson(bank);
    expect(imported.valid).toBe(true);
    if (imported.valid) {
      expect(imported.bank.questions[0]?.id).not.toBe("q1");
      const q1 = imported.bank.questions[0];
      if (q1?.type === "MULTIPLE_CHOICE") {
        expect(q1.options.some((o) => o.id === q1.correctOptionId)).toBe(true);
        expect(q1.correctOptionId).not.toBe("o2");
      }
    }

    const profile = createDefaultScoringProfile();
    expect(validateScoringProfile(profile).valid).toBe(true);
    expect(validateScoringProfile({ ...profile, baseWeight: 0, timeWeight: 0 }).valid).toBe(false);
    expect(validateScoringProfile({ ...profile, basePoints: 50 }).valid).toBe(false);
  });

  it("strips secrets in toPublicQuestion and never shuffles ordering into correct order", () => {
    for (const q of sampleQuestions) {
      const pub = toPublicQuestion(q);
      expect("correctOptionId" in pub).toBe(false);
      expect("correctValue" in pub).toBe(false);
      expect("acceptedAnswers" in pub).toBe(false);
      expect("correctOrderIds" in pub).toBe(false);
      expect("targetValue" in pub).toBe(false);
      expect("tolerance" in pub).toBe(false);
      expect("explanation" in pub).toBe(false);
    }

    const ord = sampleQuestions[4]!;
    if (ord.type === "ORDERING") {
      for (let i = 0; i < 20; i++) {
        const shuffled = shuffleOrderingItems(ord.items, ord.correctOrderIds);
        expect(shuffled.map((x) => x.id)).not.toEqual(ord.correctOrderIds);
      }
    }
  });

  it("grades all six question types accurately", () => {
    expect(isAnswerCorrect(sampleQuestions[0]!, { kind: "MULTIPLE_CHOICE", optionId: "o2" })).toBe(true);
    expect(isAnswerCorrect(sampleQuestions[1]!, { kind: "IMAGE_BASED", optionId: "o1" })).toBe(true);
    expect(isAnswerCorrect(sampleQuestions[2]!, { kind: "TRUE_FALSE", value: true })).toBe(true);
    expect(
      isAnswerCorrect(sampleQuestions[3]!, { kind: "FILL_IN_THE_BLANK", text: "  h2o  " })
    ).toBe(true);
    expect(
      normalizeAnswerText("  Hello   World ", {
        caseSensitive: false,
        trimWhitespace: true,
        collapseInternalWhitespace: true,
      })
    ).toBe("hello world");
    expect(
      isAnswerCorrect(sampleQuestions[4]!, { kind: "ORDERING", orderedIds: ["i1", "i2", "i3"] })
    ).toBe(true);
    expect(
      isAnswerCorrect(sampleQuestions[4]!, { kind: "ORDERING", orderedIds: ["i1", "i1", "i3"] })
    ).toBe(false);
    expect(isAnswerCorrect(sampleQuestions[5]!, { kind: "NUMERIC", value: 3.15 })).toBe(true);
    expect(isAnswerCorrect(sampleQuestions[5]!, { kind: "NUMERIC", value: 3.16 })).toBe(false);
  });

  it("ranks fastest-finger bonuses, respects grace/late rules, and builds distribution", () => {
    const profile = createDefaultScoringProfile();
    profile.overrides["q1"] = { basePoints: 1000, multiplier: 2 };
    profile.overrides["deleted_q"] = { basePoints: 5000 }; // ignored

    const players = [
      makePlayer({ playerId: "p1", nickname: "Alice" }),
      makePlayer({ playerId: "p2", nickname: "Bob" }),
      makePlayer({ playerId: "p3", nickname: "Cara" }),
      makePlayer({ playerId: "p4", nickname: "Dan" }),
      makePlayer({ playerId: "p5", nickname: "Late" }),
      makePlayer({ playerId: "p6", nickname: "Future", joinQuestionIndex: 1 }),
    ];

    const outcomes = gradeRoundAnswers(
      {
        question: sampleQuestions[0]!,
        questionIndex: 0,
        startedAtMs: 10_000,
        durationMs: 20_000,
        lateGraceMs: 500,
        players,
        submissionsByPlayerId: {
          p1: {
            playerId: "p1",
            questionId: "q1",
            payload: { kind: "MULTIPLE_CHOICE", optionId: "o2" },
            receivedAtMs: 10_000, // elapsed 0 -> ratio 1 -> 1000*1*2 + 250 = 2250
          },
          p2: {
            playerId: "p2",
            questionId: "q1",
            payload: { kind: "MULTIPLE_CHOICE", optionId: "o2" },
            receivedAtMs: 20_000, // elapsed 10s -> ratio 0.5 -> 750*2 + 150 = 1650
          },
          p3: {
            playerId: "p3",
            questionId: "q1",
            payload: { kind: "MULTIPLE_CHOICE", optionId: "o2" },
            receivedAtMs: 30_400, // within grace! elapsed clamped to 20s -> ratio 0 -> 500*2 + 100 = 1100
          },
          p4: {
            playerId: "p4",
            questionId: "q1",
            payload: { kind: "MULTIPLE_CHOICE", optionId: "o1" }, // wrong
            receivedAtMs: 11_000,
          },
          p5: {
            playerId: "p5",
            questionId: "q1",
            payload: { kind: "MULTIPLE_CHOICE", optionId: "o2" },
            receivedAtMs: 30_501, // past grace -> 0 pts
          },
        },
      },
      profile
    );

    expect(outcomes[0]?.pointsAwarded).toBe(2250);
    expect(outcomes[0]?.rank).toBe(1);
    expect(outcomes[1]?.pointsAwarded).toBe(1650);
    expect(outcomes[1]?.rank).toBe(2);
    expect(outcomes[2]?.pointsAwarded).toBe(1100);
    expect(outcomes[2]?.rank).toBe(3);
    expect(outcomes[3]?.pointsAwarded).toBe(0);
    expect(outcomes[4]?.correct).toBe(false);
    expect(outcomes[5]?.status).toBe("NOT_JOINED");

    const reveal = buildQuestionReveal(sampleQuestions[0]!, outcomes);
    expect(reveal.totalResponses).toBe(5);
    expect(reveal.correctCount).toBe(3);
    expect(reveal.distribution["o2"]).toBe(4);
    expect(reveal.distribution["o1"]).toBe(1);
  });

  it("applies all leaderboard tie-breakers and slices top 10 + self", () => {
    const tied = [
      makePlayer({
        playerId: "p2",
        nickname: "Zoe",
        score: 1000,
        fffWins: 1,
        correctCount: 1,
        totalCorrectTimeMs: 2000,
      }),
      makePlayer({
        playerId: "p1",
        nickname: "Amy",
        score: 1000,
        fffWins: 1,
        correctCount: 1,
        totalCorrectTimeMs: 2000,
      }),
      makePlayer({
        playerId: "p3",
        nickname: "Ben",
        score: 1000,
        fffWins: 2,
        correctCount: 1,
        totalCorrectTimeMs: 5000,
      }),
    ];
    const ranked = rankLeaderboard(tied);
    expect(ranked.map((r) => r.playerId)).toEqual(["p3", "p1", "p2"]);

    const many = Array.from({ length: 15 }, (_, idx) =>
      makePlayer({ playerId: `id_${idx}`, nickname: `P${idx}`, score: (15 - idx) * 100 })
    );
    const sync = buildLeaderboardSync(many, "id_12");
    expect(sync.top).toHaveLength(10);
    expect(sync.self?.playerId).toBe("id_12");
    expect(sync.self?.rank).toBe(13);
  });

  it("supports TOP_N_DECAY and AUTO fastest-finger bonus modes", () => {
    const topNProfile = createDefaultScoringProfile();
    topNProfile.fff = { mode: "TOP_N_DECAY", maxBonus: 500, topN: 5 };
    expect([1, 2, 3, 4, 5, 6].map((r) => computeFffBonus(r, 10, topNProfile))).toEqual([
      500, 400, 300, 200, 100, 0,
    ]);

    const autoProfile = createDefaultScoringProfile();
    autoProfile.fff = { mode: "AUTO", maxBonus: 500 };
    expect([1, 2, 3, 4, 5].map((r) => computeFffBonus(r, 5, autoProfile))).toEqual([
      500, 375, 250, 125, 0,
    ]);
    expect(computeFffBonus(1, 1, autoProfile)).toBe(500);
  });

  it("supports INCREASING_LIMIT and INCREASING_STEP multiplier progression", () => {
    const limitProfile = createDefaultScoringProfile();
    limitProfile.multiplier = 1;
    limitProfile.multiplierMode = "INCREASING_LIMIT";
    limitProfile.endMultiplier = 2;
    expect(resolveQuestionScoring("q1", limitProfile, 0, 5).multiplier).toBe(1);
    expect(resolveQuestionScoring("q1", limitProfile, 2, 5).multiplier).toBe(1.5);
    expect(resolveQuestionScoring("q1", limitProfile, 4, 5).multiplier).toBe(2);

    const stepProfile = createDefaultScoringProfile();
    stepProfile.multiplier = 1;
    stepProfile.multiplierMode = "INCREASING_STEP";
    stepProfile.multiplierStep = 0.5;
    expect(resolveQuestionScoring("q1", stepProfile, 0, 5).multiplier).toBe(1);
    expect(resolveQuestionScoring("q1", stepProfile, 1, 5).multiplier).toBe(1.5);
    expect(resolveQuestionScoring("q1", stepProfile, 3, 5).multiplier).toBe(2.5);

    stepProfile.overrides["q1"] = { multiplier: 4 };
    expect(resolveQuestionScoring("q1", stepProfile, 1, 5).multiplier).toBe(4);
  });
});
