import { useState } from "react";
import {
  type ClassicModeOptions,
  type ModeSettings,
  type QuestionBank,
  createDefaultModeSettings,
  listQuizModes,
  validateModeSettings,
} from "@quiz-platform/shared";
import type { QuizDb } from "../../storage/quizDb.js";

export interface ModeEditorProps {
  db: QuizDb;
  settingsList: ModeSettings<unknown>[];
  selectedModeSettingsId: string | null;
  activeBank: QuestionBank | null;
  onSelectModeSettings: (id: string) => void;
  onModeSettingsChanged: (next: ModeSettings<unknown>[], selectId?: string) => void;
}

export function ModeEditor({
  db,
  settingsList,
  selectedModeSettingsId,
  activeBank,
  onSelectModeSettings,
  onModeSettingsChanged,
}: ModeEditorProps) {
  const active = settingsList.find((m) => m.id === selectedModeSettingsId) ?? settingsList[0] ?? null;
  const [draft, setDraft] = useState<ModeSettings<unknown>>(() =>
    active
      ? (JSON.parse(JSON.stringify(active)) as ModeSettings<unknown>)
      : createDefaultModeSettings()
  );
  const [sourceId, setSourceId] = useState<string | null>(active?.id ?? null);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  if (active && active.id !== sourceId) {
    setDraft(JSON.parse(JSON.stringify(active)) as ModeSettings<unknown>);
    setSourceId(active.id);
    setErrors([]);
    setNotice(null);
  }

  const modes = listQuizModes();
  const classicOpts = (draft.options ?? { allowEarlyEnd: true }) as ClassicModeOptions;

  const handleSave = async () => {
    setErrors([]);
    setNotice(null);
    const candidate: ModeSettings<unknown> = {
      ...draft,
      updatedAtMs: Date.now(),
    };
    const res = validateModeSettings(candidate);
    if (!res.valid) {
      setErrors(res.errors);
      return;
    }
    await db.saveModeSettings(res.settings);
    const next = await db.listModeSettings();
    setDraft(res.settings);
    setSourceId(res.settings.id);
    onModeSettingsChanged(next, res.settings.id);
    setNotice("Mode settings saved (question sheet untouched).");
  };

  const handleNewMode = () => {
    const fresh = createDefaultModeSettings(`mode_${Date.now()}`);
    fresh.name = "Custom Mode Rules";
    setDraft(fresh);
    setSourceId(fresh.id);
    setErrors([]);
    setNotice("Editing new mode settings.");
  };

  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Mode & Timing Editor</h2>
          <p style={{ margin: "4px 0 0", color: "var(--text-muted)", fontSize: "0.9rem" }}>
            Configure game mode, timers, intro duration, and late grace window without modifying any question sheet.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleNewMode}>
          + New Mode Preset
        </button>
      </div>

      {errors.length > 0 && (
        <div className="banner-error" role="alert">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {errors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}
      {notice && <div className="banner-info">{notice}</div>}

      <div className="row">
        <div className="field" style={{ flex: "1 1 200px" }}>
          <label htmlFor="mode-preset-select">Saved Presets</label>
          <select
            id="mode-preset-select"
            value={active?.id ?? ""}
            onChange={(e) => {
              onSelectModeSettings(e.target.value);
              const found = settingsList.find((m) => m.id === e.target.value);
              if (found) {
                setDraft(JSON.parse(JSON.stringify(found)) as ModeSettings<unknown>);
                setSourceId(found.id);
              }
            }}
          >
            {settingsList.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ flex: "2 1 220px" }}>
          <label htmlFor="mode-name">Preset Name</label>
          <input
            id="mode-name"
            type="text"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </div>
        <div className="field" style={{ flex: "1 1 160px" }}>
          <label htmlFor="mode-id-select">Quiz Mode</label>
          <select
            id="mode-id-select"
            value={draft.modeId}
            onChange={(e) => setDraft({ ...draft, modeId: e.target.value })}
          >
            {modes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="row">
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="time-limit-sec">Default Time Limit (5–300 sec)</label>
          <input
            id="time-limit-sec"
            type="number"
            min={5}
            max={300}
            value={draft.timeLimitSec}
            onChange={(e) => setDraft({ ...draft, timeLimitSec: Number(e.target.value) })}
          />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="intro-ms">Question Intro (ms)</label>
          <input
            id="intro-ms"
            type="number"
            min={0}
            max={30000}
            step={500}
            value={draft.introMs}
            onChange={(e) => setDraft({ ...draft, introMs: Number(e.target.value) })}
          />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="grace-ms">Late Grace (ms)</label>
          <input
            id="grace-ms"
            type="number"
            min={0}
            max={10000}
            step={100}
            value={draft.lateGraceMs}
            onChange={(e) => setDraft({ ...draft, lateGraceMs: Number(e.target.value) })}
          />
        </div>
      </div>

      <label className="row" style={{ marginBottom: 14 }}>
        <input
          type="checkbox"
          checked={Boolean(classicOpts.allowEarlyEnd)}
          onChange={(e) =>
            setDraft({
              ...draft,
              options: { ...classicOpts, allowEarlyEnd: e.target.checked },
            })
          }
        />
        End round early once all connected eligible players answer
      </label>

      {activeBank && activeBank.questions.length > 0 && (
        <div className="card-subtle" style={{ marginBottom: 14 }}>
          <strong>Per-Question Time Overrides ({activeBank.title})</strong>
          <div className="table-scroll" style={{ marginTop: 8 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Time Limit (sec)</th>
                </tr>
              </thead>
              <tbody>
                {activeBank.questions.map((q, idx) => (
                  <tr key={q.id}>
                    <td>
                      #{idx + 1}: {q.prompt.slice(0, 60) || "(Untitled)"}
                    </td>
                    <td>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        placeholder={String(draft.timeLimitSec)}
                        value={draft.perQuestionTimeLimitSec[q.id] ?? ""}
                        onChange={(e) => {
                          const nextPerQ = { ...draft.perQuestionTimeLimitSec };
                          if (e.target.value === "") {
                            delete nextPerQ[q.id];
                          } else {
                            nextPerQ[q.id] = Number(e.target.value);
                          }
                          setDraft({ ...draft, perQuestionTimeLimitSec: nextPerQ });
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn btn-primary" onClick={handleSave}>
          Save Mode Settings
        </button>
      </div>
    </div>
  );
}
