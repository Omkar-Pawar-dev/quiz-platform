import { useState } from "react";
import {
  AUTO_ADVANCE_DEFAULT_SEC,
  AUTO_ADVANCE_MAX_SEC,
  AUTO_ADVANCE_MIN_SEC,
  CLASSIC_MODE_PRESETS,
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

function cloneModeSettings(settings: ModeSettings<unknown>): ModeSettings<unknown> {
  return JSON.parse(JSON.stringify(settings)) as ModeSettings<unknown>;
}

function createFreshModeSettings(): ModeSettings<ClassicModeOptions> {
  const fresh = createDefaultModeSettings(`mode_${Date.now()}`);
  fresh.name = "New Mode Preset";
  fresh.options = {
    allowEarlyEnd: true,
    autoAdvance: false,
    autoAdvanceDelaySec: AUTO_ADVANCE_DEFAULT_SEC,
  };
  return fresh;
}

function getClassicOptions(settings: ModeSettings<unknown>): ClassicModeOptions {
  const raw = (settings.options ?? {}) as Partial<ClassicModeOptions>;
  return {
    allowEarlyEnd: raw.allowEarlyEnd ?? true,
    autoAdvance: raw.autoAdvance ?? false,
    autoAdvanceDelaySec: raw.autoAdvanceDelaySec ?? AUTO_ADVANCE_DEFAULT_SEC,
  };
}

function serializeModeSettings(settings: ModeSettings<unknown>): string {
  const opts = getClassicOptions(settings);
  const sortedOverrides = Object.keys(settings.perQuestionTimeLimitSec ?? {})
    .sort()
    .reduce<Record<string, number>>((acc, key) => {
      acc[key] = settings.perQuestionTimeLimitSec[key]!;
      return acc;
    }, {});
  return JSON.stringify({
    name: settings.name,
    modeId: settings.modeId,
    timeLimitSec: settings.timeLimitSec,
    introMs: settings.introMs,
    lateGraceMs: settings.lateGraceMs,
    perQuestionTimeLimitSec: sortedOverrides,
    options: {
      allowEarlyEnd: opts.allowEarlyEnd,
      autoAdvance: opts.autoAdvance,
      autoAdvanceDelaySec: opts.autoAdvanceDelaySec,
    },
  });
}

function isDefaultEmptyModeSettings(settings: ModeSettings<unknown>): boolean {
  const fresh = createFreshModeSettings();
  return serializeModeSettings(settings) === serializeModeSettings(fresh);
}

type PendingModeAction =
  | { kind: "new-preset" }
  | { kind: "switch-preset"; targetPresetId: string };

interface PendingPromptState {
  action: PendingModeAction;
  mode: "unsaved-invalid" | "saved-dirty";
}

export function ModeEditor({
  db,
  settingsList,
  selectedModeSettingsId,
  activeBank,
  onSelectModeSettings,
  onModeSettingsChanged,
}: ModeEditorProps) {
  const active =
    settingsList.find((m) => m.id === selectedModeSettingsId) ?? settingsList[0] ?? null;
  const [draft, setDraft] = useState<ModeSettings<unknown>>(() =>
    active ? cloneModeSettings(active) : createFreshModeSettings()
  );
  const [draftSourceId, setDraftSourceId] = useState<string | null>(active?.id ?? null);
  const [syncedPropId, setSyncedPropId] = useState<string | null>(active?.id ?? null);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PendingPromptState | null>(null);

  if (active && active.id !== syncedPropId) {
    setDraft(cloneModeSettings(active));
    setDraftSourceId(active.id);
    setSyncedPropId(active.id);
    setErrors([]);
    setNotice(null);
    setPendingPrompt(null);
  }

  const sourcePreset = draftSourceId
    ? settingsList.find((m) => m.id === draftSourceId) ?? null
    : null;
  const isUnsavedDraft = sourcePreset === null;
  const isSavedDirty =
    sourcePreset !== null &&
    serializeModeSettings(draft) !== serializeModeSettings(sourcePreset);

  const modes = listQuizModes();
  const classicOpts = getClassicOptions(draft);

  const applyAction = (action: PendingModeAction, nextNotice: string | null = null) => {
    setPendingPrompt(null);
    setErrors([]);
    if (action.kind === "new-preset") {
      setDraft(createFreshModeSettings());
      setDraftSourceId(null);
      setNotice(nextNotice ?? "Editing new mode preset.");
      return;
    }
    const target = settingsList.find((m) => m.id === action.targetPresetId);
    if (!target) return;
    setDraft(cloneModeSettings(target));
    setDraftSourceId(target.id);
    setSyncedPropId(target.id);
    onSelectModeSettings(target.id);
    setNotice(nextNotice);
  };

  const persistCurrentDraft = async (): Promise<
    { ok: true; next: ModeSettings<unknown>[]; saved: ModeSettings<unknown> } | { ok: false; errors: string[] }
  > => {
    const candidate: ModeSettings<unknown> = {
      ...draft,
      updatedAtMs: Date.now(),
    };
    const res = validateModeSettings(candidate);
    if (!res.valid) {
      return { ok: false, errors: res.errors };
    }
    await db.saveModeSettings(res.settings);
    const next = await db.listModeSettings();
    return { ok: true, next, saved: res.settings };
  };

  const requestGuardedAction = async (action: PendingModeAction) => {
    if (action.kind === "switch-preset") {
      if (action.targetPresetId === draft.id && isUnsavedDraft) {
        return;
      }
      if (action.targetPresetId === draftSourceId && !isUnsavedDraft) {
        return;
      }
    }

    if (isUnsavedDraft) {
      if (action.kind === "new-preset" && isDefaultEmptyModeSettings(draft)) {
        return;
      }
      const saved = await persistCurrentDraft();
      if (!saved.ok) {
        setErrors(saved.errors);
        setNotice(null);
        setPendingPrompt({ action, mode: "unsaved-invalid" });
        return;
      }
      onModeSettingsChanged(saved.next, action.kind === "switch-preset" ? action.targetPresetId : saved.saved.id);
      if (action.kind === "new-preset") {
        setDraft(createFreshModeSettings());
        setDraftSourceId(null);
        setSyncedPropId(saved.saved.id);
        setErrors([]);
        setPendingPrompt(null);
        setNotice("Previous preset saved.");
      } else {
        const target = saved.next.find((m) => m.id === action.targetPresetId);
        if (target) {
          setDraft(cloneModeSettings(target));
          setDraftSourceId(target.id);
          setSyncedPropId(target.id);
          onSelectModeSettings(target.id);
        }
        setErrors([]);
        setPendingPrompt(null);
        setNotice("Previous preset saved.");
      }
      return;
    }

    if (isSavedDirty) {
      setPendingPrompt({ action, mode: "saved-dirty" });
      return;
    }

    applyAction(action, action.kind === "new-preset" ? "Editing new mode preset." : null);
  };

  const handleSave = async () => {
    setErrors([]);
    setNotice(null);
    const res = await persistCurrentDraft();
    if (!res.ok) {
      setErrors(res.errors);
      return;
    }
    setDraft(cloneModeSettings(res.saved));
    setDraftSourceId(res.saved.id);
    setSyncedPropId(res.saved.id);
    onModeSettingsChanged(res.next, res.saved.id);
    setNotice("Mode settings saved (question sheet untouched).");
  };

  const handleUpdateAndContinue = async () => {
    if (!pendingPrompt) return;
    const action = pendingPrompt.action;
    const res = await persistCurrentDraft();
    if (!res.ok) {
      setErrors(res.errors);
      return;
    }
    if (action.kind === "new-preset") {
      onModeSettingsChanged(res.next, res.saved.id);
      setDraft(createFreshModeSettings());
      setDraftSourceId(null);
      setSyncedPropId(res.saved.id);
      setPendingPrompt(null);
      setErrors([]);
      setNotice("Preset updated. Editing new mode preset.");
      return;
    }
    const target = res.next.find((m) => m.id === action.targetPresetId);
    onModeSettingsChanged(res.next, action.targetPresetId);
    if (target) {
      setDraft(cloneModeSettings(target));
      setDraftSourceId(target.id);
      setSyncedPropId(target.id);
      onSelectModeSettings(target.id);
    }
    setPendingPrompt(null);
    setErrors([]);
    setNotice("Previous preset updated.");
  };

  const handleApplyQuickPreset = (timeLimitSec: number, label: string) => {
    setDraft({
      ...draft,
      timeLimitSec,
    });
    setNotice(`Applied ${label} time limit (${timeLimitSec}s). Other settings kept.`);
  };

  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 12, gap: 12, flexWrap: "wrap" }}>
        <div>
          <h2 style={{ margin: 0 }}>Mode & Timing Editor</h2>
          <p style={{ margin: "4px 0 0", color: "var(--text-muted)", fontSize: "0.9rem" }}>
            Configure game mode, timers, intro duration, auto-advance, and late grace window without modifying any question sheet.
          </p>
        </div>
        <div className="row" style={{ alignItems: "flex-end", gap: 8 }}>
          <div className="field" style={{ marginBottom: 0, minWidth: 200 }}>
            <label htmlFor="mode-preset-select">Saved Presets</label>
            <select
              id="mode-preset-select"
              value={isUnsavedDraft ? draft.id : draftSourceId ?? ""}
              onChange={(e) => {
                void requestGuardedAction({ kind: "switch-preset", targetPresetId: e.target.value });
              }}
            >
              {isUnsavedDraft && (
                <option value={draft.id}>
                  {draft.name.trim() || "Untitled Preset"} (unsaved)
                </option>
              )}
              {settingsList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void requestGuardedAction({ kind: "new-preset" })}
          >
            + New Mode Preset
          </button>
        </div>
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

      {pendingPrompt && (
        <div className="card-subtle" role="dialog" aria-label="Unsaved mode preset changes" style={{ marginBottom: 14 }}>
          {pendingPrompt.mode === "saved-dirty" ? (
            <>
              <strong>You have unsaved changes to "{sourcePreset?.name ?? "this preset"}".</strong>
              <p style={{ margin: "6px 0 10px", fontSize: "0.9rem", color: "var(--text-muted)" }}>
                Update the existing preset before leaving, or revert your unsaved edits.
              </p>
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleUpdateAndContinue()}
                >
                  Update Existing
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => applyAction(pendingPrompt.action, "Reverted unsaved changes.")}
                >
                  Revert Changes
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPendingPrompt(null)}
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <>
              <strong>Fix validation errors before saving, or discard this draft.</strong>
              <div className="row" style={{ gap: 8, marginTop: 10 }}>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => applyAction(pendingPrompt.action, "Discarded unsaved draft.")}
                >
                  Discard & Continue
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPendingPrompt(null)}
                >
                  Keep Editing
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <div className="row" style={{ alignItems: "center", gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: "0.85rem", fontWeight: 600, color: "var(--text-muted)" }}>
          Quick Presets:
        </span>
        {CLASSIC_MODE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            className={`btn btn-sm ${draft.timeLimitSec === preset.timeLimitSec ? "btn-primary" : "btn-secondary"}`}
            onClick={() => handleApplyQuickPreset(preset.timeLimitSec, preset.label)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="row">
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

      <div style={{ display: "grid", gap: 10, marginBottom: 14 }}>
        <label className="row" style={{ gap: 8 }}>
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

        <div className="card-subtle" style={{ display: "grid", gap: 8 }}>
          <label className="row" style={{ gap: 8 }}>
            <input
              id="auto-advance-toggle"
              type="checkbox"
              checked={Boolean(classicOpts.autoAdvance)}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  options: {
                    ...classicOpts,
                    autoAdvance: e.target.checked,
                    autoAdvanceDelaySec:
                      classicOpts.autoAdvanceDelaySec ?? AUTO_ADVANCE_DEFAULT_SEC,
                  },
                })
              }
            />
            Auto-advance after reveal and leaderboard
          </label>
          {classicOpts.autoAdvance && (
            <div className="field" style={{ maxWidth: 260, marginBottom: 0 }}>
              <label htmlFor="auto-advance-delay-sec">
                Auto-advance delay ({AUTO_ADVANCE_MIN_SEC}–{AUTO_ADVANCE_MAX_SEC} sec)
              </label>
              <input
                id="auto-advance-delay-sec"
                type="number"
                min={AUTO_ADVANCE_MIN_SEC}
                max={AUTO_ADVANCE_MAX_SEC}
                value={classicOpts.autoAdvanceDelaySec ?? AUTO_ADVANCE_DEFAULT_SEC}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    options: {
                      ...classicOpts,
                      autoAdvanceDelaySec: Number(e.target.value),
                    },
                  })
                }
              />
            </div>
          )}
        </div>
      </div>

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
        <button type="button" className="btn btn-primary" onClick={() => void handleSave()}>
          Save Mode Settings
        </button>
      </div>
    </div>
  );
}
