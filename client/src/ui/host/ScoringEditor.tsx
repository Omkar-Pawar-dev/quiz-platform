import { useState } from "react";
import {
  createDefaultScoringProfile,
  validateScoringProfile,
  type QuestionBank,
  type ScoringProfile,
} from "@quiz-platform/shared";
import type { QuizDb } from "../../storage/quizDb.js";

export interface ScoringEditorProps {
  db: QuizDb;
  profiles: ScoringProfile[];
  selectedProfileId: string | null;
  activeBank: QuestionBank | null;
  onSelectProfile: (id: string) => void;
  onProfilesChanged: (next: ScoringProfile[], selectId?: string) => void;
}

export function ScoringEditor({
  db,
  profiles,
  selectedProfileId,
  activeBank,
  onSelectProfile,
  onProfilesChanged,
}: ScoringEditorProps) {
  const active = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0] ?? null;
  const [draft, setDraft] = useState<ScoringProfile>(() =>
    active
      ? (JSON.parse(JSON.stringify(active)) as ScoringProfile)
      : createDefaultScoringProfile()
  );
  const [sourceId, setSourceId] = useState<string | null>(active?.id ?? null);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  if (active && active.id !== sourceId) {
    setDraft(JSON.parse(JSON.stringify(active)) as ScoringProfile);
    setSourceId(active.id);
    setErrors([]);
    setNotice(null);
  }

  const handleSave = async () => {
    setErrors([]);
    setNotice(null);
    const candidate: ScoringProfile = {
      ...draft,
      updatedAtMs: Date.now(),
    };
    const res = validateScoringProfile(candidate);
    if (!res.valid) {
      setErrors(res.errors);
      return;
    }
    await db.saveScoringProfile(res.profile);
    const next = await db.listScoringProfiles();
    setDraft(res.profile);
    setSourceId(res.profile.id);
    onProfilesChanged(next, res.profile.id);
    setNotice("Scoring profile saved (question sheet untouched).");
  };

  const handleNewProfile = () => {
    const fresh = createDefaultScoringProfile(`scoring_${Date.now()}`);
    fresh.name = "Custom Scoring";
    setDraft(fresh);
    setSourceId(fresh.id);
    setErrors([]);
    setNotice("Editing a new scoring profile.");
  };

  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 12 }}>
        <div>
          <h2 style={{ margin: 0 }}>Points & Scoring Editor</h2>
          <p style={{ margin: "4px 0 0", color: "var(--text-muted)", fontSize: "0.9rem" }}>
            Configure base points, speed weighting, multipliers, and fastest-finger bonuses independently from question sheets.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleNewProfile}>
          + New Profile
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
        <div className="field" style={{ flex: "1 1 220px" }}>
          <label htmlFor="scoring-select">Saved Profiles</label>
          <select
            id="scoring-select"
            value={active?.id ?? ""}
            onChange={(e) => {
              onSelectProfile(e.target.value);
              const found = profiles.find((p) => p.id === e.target.value);
              if (found) {
                setDraft(JSON.parse(JSON.stringify(found)) as ScoringProfile);
                setSourceId(found.id);
              }
            }}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ flex: "2 1 240px" }}>
          <label htmlFor="scoring-name">Profile Name</label>
          <input
            id="scoring-name"
            type="text"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </div>
      </div>

      <div className="row">
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="base-points">Base Points (100–10000)</label>
          <input
            id="base-points"
            type="number"
            min={100}
            max={10000}
            value={draft.basePoints}
            onChange={(e) => setDraft({ ...draft, basePoints: Number(e.target.value) })}
          />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="multiplier">Multiplier (0.5–10)</label>
          <input
            id="multiplier"
            type="number"
            step="0.5"
            min={0.5}
            max={10}
            value={draft.multiplier}
            onChange={(e) => setDraft({ ...draft, multiplier: Number(e.target.value) })}
          />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="base-weight">Base Weight</label>
          <input
            id="base-weight"
            type="number"
            step="0.1"
            min={0}
            value={draft.baseWeight}
            onChange={(e) => setDraft({ ...draft, baseWeight: Number(e.target.value) })}
          />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label htmlFor="time-weight">Time Weight</label>
          <input
            id="time-weight"
            type="number"
            step="0.1"
            min={0}
            value={draft.timeWeight}
            onChange={(e) => setDraft({ ...draft, timeWeight: Number(e.target.value) })}
          />
        </div>
      </div>

      <div className="row">
        <div className="field" style={{ flex: 1 }}>
          <label>Fastest-Finger #1 Bonus</label>
          <input
            type="number"
            min={0}
            value={draft.fffBonusPoints[0]}
            onChange={(e) =>
              setDraft({
                ...draft,
                fffBonusPoints: [
                  Number(e.target.value),
                  draft.fffBonusPoints[1],
                  draft.fffBonusPoints[2],
                ],
              })
            }
          />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>Fastest-Finger #2 Bonus</label>
          <input
            type="number"
            min={0}
            value={draft.fffBonusPoints[1]}
            onChange={(e) =>
              setDraft({
                ...draft,
                fffBonusPoints: [
                  draft.fffBonusPoints[0],
                  Number(e.target.value),
                  draft.fffBonusPoints[2],
                ],
              })
            }
          />
        </div>
        <div className="field" style={{ flex: 1 }}>
          <label>Fastest-Finger #3 Bonus</label>
          <input
            type="number"
            min={0}
            value={draft.fffBonusPoints[2]}
            onChange={(e) =>
              setDraft({
                ...draft,
                fffBonusPoints: [
                  draft.fffBonusPoints[0],
                  draft.fffBonusPoints[1],
                  Number(e.target.value),
                ],
              })
            }
          />
        </div>
      </div>

      {activeBank && activeBank.questions.length > 0 && (
        <div className="card-subtle" style={{ marginBottom: 14 }}>
          <strong>Per-Question Scoring Overrides ({activeBank.title})</strong>
          <div className="table-scroll" style={{ marginTop: 8 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Base Points Override</th>
                  <th>Multiplier Override</th>
                </tr>
              </thead>
              <tbody>
                {activeBank.questions.map((q, idx) => {
                  const ov = draft.overrides[q.id] ?? {};
                  return (
                    <tr key={q.id}>
                      <td>
                        #{idx + 1}: {q.prompt.slice(0, 60) || "(Untitled)"}
                      </td>
                      <td>
                        <input
                          type="number"
                          placeholder={String(draft.basePoints)}
                          value={ov.basePoints ?? ""}
                          onChange={(e) => {
                            const nextOv = { ...draft.overrides };
                            const val = e.target.value === "" ? undefined : Number(e.target.value);
                            nextOv[q.id] = { ...ov, basePoints: val };
                            if (nextOv[q.id]?.basePoints === undefined && nextOv[q.id]?.multiplier === undefined) {
                              delete nextOv[q.id];
                            }
                            setDraft({ ...draft, overrides: nextOv });
                          }}
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          step="0.5"
                          placeholder={String(draft.multiplier)}
                          value={ov.multiplier ?? ""}
                          onChange={(e) => {
                            const nextOv = { ...draft.overrides };
                            const val = e.target.value === "" ? undefined : Number(e.target.value);
                            nextOv[q.id] = { ...ov, multiplier: val };
                            if (nextOv[q.id]?.basePoints === undefined && nextOv[q.id]?.multiplier === undefined) {
                              delete nextOv[q.id];
                            }
                            setDraft({ ...draft, overrides: nextOv });
                          }}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn btn-primary" onClick={handleSave}>
          Save Scoring Profile
        </button>
      </div>
    </div>
  );
}
