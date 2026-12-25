import { buildQuestionReveal, rankLeaderboard, rankTeamLeaderboard } from "./scoring.js";
import {
  SCHEMA_VERSION,
  type AnswerPayload,
  type GradedQuestionOutcome,
  type PlayerRecord,
  type Question,
  type QuestionBank,
  type ReportContestantQuestionRow,
  type ReportContestantSummary,
  type ReportQuestionSummary,
  type SessionReport,
  type TeamConfig,
  type TeamRecord,
} from "./types.js";

const FORMULA_PREFIX_RE = /^[=+\-@]/;

/**
 * Escapes a CSV cell safely, neutralizing formula-injection prefixes
 * (=, +, -, @) on text values and quoting per RFC 4180.
 */
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "TRUE" : "FALSE";
  }
  let text = value;
  if (FORMULA_PREFIX_RE.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text) || text.startsWith(" ") || text.endsWith(" ")) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function formatAnswerPayload(question: Question, payload: AnswerPayload | null): string {
  if (!payload) {
    return "";
  }
  switch (payload.kind) {
    case "MULTIPLE_CHOICE":
    case "IMAGE_BASED": {
      if (question.type === "MULTIPLE_CHOICE" || question.type === "IMAGE_BASED") {
        const opt = question.options.find((o) => o.id === payload.optionId);
        return opt ? opt.text : payload.optionId;
      }
      return payload.optionId;
    }
    case "TRUE_FALSE": {
      if (question.type === "TRUE_FALSE") {
        return payload.value ? question.trueLabel : question.falseLabel;
      }
      return payload.value ? "TRUE" : "FALSE";
    }
    case "FILL_IN_THE_BLANK":
      return payload.text;
    case "ORDERING": {
      if (question.type === "ORDERING") {
        const byId = new Map(question.items.map((item) => [item.id, item.label]));
        return payload.orderedIds.map((id) => byId.get(id) ?? id).join(" -> ");
      }
      return payload.orderedIds.join(" -> ");
    }
    case "NUMERIC": {
      if (question.type === "NUMERIC" && question.unit) {
        return `${payload.value} ${question.unit}`;
      }
      return String(payload.value);
    }
  }
}

export function formatCorrectAnswer(question: Question): string {
  switch (question.type) {
    case "MULTIPLE_CHOICE":
    case "IMAGE_BASED": {
      const opt = question.options.find((o) => o.id === question.correctOptionId);
      return opt ? opt.text : question.correctOptionId;
    }
    case "TRUE_FALSE":
      return question.correctValue ? question.trueLabel : question.falseLabel;
    case "FILL_IN_THE_BLANK":
      return question.acceptedAnswers.join(" | ");
    case "ORDERING": {
      const byId = new Map(question.items.map((item) => [item.id, item.label]));
      return question.correctOrderIds.map((id) => byId.get(id) ?? id).join(" -> ");
    }
    case "NUMERIC": {
      const tol = question.tolerance > 0 ? ` (±${question.tolerance})` : "";
      const unit = question.unit ? ` ${question.unit}` : "";
      return `${question.targetValue}${unit}${tol}`;
    }
  }
}

export function buildSessionReport(params: {
  sessionId: string;
  bank: QuestionBank;
  modeId: string;
  players: PlayerRecord[];
  createdAtMs: number;
  finishedAtMs: number;
  teamConfig?: TeamConfig;
  teams?: TeamRecord[];
}): SessionReport {
  const ranked = rankLeaderboard(params.players);
  const playerById = new Map(params.players.map((p) => [p.playerId, p]));
  const teamNameById = new Map(
    (params.teams ?? []).map((t) => [t.teamId, t.name])
  );
  const hasTeams = Boolean(params.teamConfig?.enabled && params.teams && params.teams.length > 0);
  const rankedTeams =
    hasTeams && params.teams
      ? rankTeamLeaderboard(params.teams, params.players)
      : undefined;

  const contestants: ReportContestantSummary[] = ranked.map((entry) => {
    const player = playerById.get(entry.playerId)!;
    const rows: ReportContestantQuestionRow[] = [];
    let unansweredCount = 0;
    let correctTimeSum = 0;
    let correctTimeCount = 0;
    let runningFallback = 0;

    for (const question of params.bank.questions) {
      const outcome: GradedQuestionOutcome | undefined = player.outcomes[question.id];
      const status = outcome?.status ?? "NOT_JOINED";
      if (status === "UNANSWERED") {
        unansweredCount += 1;
      }
      if (outcome?.correct && outcome.elapsedMs !== null) {
        correctTimeSum += outcome.elapsedMs;
        correctTimeCount += 1;
      }
      const runningTotal = outcome ? outcome.scoreAfter : runningFallback;
      runningFallback = runningTotal;

      rows.push({
        questionId: question.id,
        prompt: question.prompt,
        type: question.type,
        status,
        playerAnswerDisplay: outcome ? formatAnswerPayload(question, outcome.payload) : "",
        correctAnswerDisplay: formatCorrectAnswer(question),
        correct: outcome?.correct ?? false,
        elapsedMs: outcome?.elapsedMs ?? null,
        basePoints: outcome?.basePoints ?? 0,
        timePoints: outcome?.timePoints ?? 0,
        multiplier: outcome?.multiplier ?? 1,
        bonus: outcome?.bonus ?? 0,
        pointsAwarded: outcome?.pointsAwarded ?? 0,
        runningTotal,
      });
    }

    const teamName =
      hasTeams && player.teamId ? teamNameById.get(player.teamId) : undefined;
    return {
      rank: entry.rank,
      playerId: player.playerId,
      nickname: player.nickname,
      ...(teamName ? { teamName } : {}),
      totalScore: player.score,
      correctCount: player.correctCount,
      unansweredCount,
      avgCorrectTimeMs:
        correctTimeCount > 0 ? Math.round(correctTimeSum / correctTimeCount) : null,
      rows,
    };
  });

  const questionSummaries: ReportQuestionSummary[] = params.bank.questions.map((question) => {
    const outcomesForQ: GradedQuestionOutcome[] = [];
    let totalEligible = 0;
    for (const player of params.players) {
      const outcome = player.outcomes[question.id];
      if (outcome && outcome.status !== "NOT_JOINED") {
        totalEligible += 1;
        outcomesForQ.push(outcome);
      }
    }
    const reveal = buildQuestionReveal(question, outcomesForQ);
    const percentCorrect =
      totalEligible > 0 ? Math.round((reveal.correctCount / totalEligible) * 1000) / 10 : 0;
    return {
      questionId: question.id,
      prompt: question.prompt,
      type: question.type,
      totalEligible,
      answeredCount: reveal.totalResponses,
      correctCount: reveal.correctCount,
      percentCorrect,
      distribution: reveal.distribution,
    };
  });

  return {
    sessionId: params.sessionId,
    schemaVersion: SCHEMA_VERSION,
    bankTitle: params.bank.title,
    modeId: params.modeId,
    createdAtMs: params.createdAtMs,
    finishedAtMs: params.finishedAtMs,
    ...(params.teamConfig?.enabled ? { teamConfig: params.teamConfig } : {}),
    ...(rankedTeams ? { teams: rankedTeams } : {}),
    contestants,
    questionSummaries,
  };
}

