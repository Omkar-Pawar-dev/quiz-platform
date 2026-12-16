import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  SCHEMA_VERSION,
  createDefaultModeSettings,
  createDefaultScoringProfile,
  type HostSessionSnapshot,
  type QuestionBank,
} from "@quiz-platform/shared";
import {
  QuizDb,
  detectImageMimeFromBytes,
  uint8ToBase64,
  validateImageAssetRecord,
} from "./quizDb.js";

describe("QuizDb", () => {
  const dbs: QuizDb[] = [];

  afterEach(async () => {
    while (dbs.length > 0) {
      const db = dbs.pop();
      if (db) {
        await db.close();
      }
    }
  });

  it("persists banks, profiles, modes, snapshots, and per-answer writes across reloads", async () => {
    const dbName = `test-db-${Math.random().toString(36).slice(2)}`;
    const db1 = new QuizDb(dbName);
    dbs.push(db1);

    const bank: QuestionBank = {
      id: "b1",
      schemaVersion: SCHEMA_VERSION,
      title: "Science",
      createdAtMs: 100,
      updatedAtMs: 100,
      questions: [
        {
          id: "q1",
          type: "TRUE_FALSE",
          prompt: "Sky is blue",
          trueLabel: "True",
          falseLabel: "False",
          correctValue: true,
        },
      ],
    };
    const profile = createDefaultScoringProfile();
    const mode = createDefaultModeSettings();

    await db1.saveQuestionBank(bank);
    await db1.saveScoringProfile(profile);
    await db1.saveModeSettings(mode);

    const snapshot: HostSessionSnapshot = {
      sessionId: "sess-1",
      roomCode: "ABCDEF",
      hostToken: "h".repeat(32),
      bank,
      scoringProfile: profile,
      modeSettings: mode,
      assetIds: [],
      orderingShuffles: {},
      phase: "QUESTION_ACTIVE",
      questionIndex: 0,
      introStartedAtMs: 1000,
      questionStartedAtMs: 4000,
      questionEndsAtMs: 34000,
      players: {},
      playerTokens: {},
      answersByQuestionId: {},
      gradedQuestionIds: [],
      createdAtMs: 1000,
      updatedAtMs: 4000,
    };
    await db1.saveSnapshot(snapshot);
    await db1.saveAnswer("sess-1", {
      playerId: "p1",
      questionId: "q1",
      payload: { kind: "TRUE_FALSE", value: true },
      receivedAtMs: 5000,
    });
    await db1.close();

    // Reopen with a new QuizDb instance (simulating page reload)
    const db2 = new QuizDb(dbName);
    dbs.push(db2);
    expect((await db2.getQuestionBank("b1"))?.title).toBe("Science");
    expect((await db2.getScoringProfile(profile.id))?.basePoints).toBe(1000);
    expect((await db2.getModeSettings(mode.id))?.timeLimitSec).toBe(30);

    const recovered = await db2.getLatestSnapshot();
    expect(recovered?.sessionId).toBe("sess-1");
    expect(recovered?.answersByQuestionId["q1"]?.["p1"]?.payload).toEqual({
      kind: "TRUE_FALSE",
      value: true,
    });
  });

  it("rejects invalid question banks, SVG uploads, and magic-byte mismatches", async () => {
    const db = new QuizDb(`test-sec-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);

    await expect(
      db.saveQuestionBank({
        id: "empty",
        schemaVersion: SCHEMA_VERSION,
        title: "Invalid",
        questions: [],
        createdAtMs: 1,
        updatedAtMs: 1,
      })
    ).rejects.toThrow();

    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(detectImageMimeFromBytes(svgBytes)).toBeNull();

    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(detectImageMimeFromBytes(pngHeader)).toBe("image/png");

    // Spoofed mimeType: JPEG header claimed as image/png
    const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    expect(
      validateImageAssetRecord({
        assetId: "a1",
        mimeType: "image/png",
        dataBase64: uint8ToBase64(jpegHeader),
        width: 100,
        height: 100,
        byteLength: jpegHeader.byteLength,
        createdAtMs: 100,
      })
    ).toBeNull();

    await expect(
      db.saveAsset({
        assetId: "a-svg",
        mimeType: "image/png",
        dataBase64: uint8ToBase64(svgBytes),
        width: 100,
        height: 100,
        byteLength: svgBytes.byteLength,
        createdAtMs: 100,
      })
    ).rejects.toThrow();
  });
});
