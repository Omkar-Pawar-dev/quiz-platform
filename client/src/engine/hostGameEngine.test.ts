import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  type DataChannelMessage,
  SCHEMA_VERSION,
  createDefaultModeSettings,
  createDefaultRaceModeSettings,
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

  it("runs self-paced Race to Finish with mid-race reconnect and auto-completion", async () => {
    let now = 50_000;
    const db = new QuizDb(`race-engine-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);

    const raceBank: QuestionBank = {
      ...sampleBank,
      questions: [
        ...sampleBank.questions,
        {
          id: "q2",
          type: "TRUE_FALSE",
          prompt: "2 + 2 = 4",
          trueLabel: "True",
          falseLabel: "False",
          correctValue: true,
        },
      ],
    };

    const transport = new MockTransport();
    const mode = createDefaultRaceModeSettings("race-test", now);
    mode.timeLimitSec = 60;
    mode.options.totalTimeLimitSec = 60;

    const engine = new HostGameEngine({
      db,
      transport,
      bank: raceBank,
      scoringProfile: createDefaultScoringProfile(),
      modeSettings: mode,
      roomCode: "RACE01",
      hostToken: "r".repeat(32),
      nowFn: () => now,
    });

    transport.simulateOpen("p1", "Fast");
    transport.simulateOpen("p2", "Steady");

    await engine.startGame();
    expect(engine.getStateView().phase).toBe("RACE_ACTIVE");
    const raceDeadline = engine.getStateView().questionEndsAtMs!;
    expect(raceDeadline).toBe(50_000 + 60_000);

    // Fast answers Q1 -> receives Q2 inside ANSWER_ACK while Steady stays on Q1
    now += 5_000;
    await engine.handleDataMessage("p1", {
      type: "SUBMIT_ANSWER",
      questionId: "q1",
      payload: { kind: "TRUE_FALSE", value: true },
      clientSentAtMs: now,
    });
    const p1Ack1 = transport.sent
      .filter((s) => s.playerId === "p1" && s.msg.type === "ANSWER_ACK")
      .pop()?.msg;
    expect(p1Ack1?.type === "ANSWER_ACK" && p1Ack1.accepted).toBe(true);
    expect(p1Ack1?.type === "ANSWER_ACK" && p1Ack1.nextPublicQuestion?.id).toBe("q2");
    expect(p1Ack1?.type === "ANSWER_ACK" && p1Ack1.raceFinished).toBe(false);

    // Fast reconnects mid-race -> WELCOME_SYNC restores Q2 and global deadline
    await engine.handleDataMessage("p1", { type: "PLAYER_HELLO", clientSentAtMs: now });
    const p1Sync = transport.sent
      .filter((s) => s.playerId === "p1" && s.msg.type === "WELCOME_SYNC")
      .pop()?.msg;
    expect(p1Sync?.type === "WELCOME_SYNC" && p1Sync.phase).toBe("RACE_ACTIVE");
    expect(p1Sync?.type === "WELCOME_SYNC" && p1Sync.publicQuestion?.id).toBe("q2");
    expect(p1Sync?.type === "WELCOME_SYNC" && p1Sync.questionEndsAtMs).toBe(raceDeadline);

    // Fast answers Q2 -> marked finished, race stays active waiting for Steady
    now += 5_000;
    await engine.handleDataMessage("p1", {
      type: "SUBMIT_ANSWER",
      questionId: "q2",
      payload: { kind: "TRUE_FALSE", value: true },
      clientSentAtMs: now,
    });
    expect(engine.getStateView().phase).toBe("RACE_ACTIVE");
    expect(engine.getStateView().raceFinishedCount).toBe(1);

    // Steady answers Q1 and Q2 -> race automatically finishes to PODIUM
    now += 10_000;
    await engine.handleDataMessage("p2", {
      type: "SUBMIT_ANSWER",
      questionId: "q1",
      payload: { kind: "TRUE_FALSE", value: true },
      clientSentAtMs: now,
    });
    now += 10_000;
    await engine.handleDataMessage("p2", {
      type: "SUBMIT_ANSWER",
      questionId: "q2",
      payload: { kind: "TRUE_FALSE", value: false },
      clientSentAtMs: now,
    });

    expect(engine.getStateView().phase).toBe("PODIUM");
    expect(engine.getStateView().lastReport?.modeId).toBe("race");
    expect(engine.getStateView().lastReport?.contestants).toHaveLength(2);
    expect(
      transport.sent.some((s) => s.msg.type === "GAME_OVER")
    ).toBe(true);

    engine.dispose();
  });

  it("manages lobby teams atomically, blocks solo when allowSolo is false, locks on start, and keeps teams on Play Again", async () => {
    let now = 1_000;
    const db = new QuizDb(`team-engine-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);
    const transport = new MockTransport();
    const mode = createDefaultModeSettings();
    mode.introMs = 10;
    mode.timeLimitSec = 10;

    const engine = new HostGameEngine({
      db,
      transport,
      bank: sampleBank,
      scoringProfile: createDefaultScoringProfile(),
      modeSettings: mode,
      roomCode: "TEAM01",
      hostToken: "t".repeat(32),
      teamConfig: { enabled: true, maxTeamSize: 2, allowSolo: false },
      nowFn: () => now,
    });

    transport.simulateOpen("p1", "Alice");
    transport.simulateOpen("p2", "Bob");
    transport.simulateOpen("p3", "Cara");

    // p1 creates "Alpha"; p2 tries duplicate "alpha" -> error
    await engine.handleDataMessage("p1", { type: "CREATE_TEAM", name: "Alpha" });
    await engine.handleDataMessage("p2", { type: "CREATE_TEAM", name: "alpha" });
    expect(
      transport.sent.some((s) => s.playerId === "p2" && s.msg.type === "TEAM_ERROR")
    ).toBe(true);
    expect(engine.getStateView().teams).toHaveLength(1);

    const alphaId = engine.getStateView().teams[0]!.teamId;
    await engine.handleDataMessage("p2", { type: "JOIN_TEAM", teamId: alphaId });
    // Third player exceeds maxTeamSize=2
    await engine.handleDataMessage("p3", { type: "JOIN_TEAM", teamId: alphaId });
    expect(engine.getStateView().teams[0]!.memberIds).toEqual(["p1", "p2"]);
    expect(engine.getStateView().soloConnectedCount).toBe(1);

    // Start blocked while allowSolo=false and p3 is solo
    await engine.startGame();
    expect(engine.getStateView().phase).toBe("LOBBY");

    // p3 creates Beta -> auto-deletes empty teams if someone leaves
    await engine.handleDataMessage("p3", { type: "CREATE_TEAM", name: "Beta" });
    expect(engine.getStateView().soloConnectedCount).toBe(0);
    await engine.handleDataMessage("p3", { type: "LEAVE_TEAM" });
    expect(engine.getStateView().teams.map((t) => t.name)).toEqual(["Alpha"]);
    await engine.handleDataMessage("p3", { type: "CREATE_TEAM", name: "Beta" });

    // Start succeeds -> teams locked
    await engine.startGame();
    expect(engine.getStateView().phase).toBe("QUESTION_INTRO");
    await engine.handleDataMessage("p3", { type: "LEAVE_TEAM" });
    expect(engine.getStateView().teams.map((t) => t.name)).toEqual(["Alpha", "Beta"]);

    // Fast-forward to PODIUM and Play Again -> teams remain intact
    now += 20;
    await new Promise((r) => setTimeout(r, 30));
    await engine.endQuestionEarly();
    await engine.showLeaderboard();
    await engine.nextQuestion();
    expect(engine.getStateView().phase).toBe("PODIUM");
    await engine.playAgain();
    expect(engine.getStateView().phase).toBe("LOBBY");
    expect(engine.getStateView().teams.map((t) => t.name)).toEqual(["Alpha", "Beta"]);

    engine.dispose();
  });
});