export function buildPlayerScopedReport(report: SessionReport, playerId: string): SessionReport {
  return {
    ...report,
    contestants: report.contestants.filter((c) => c.playerId === playerId),
  };
}

export function exportSessionReportToCsv(
  report: SessionReport,
  filterPlayerId?: string
): string {
  const includeTeam = Boolean(report.teamConfig?.enabled);
  const headers = [
    "Rank",
    "Nickname",
    ...(includeTeam ? ["Team"] : []),
    "Player ID",
    "Question #",
    "Prompt",
    "Type",
    "Status",
    "Player Answer",
    "Correct Answer",
    "Correct",
    "Time (ms)",
    "Base Points",
    "Time Points",
    "Multiplier",
    "Bonus",
    "Points Awarded",
    "Running Total",
  ];
  const lines: string[] = [headers.map((h) => escapeCsvCell(h)).join(",")];
  const contestants = filterPlayerId
    ? report.contestants.filter((c) => c.playerId === filterPlayerId)
    : report.contestants;

  for (const contestant of contestants) {
    contestant.rows.forEach((row, idx) => {
      lines.push(
        [
          contestant.rank,
          contestant.nickname,
          ...(includeTeam ? [contestant.teamName ?? "Solo"] : []),
          contestant.playerId,
          idx + 1,
          row.prompt,
          row.type,
          row.status,
          row.playerAnswerDisplay,
          row.correctAnswerDisplay,
          row.correct,
          row.elapsedMs,
          row.basePoints,
          row.timePoints,
          row.multiplier,
          row.bonus,
          row.pointsAwarded,
          row.runningTotal,
        ]
          .map((cell) => escapeCsvCell(cell))
          .join(",")
      );
    });
  }
  return lines.join("\r\n");
}

export function exportAllSessionReportsToCsv(reports: SessionReport[]): string {
  const headers = [
    "Session ID",
    "Quiz Title",
    "Mode",
    "Finished At",
    "Rank",
    "Nickname",
    "Player ID",
    "Question #",
    "Prompt",
    "Type",
    "Status",
    "Player Answer",
    "Correct Answer",
    "Correct",
    "Time (ms)",
    "Base Points",
    "Time Points",
    "Multiplier",
    "Bonus",
    "Points Awarded",
    "Running Total",
  ];
  const lines: string[] = [headers.map((h) => escapeCsvCell(h)).join(",")];
  for (const report of reports) {
    const finishedAt = new Date(report.finishedAtMs).toISOString();
    for (const contestant of report.contestants) {
      contestant.rows.forEach((row, idx) => {
        lines.push(
          [
            report.sessionId,
            report.bankTitle,
            report.modeId,
            finishedAt,
            contestant.rank,
            contestant.nickname,
            contestant.playerId,
            idx + 1,
            row.prompt,
            row.type,
            row.status,
            row.playerAnswerDisplay,
            row.correctAnswerDisplay,
            row.correct,
            row.elapsedMs,
            row.basePoints,
            row.timePoints,
            row.multiplier,
            row.bonus,
            row.pointsAwarded,
            row.runningTotal,
          ]
            .map((cell) => escapeCsvCell(cell))
            .join(",")
        );
      });
    }
  }
  return lines.join("\r\n");
}
