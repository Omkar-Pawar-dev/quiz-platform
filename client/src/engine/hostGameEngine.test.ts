import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  type DataChannelMessage,
  SCHEMA_VERSION,
  createDefaultModeSettings,
  createDefaultScoringProfile,
  type QuestionBank,
} from "@quiz-platform/shared";
import { QuizDb } from "../storage/quizDb.js";
import { type HostEngineTransport, HostGameEngine } from "./hostGameEngine.js";

class MockTransport implements HostEngineTransport {
  private openHandlers = new Set<(pid: string, nick: string) => void>();
  private closeHandlers = new Set<(pid: string) => void>();
  private msgHandlers = new Set<(pid: string, msg: DataChannelMessage) => void>();
  public sent: Array<{ playerId: string; msg: DataChannelMessage }> = [];

  public onPeerOpen(h: (pid: string, nick: string) => void): () => void {
    this.openHandlers.add(h);
    return () => this.openHandlers.delete(h);
  }
  public onPeerDisconnected(h: (pid: string) => void): () => void {
    this.closeHandlers.add(h);
    return () => this.closeHandlers.delete(h);
  }
  public onDataMessage(h: (pid: string, msg: DataChannelMessage) => void): () => void {
    this.msgHandlers.add(h);
    return () => this.msgHandlers.delete(h);
  }
  public sendToPeer(playerId: string, msg: DataChannelMessage): boolean {
    this.sent.push({ playerId, msg });
    return true;
  }
  public async broadcastBatched(
    playerIds: string[],
    buildMessage: (pid: string) => DataChannelMessage | null
  ): Promise<void> {
    for (const pid of playerIds) {
      const msg = buildMessage(pid);
      if (msg) this.sent.push({ playerId: pid, msg });
    }
  }
  public getOpenPeerIds(): string[] {
    return [];
  }
  public simulateOpen(pid: string, nick: string): void {
    for (const h of this.openHandlers) h(pid, nick);
  }
  public simulateMsg(pid: string, msg: DataChannelMessage): void {
    for (const h of this.msgHandlers) h(pid, msg);
  }
}

const sampleBank: QuestionBank = {
  id: "bank-1",
  schemaVersion: SCHEMA_VERSION,
  title: "Engine Test Quiz",
  createdAtMs: 1000,
  updatedAtMs: 1000,
  questions: [
    {
      id: "q1",
      type: "TRUE_FALSE",
      prompt: "Earth is round",
      trueLabel: "True",
      falseLabel: "False",
      correctValue: true,
    },
  ],
};

describe("HostGameEngine", () => {
  const dbs: QuizDb[] = [];

  afterEach(async () => {
    while (dbs.length > 0) {
      const db = dbs.pop();
      if (db) await db.close();
    }
  });

  it("runs full state machine, prevents duplicate/late answers, and preserves deadline across refresh", async () => {
    let now = 10_000;
    const dbName = `engine-test-${Math.random().toString(36).slice(2)}`;
    const db = new QuizDb(dbName);
    dbs.push(db);

    const transport = new MockTransport();
    const mode = createDefaultModeSettings();
    mode.introMs = 20;
    mode.timeLimitSec = 10;

    const engine = new HostGameEngine({
      db,
      transport,
      bank: sampleBank,
      scoringProfile: createDefaultScoringProfile(),
      modeSettings: mode,
      roomCode: "ABCDEF",
      hostToken: "h".repeat(32),
      nowFn: () => now,
    });

    transport.simulateOpen("p1", "Alice");
    transport.simulateOpen("p2", "Bob");

    await engine.startGame();
    expect(engine.getStateView().phase).toBe("QUESTION_INTRO");

    now += 30;
    await new Promise((r) => setTimeout(r, 50));
    expect(engine.getStateView().phase).toBe("QUESTION_ACTIVE");
    const deadline = engine.getStateView().questionEndsAtMs!;
    expect(deadline).toBe(10_030 + 10_000);

    // p1 answers -> persisted before ACK
    now += 1000;
    await engine.handleDataMessage("p1", {
      type: "SUBMIT_ANSWER",
      questionId: "q1",
      payload: { kind: "TRUE_FALSE", value: true },
      clientSentAtMs: now,
    });
    expect(
      transport.sent.some((s) => s.playerId === "p1" && s.msg.type === "ANSWER_ACK" && s.msg.accepted)
    ).toBe(true);

    // Duplicate from p1 rejected
    await engine.handleDataMessage("p1", {
      type: "SUBMIT_ANSWER",
      questionId: "q1",
      payload: { kind: "TRUE_FALSE", value: false },
      clientSentAtMs: now,
    });
    expect(
      transport.sent.some(
        (s) => s.playerId === "p1" && s.msg.type === "ANSWER_ACK" && s.msg.code === "DUPLICATE"
      )
    ).toBe(true);

    // Simulate host refresh mid-question: restore from IndexedDB snapshot
    engine.dispose();
    const snapshot = await db.getLatestSnapshot();
    expect(snapshot).not.toBeNull();
    const transport2 = new MockTransport();
    const restored = await HostGameEngine.restoreFromSnapshot(
      snapshot!,
      db,
      transport2,
      () => now
    );
    expect(restored.getStateView().phase).toBe("QUESTION_ACTIVE");
    expect(restored.getStateView().questionEndsAtMs).toBe(deadline);
    expect(restored.getStateView().answeredCount).toBe(1);

    // p2 answers -> classic mode ends round early because all connected eligible answered
    now += 1000;
    await restored.handleDataMessage("p2", {
      type: "SUBMIT_ANSWER",
      questionId: "q1",
      payload: { kind: "TRUE_FALSE", value: false },
      clientSentAtMs: now,
    });
    expect(restored.getStateView().phase).toBe("QUESTION_REVEAL");

    await restored.showLeaderboard();
    expect(restored.getStateView().phase).toBe("LEADERBOARD");

    await restored.nextQuestion();
    expect(restored.getStateView().phase).toBe("PODIUM");
    expect(restored.getStateView().lastReport?.contestants).toHaveLength(2);
    expect((await db.listReports())).toHaveLength(1);

    // Play again resets scores/answers, keeps players and old report
    await restored.playAgain();
    expect(restored.getStateView().phase).toBe("LOBBY");
    expect(restored.getStateView().players.every((p) => p.score === 0)).toBe(true);
    expect((await db.listReports())).toHaveLength(1);

    restored.dispose();
  });
});
