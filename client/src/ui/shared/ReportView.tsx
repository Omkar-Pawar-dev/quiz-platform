import { useMemo, useState } from "react";
import {
  exportSessionReportToCsv,
  type SessionReport,
} from "@quiz-platform/shared";

export interface ReportViewProps {
  report: SessionReport;
  viewerRole: "host" | "player";
  viewerPlayerId?: string;
  onClose?: () => void;
}

export function ReportView({ report, viewerRole, viewerPlayerId, onClose }: ReportViewProps) {
  const [search, setSearch] = useState("");
  const [selectedContestantId, setSelectedContestantId] = useState<string>(
    viewerRole === "player" && viewerPlayerId ? viewerPlayerId : "all"
  );

  const visibleContestants = useMemo(() => {
    const query = search.trim().toLowerCase();
    return report.contestants.filter((c) => {
      if (selectedContestantId !== "all" && c.playerId !== selectedContestantId) {
        return false;
      }
      if (query.length > 0 && !c.nickname.toLowerCase().includes(query)) {
        return false;
      }
      return true;
    });
  }, [report.contestants, search, selectedContestantId]);

  const handleDownloadCsv = () => {
    const filterPid = selectedContestantId !== "all" ? selectedContestantId : undefined;
    const csv = exportSessionReportToCsv(report, filterPid);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `quiz-report-${report.sessionId}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="card">
      <div className="editor-header no-print">
        <div>
          <h2>Detailed Session Report</h2>
          <p className="editor-subtitle">
            {report.bankTitle} — Mode: {report.modeId} — {report.contestants.length} contestant(s)
          </p>
        </div>
        <div className="row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadCsv}>
            Export CSV
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.print()}>
            Print Report
          </button>
          {onClose && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>
              Back
            </button>
          )}
        </div>
      </div>

      <div className="row no-print" style={{ marginBottom: 14 }}>
        <div className="field" style={{ flex: "1 1 200px", marginBottom: 0 }}>
          <label htmlFor="report-search">Filter by Nickname</label>
          <input
            id="report-search"
            type="text"
            placeholder="Search contestant..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="field" style={{ flex: "1 1 200px", marginBottom: 0 }}>
          <label htmlFor="report-player-select">Contestant</label>
          <select
            id="report-player-select"
            value={selectedContestantId}
            onChange={(e) => setSelectedContestantId(e.target.value)}
          >
            <option value="all">All Contestants ({report.contestants.length})</option>
            {report.contestants.map((c) => (
              <option key={c.playerId} value={c.playerId}>
                #{c.rank} {c.nickname} ({c.totalScore} pts)
              </option>
            ))}
          </select>
        </div>
      </div>

      {report.teamConfig?.enabled && report.teams && report.teams.length > 0 && (
        <>
          <h3>Team Standings (Average Score)</h3>
          <div className="table-scroll" style={{ marginBottom: 18 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Team</th>
                  <th>Avg Score</th>
                  <th>Total Score</th>
                  <th>Members</th>
                </tr>
              </thead>
              <tbody>
                {report.teams.map((t) => (
                  <tr key={t.teamId}>
                    <td>#{t.rank}</td>
                    <td>{t.name}</td>
                    <td><strong>{t.avgScore}</strong></td>
                    <td>{t.totalScore}</td>
                    <td>{t.memberCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <h3>Per-Contestant Summary</h3>
      <div className="table-scroll" style={{ marginBottom: 18 }}>
        <table className="data-table">
          <thead>
            <tr>
              <th>Rank</th>
              <th>Nickname</th>
              {report.teamConfig?.enabled && <th>Team</th>}
              <th>Total Score</th>
              <th>Correct</th>
              <th>Unanswered</th>
              <th>Avg Correct Time</th>
            </tr>
          </thead>
          <tbody>
            {visibleContestants.map((c) => (
              <tr key={c.playerId}>
                <td>#{c.rank}</td>
                <td>{c.nickname}</td>
                {report.teamConfig?.enabled && <td>{c.teamName ?? "Solo"}</td>}
                <td>
                  <strong>{c.totalScore}</strong>
                </td>
                <td>{c.correctCount}</td>
                <td>{c.unansweredCount}</td>
                <td>
                  {c.avgCorrectTimeMs !== null
                    ? `${(c.avgCorrectTimeMs / 1000).toFixed(2)}s`
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Per-Question Breakdown</h3>
      {visibleContestants.map((contestant) => (
        <div key={contestant.playerId} className="card-subtle" style={{ marginBottom: 12 }}>
          <div className="row-between" style={{ marginBottom: 8 }}>
            <strong>
              #{contestant.rank} {contestant.nickname}
            </strong>
            <span className="pill">{contestant.totalScore} pts</span>
          </div>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Prompt</th>
                  <th>Answer</th>
                  <th>Correct Answer</th>
                  <th>Status</th>
                  <th>Time</th>
                  <th>Base</th>
                  <th>Time Pts</th>
                  <th>Mult</th>
                  <th>Bonus</th>
                  <th>Earned</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {contestant.rows.map((row, idx) => (
                  <tr key={row.questionId}>
                    <td>{idx + 1}</td>
                    <td>{row.prompt}</td>
                    <td>{row.playerAnswerDisplay || "—"}</td>
                    <td>{row.correctAnswerDisplay}</td>
                    <td>
                      <span className={`pill ${row.correct ? "ok" : row.status === "ANSWERED" ? "bad" : ""}`}>
                        {row.status === "ANSWERED"
                          ? row.correct
                            ? "Correct"
                            : "Wrong"
                          : row.status}
                      </span>
                    </td>
                    <td>{row.elapsedMs !== null ? `${(row.elapsedMs / 1000).toFixed(2)}s` : "—"}</td>
                    <td>{row.basePoints}</td>
                    <td>{row.timePoints}</td>
                    <td>{row.multiplier}x</td>
                    <td>{row.bonus}</td>
                    <td>+{row.pointsAwarded}</td>
                    <td>
                      <strong>{row.runningTotal}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}

      <h3>Question Accuracy & Distribution</h3>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Prompt</th>
              <th>Type</th>
              <th>Eligible</th>
              <th>Answered</th>
              <th>% Correct</th>
              <th>Distribution</th>
            </tr>
          </thead>
          <tbody>
            {report.questionSummaries.map((qs, idx) => (
              <tr key={qs.questionId}>
                <td>{idx + 1}</td>
                <td>{qs.prompt}</td>
                <td>{qs.type}</td>
                <td>{qs.totalEligible}</td>
                <td>{qs.answeredCount}</td>
                <td>{qs.percentCorrect}%</td>
                <td>
                  {Object.entries(qs.distribution)
                    .map(([k, count]) => `${k}: ${count}`)
                    .join(", ") || "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
