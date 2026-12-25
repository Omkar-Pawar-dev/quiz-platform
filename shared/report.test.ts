import { describe, expect, it } from "vitest";
import { buildPlayerScopedReport, buildSessionReport, escapeCsvCell, exportSessionReportToCsv } from "./report.js";
import { gradeRoundAnswers, createDefaultScoringProfile } from "./scoring.js";
import { SCHEMA_VERSION, type PlayerRecord, type QuestionBank } from "./types.js";

describe("report", () => {
  it("builds reports from stored outcomes, includes disconnected players, and escapes CSV formulas", () => {
    const bank: QuestionBank = {
      id: "b1",
      schemaVersion: SCHEMA_VERSION,
      title: "Geo Quiz",
      createdAtMs: 100,
      updatedAtMs: 100,
      questions: [
        {
          id: "q1",
          type: "TRUE_FALSE",
          prompt: "=CMD() injection test",
          trueLabel: "Yes",
          falseLabel: "No",
          correctValue: true,
        },
      ],
    };

    const p1: PlayerRecord = {
      playerId: "p1",
      nickname: "=Alice",
      connected: true,
      joinQuestionIndex: 0,
      score: 0,
      correctCount: 0,
      fffWins: 0,
      totalCorrectTimeMs: 0,
      outcomes: {},
    };
    const p2: PlayerRecord = {
      playerId: "p2",
      nickname: "@Bob",
      connected: false,
      joinQuestionIndex: 0,
      score: 0,
      correctCount: 0,
      fffWins: 0,
      totalCorrectTimeMs: 0,
      outcomes: {},
    };

    const scoring = createDefaultScoringProfile();
    const outcomes = gradeRoundAnswers(
      {
        question: bank.questions[0]!,
        questionIndex: 0,
        startedAtMs: 1000,
        durationMs: 10_000,
        lateGraceMs: 500,
        players: [p1, p2],
        submissionsByPlayerId: {
          p1: {
            playerId: "p1",
            questionId: "q1",
            payload: { kind: "TRUE_FALSE", value: true },
            receivedAtMs: 3000,
          },
        },
      },
      scoring
    );

    p1.outcomes["q1"] = outcomes[0]!;
    p1.score = outcomes[0]!.scoreAfter;
    p1.correctCount = 1;
    p1.fffWins = 1;
    p1.totalCorrectTimeMs = outcomes[0]!.elapsedMs ?? 0;

    p2.outcomes["q1"] = outcomes[1]!;

    const report = buildSessionReport({
      sessionId: "s1",
      bank,
      modeId: "classic",
      players: [p1, p2],
      createdAtMs: 1000,
      finishedAtMs: 5000,
    });

    expect(report.contestants).toHaveLength(2);
    expect(report.contestants[0]?.totalScore).toBe(p1.score);
    expect(report.contestants[1]?.unansweredCount).toBe(1);
    expect(report.questionSummaries[0]?.percentCorrect).toBe(50);

    const scoped = buildPlayerScopedReport(report, "p2");
    expect(scoped.contestants).toHaveLength(1);
    expect(scoped.contestants[0]?.playerId).toBe("p2");

    expect(escapeCsvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(escapeCsvCell("+cmd")).toBe("'+cmd");
    expect(escapeCsvCell("-1+1")).toBe("'-1+1");
    expect(escapeCsvCell("@evil")).toBe("'@evil");

    const csv = exportSessionReportToCsv(report);
    expect(csv).toContain("'=Alice");
    expect(csv).toContain("'@Bob");
    expect(csv).toContain("'=CMD() injection test");
  });

  it("aggregates team scores by total member average (including offline members) and adds Team CSV column", () => {
    const bank: QuestionBank = {
      id: "b2",
      schemaVersion: SCHEMA_VERSION,
      title: "Team Quiz",
      createdAtMs: 100,
      updatedAtMs: 100,
      questions: [
        {
          id: "q1",
          type: "TRUE_FALSE",
          prompt: "Water is wet",
          trueLabel: "Yes",
          falseLabel: "No",
          correctValue: true,
        },
      ],
    };

    const p1: PlayerRecord = {
      playerId: "p1",
      nickname: "Alice",
      teamId: "t1",
      connected: true,
      joinQuestionIndex: 0,
      score: 1000,
      correctCount: 1,
      fffWins: 0,
      totalCorrectTimeMs: 2000,
      outcomes: {},
    };
    const p2: PlayerRecord = {
      playerId: "p2",
      nickname: "Bob",
      teamId: "t1",
      connected: false, // disconnected member must still count in denominator
      joinQuestionIndex: 0,
      score: 0,
      correctCount: 0,
      fffWins: 0,
      totalCorrectTimeMs: 0,
      outcomes: {},
    };

    const report = buildSessionReport({
      sessionId: "s-team",
      bank,
      modeId: "classic",
      players: [p1, p2],
      createdAtMs: 100,
      finishedAtMs: 2000,
      teamConfig: { enabled: true, maxTeamSize: 4, allowSolo: true },
      teams: [{ teamId: "t1", name: "Rockets", memberIds: ["p1", "p2"] }],
    });

    expect(report.teams).toHaveLength(1);
    expect(report.teams?.[0]?.avgScore).toBe(500);
    expect(report.teams?.[0]?.memberCount).toBe(2);
    expect(report.contestants[0]?.teamName).toBe("Rockets");

    const csv = exportSessionReportToCsv(report);
    expect(csv.split("\r\n")[0]).toContain("Team");
    expect(csv).toContain("Rockets");
  });
});
