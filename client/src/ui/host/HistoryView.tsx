import { useEffect, useState } from "react";
import { exportAllSessionReportsToCsv, type SessionReport } from "@quiz-platform/shared";
import type { QuizDb } from "../../storage/quizDb.js";
import { ReportView } from "../shared/ReportView.js";

export interface HistoryViewProps {
  db: QuizDb;
}

function downloadBlob(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function HistoryView({ db }: HistoryViewProps) {
  const [reports, setReports] = useState<SessionReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedReport, setSelectedReport] = useState<SessionReport | null>(null);

  useEffect(() => {
    let active = true;
    void db.listReports().then((list) => {
      if (!active) return;
      setReports(list);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [db]);

  if (selectedReport) {
    return (
      <ReportView
        report={selectedReport}
        viewerRole="host"
        onClose={() => setSelectedReport(null)}
      />
    );
  }

  const handleDownloadAllJson = () => {
    if (reports.length === 0) return;
    downloadBlob(
      `quiz-history-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(reports, null, 2),
      "application/json"
    );
  };

  const handleDownloadAllCsv = () => {
    if (reports.length === 0) return;
    downloadBlob(
      `quiz-history-${new Date().toISOString().slice(0, 10)}.csv`,
      exportAllSessionReportsToCsv(reports),
      "text/csv;charset=utf-8"
    );
  };

  return (
    <div className="card">
      <div className="editor-header">
        <div>
          <h2>Previous Sessions</h2>
          <p className="editor-subtitle">
            All completed quiz reports saved locally in this browser (IndexedDB).
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={reports.length === 0}
            onClick={handleDownloadAllJson}
          >
            Download All (JSON)
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={reports.length === 0}
            onClick={handleDownloadAllCsv}
          >
            Download All (CSV)
          </button>
        </div>
      </div>

      {loading ? (
        <p style={{ color: "var(--text-muted)" }}>Loading session history...</p>
      ) : reports.length === 0 ? (
        <div className="banner-info">
          No previous sessions yet. Finish a live quiz on the Live Stage to see its report here.
        </div>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Quiz</th>
                <th>Mode</th>
                <th>Contestants</th>
                <th>Finished</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {reports.map((rep) => (
                <tr key={rep.sessionId}>
                  <td>
                    <strong>{rep.bankTitle}</strong>
                  </td>
                  <td>
                    <span className="pill">{rep.modeId}</span>
                  </td>
                  <td>{rep.contestants.length}</td>
                  <td>{new Date(rep.finishedAtMs).toLocaleString()}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setSelectedReport(rep)}
                    >
                      View Report
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
