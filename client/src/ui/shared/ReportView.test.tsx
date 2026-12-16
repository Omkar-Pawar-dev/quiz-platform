import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SCHEMA_VERSION, type SessionReport } from "@quiz-platform/shared";
import { ReportView } from "./ReportView.js";

describe("ReportView", () => {
  const report: SessionReport = {
    sessionId: "sess-1",
    schemaVersion: SCHEMA_VERSION,
    bankTitle: "History Quiz",
    modeId: "classic",
    createdAtMs: 1000,
    finishedAtMs: 5000,
    contestants: [
      {
        rank: 1,
        playerId: "p1",
        nickname: "Alice",
        totalScore: 1250,
        correctCount: 1,
        unansweredCount: 0,
        avgCorrectTimeMs: 1200,
        rows: [
          {
            questionId: "q1",
            prompt: "Capital of Japan?",
            type: "MULTIPLE_CHOICE",
            status: "ANSWERED",
            playerAnswerDisplay: "Tokyo",
            correctAnswerDisplay: "Tokyo",
            correct: true,
            elapsedMs: 1200,
            basePoints: 1000,
            timePoints: 1000,
            multiplier: 1,
            bonus: 250,
            pointsAwarded: 1250,
            runningTotal: 1250,
          },
        ],
      },
      {
        rank: 2,
        playerId: "p2",
        nickname: "DisconnectedDan",
        totalScore: 0,
        correctCount: 0,
        unansweredCount: 1,
        avgCorrectTimeMs: null,
        rows: [
          {
            questionId: "q1",
            prompt: "Capital of Japan?",
            type: "MULTIPLE_CHOICE",
            status: "UNANSWERED",
            playerAnswerDisplay: "",
            correctAnswerDisplay: "Tokyo",
            correct: false,
            elapsedMs: null,
            basePoints: 1000,
            timePoints: 0,
            multiplier: 1,
            bonus: 0,
            pointsAwarded: 0,
            runningTotal: 0,
          },
        ],
      },
    ],
    questionSummaries: [
      {
        questionId: "q1",
        prompt: "Capital of Japan?",
        type: "MULTIPLE_CHOICE",
        totalEligible: 2,
        answeredCount: 1,
        correctCount: 1,
        percentCorrect: 50,
        distribution: { o1: 1 },
      },
    ],
  };

  it("renders every contestant including disconnected ones and filters by nickname", () => {
    render(<ReportView report={report} viewerRole="host" />);
    expect(screen.getAllByText(/Alice/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/DisconnectedDan/).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("Filter by Nickname"), {
      target: { value: "Dan" },
    });
    expect(screen.queryByText("1250")).toBeNull();
    expect(screen.getAllByText(/DisconnectedDan/).length).toBeGreaterThan(0);
  });
});
