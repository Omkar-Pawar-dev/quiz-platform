import { describe, expect, it } from "vitest";
import { uint8ToBase64 } from "../storage/quizDb.js";
import { PlayerStateStore } from "./playerStateStore.js";

describe("PlayerStateStore", () => {
  it("preserves answer lock and remaining time on reconnect WELCOME_SYNC", () => {
    const store = new PlayerStateStore();

    store.handleMessage({
      type: "QUESTION_START",
      hostNowMs: 10_000,
      modeId: "classic",
      questionIndex: 0,
      totalQuestions: 2,
      questionStartedAtMs: 10_000,
      questionEndsAtMs: 40_000,
      publicQuestion: {
        id: "q1",
        type: "TRUE_FALSE",
        prompt: "Sky is blue",
        trueLabel: "True",
        falseLabel: "False",
      },
    });

    store.markSubmitting("q1", { kind: "TRUE_FALSE", value: true });
    store.handleMessage({
      type: "ANSWER_ACK",
      questionId: "q1",
      accepted: true,
      code: "ACCEPTED",
    });
    expect(store.getState().locked).toBe(true);

    // Simulate reconnect WELCOME_SYNC while question is still active
    store.handleMessage({
      type: "WELCOME_SYNC",
      hostNowMs: 25_000,
      sessionId: "sess-1",
      modeId: "classic",
      phase: "QUESTION_ACTIVE",
      questionIndex: 0,
      totalQuestions: 2,
      questionStartedAtMs: 10_000,
      questionEndsAtMs: 40_000,
      publicQuestion: {
        id: "q1",
        type: "TRUE_FALSE",
        prompt: "Sky is blue",
        trueLabel: "True",
        falseLabel: "False",
      },
      alreadyAnswered: true,
      score: 0,
      lastOutcome: null,
      reveal: null,
      leaderboard: null,
    });

    expect(store.getState().locked).toBe(true);
    expect(store.getRemainingMs(0, 25_000)).toBe(15_000);
  });

  it("unlocks when host missed unacknowledged submission during host reload", () => {
    const store = new PlayerStateStore();
    store.markSubmitting("q1", { kind: "TRUE_FALSE", value: true });

    store.handleMessage({
      type: "WELCOME_SYNC",
      hostNowMs: 20_000,
      sessionId: "sess-1",
      modeId: "classic",
      phase: "QUESTION_ACTIVE",
      questionIndex: 0,
      totalQuestions: 1,
      questionStartedAtMs: 10_000,
      questionEndsAtMs: 40_000,
      publicQuestion: {
        id: "q1",
        type: "TRUE_FALSE",
        prompt: "Sky is blue",
        trueLabel: "True",
        falseLabel: "False",
      },
      alreadyAnswered: false,
      score: 0,
      lastOutcome: null,
      reveal: null,
      leaderboard: null,
    });

    expect(store.getState().locked).toBe(false);
  });

  it("reassembles PNG asset chunks and rejects invalid magic bytes", () => {
    const store = new PlayerStateStore();
    const readyIds: string[] = [];
    store.onAssetReady((id) => readyIds.push(id));

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);
    const b64 = uint8ToBase64(pngBytes);
    const mid = Math.floor(b64.length / 2);

    store.handleMessage({
      type: "ASSET_CHUNK",
      assetId: "img1",
      mimeType: "image/png",
      index: 1,
      total: 2,
      data: b64.slice(mid),
    });
    expect(readyIds).toEqual([]);

    store.handleMessage({
      type: "ASSET_CHUNK",
      assetId: "img1",
      mimeType: "image/png",
      index: 0,
      total: 2,
      data: b64.slice(0, mid),
    });
    expect(readyIds).toEqual(["img1"]);
    expect(store.getState().assetUrls["img1"]).toBeTruthy();

    // Corrupt header rejected
    const badB64 = uint8ToBase64(new Uint8Array([0x3c, 0x73, 0x76, 0x67])); // <svg
    store.handleMessage({
      type: "ASSET_CHUNK",
      assetId: "img-bad",
      mimeType: "image/png",
      index: 0,
      total: 1,
      data: badB64,
    });
    expect(store.getState().assetUrls["img-bad"]).toBeUndefined();
  });

  it("advances self-paced Race questions on ANSWER_ACK and locks when finished", () => {
    const store = new PlayerStateStore();

    store.handleMessage({
      type: "QUESTION_START",
      hostNowMs: 10_000,
      modeId: "race",
      questionIndex: 0,
      totalQuestions: 2,
      questionStartedAtMs: 10_000,
      questionEndsAtMs: 70_000,
      publicQuestion: {
        id: "q1",
        type: "TRUE_FALSE",
        prompt: "Q1",
        trueLabel: "True",
        falseLabel: "False",
      },
    });
    expect(store.getState().phase).toBe("RACE_ACTIVE");
    expect(store.getState().raceFinished).toBe(false);

    store.markSubmitting("q1", { kind: "TRUE_FALSE", value: true });
    store.handleMessage({
      type: "ANSWER_ACK",
      questionId: "q1",
      accepted: true,
      code: "ACCEPTED",
      nextQuestionIndex: 1,
      nextPublicQuestion: {
        id: "q2",
        type: "TRUE_FALSE",
        prompt: "Q2",
        trueLabel: "True",
        falseLabel: "False",
      },
      raceFinished: false,
    });
    expect(store.getState().questionIndex).toBe(1);
    expect(store.getState().publicQuestion?.id).toBe("q2");
    expect(store.getState().locked).toBe(false);

    store.markSubmitting("q2", { kind: "TRUE_FALSE", value: true });
    store.handleMessage({
      type: "ANSWER_ACK",
      questionId: "q2",
      accepted: true,
      code: "ACCEPTED",
      nextQuestionIndex: 2,
      nextPublicQuestion: null,
      raceFinished: true,
    });
    expect(store.getState().raceFinished).toBe(true);
    expect(store.getState().locked).toBe(true);
    expect(store.getState().publicQuestion).toBeNull();
  });
});
