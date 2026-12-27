import { useState } from "react";
import {
  AUTO_ADVANCE_DEFAULT_SEC,
  AUTO_ADVANCE_MAX_SEC,
  AUTO_ADVANCE_MIN_SEC,
  CLASSIC_MODE_PRESETS,
  RACE_MODE_PRESETS,
  RACE_TOTAL_TIME_DEFAULT_SEC,
  RACE_TOTAL_TIME_MAX_SEC,
  RACE_TOTAL_TIME_MIN_SEC,
  type ClassicModeOptions,
  type ModeSettings,
  type QuestionBank,
  type RaceModeOptions,
  createDefaultModeSettings,
  findDuplicateGlobalModeSettings,
  listQuizModes,
  partitionPresetsByScope,
  validateModeSettings,
} from "@quiz-platform/shared";
import type { QuizDb } from "../../storage/quizDb.js";
import { EditorLayout, type EditorSidebarSection } from "./EditorSidebar.js";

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

function getRaceOptions(settings: ModeSettings<unknown>): RaceModeOptions {
  const raw = (settings.options ?? {}) as Partial<RaceModeOptions>;
  return {
    totalTimeLimitSec:
      typeof raw.totalTimeLimitSec === "number"
        ? raw.totalTimeLimitSec
        : settings.timeLimitSec || RACE_TOTAL_TIME_DEFAULT_SEC,
  };
}

function serializeModeSettings(settings: ModeSettings<unknown>): string {
  if (settings.modeId === "race") {
    const raceOpts = getRaceOptions(settings);
    return JSON.stringify({
      name: settings.name,
      modeId: settings.modeId,
      timeLimitSec: raceOpts.totalTimeLimitSec,
      lateGraceMs: settings.lateGraceMs,
      options: { totalTimeLimitSec: raceOpts.totalTimeLimitSec },
    });
  }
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
  const [scopePrompt, setScopePrompt] = useState<{
    mode: "scoped-options" | "duplicate-global";
    duplicatePreset?: ModeSettings<unknown>;
  } | null>(null);

  if (active && active.id !== syncedPropId) {
    setDraft(cloneModeSettings(active));
    setDraftSourceId(active.id);
    setSyncedPropId(active.id);
    setErrors([]);
    setNotice(null);
    setPendingPrompt(null);
    setScopePrompt(null);
  }

  const { global: globalPresets, scoped: scopedPresets } = partitionPresetsByScope(
    settingsList,
    activeBank?.id ?? null
  );
  const visiblePresets = [...globalPresets, ...scopedPresets];
  const hasPerQuestionTimeOverrides = Object.keys(draft.perQuestionTimeLimitSec ?? {}).length > 0;

  const sourcePreset = draftSourceId
    ? settingsList.find((m) => m.id === draftSourceId) ?? null
    : null;
  const isUnsavedDraft = sourcePreset === null;
  const isSavedDirty =
    sourcePreset !== null &&
    serializeModeSettings(draft) !== serializeModeSettings(sourcePreset);

  const modes = listQuizModes();
  const isRace = draft.modeId === "race";
  const classicOpts = getClassicOptions(draft);
  const raceOpts = getRaceOptions(draft);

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

  const executeScopedSave = async (
    variant: "global" | "scoped-only" | "scoped-and-global"
  ) => {
    setErrors([]);
    setNotice(null);
    setScopePrompt(null);
    const now = Date.now();
    const baseCandidate: ModeSettings<unknown> = {
      ...draft,
      updatedAtMs: now,
    };

    if (variant === "global") {
      const globalCandidate: ModeSettings<unknown> = {
        ...baseCandidate,
        perQuestionTimeLimitSec: {},
      };
      delete globalCandidate.scopedBankId;
      const res = validateModeSettings(globalCandidate);
      if (!res.valid) {
        setErrors(res.errors);
        return;
      }
      await db.saveModeSettings(res.settings);
      const next = await db.listModeSettings();
      setDraft(cloneModeSettings(res.settings));
      setDraftSourceId(res.settings.id);
      setSyncedPropId(res.settings.id);
      onModeSettingsChanged(next, res.settings.id);
      setNotice("Saved as global mode preset.");
      return;
    }

    if (!activeBank) {
      setErrors(["Select a question sheet before saving sheet-specific overrides."]);
      return;
    }

    const scopedCandidate: ModeSettings<unknown> = {
      ...baseCandidate,
      scopedBankId: activeBank.id,
    };
    const scopedRes = validateModeSettings(scopedCandidate);
    if (!scopedRes.valid) {
      setErrors(scopedRes.errors);
      return;
    }
    await db.saveModeSettings(scopedRes.settings);

    let extraMsg = "";
    if (variant === "scoped-and-global") {
      const globalCopyCandidate: ModeSettings<unknown> = {
        ...baseCandidate,
        id: `mode_global_${now}`,
        name: `${baseCandidate.name.trim()} (Global)`,
        perQuestionTimeLimitSec: {},
        createdAtMs: now,
        updatedAtMs: now,
      };
      delete globalCopyCandidate.scopedBankId;
      const dup = findDuplicateGlobalModeSettings(globalCopyCandidate, settingsList);
      if (dup) {
        extraMsg = ` Matching global preset "${dup.name}" already exists, so no duplicate global copy was created.`;
      } else {
        const globalRes = validateModeSettings(globalCopyCandidate);
        if (globalRes.valid) {
          await db.saveModeSettings(globalRes.settings);
          extraMsg = ` Also saved global copy "${globalRes.settings.name}".`;
        }
      }
    }

    const next = await db.listModeSettings();
    setDraft(cloneModeSettings(scopedRes.settings));
    setDraftSourceId(scopedRes.settings.id);
    setSyncedPropId(scopedRes.settings.id);
    onModeSettingsChanged(next, scopedRes.settings.id);
    setNotice(`Saved preset for "${activeBank.title}".${extraMsg}`);
  };

  const handleSave = async () => {
    setErrors([]);
    setNotice(null);
    setScopePrompt(null);

    if (hasPerQuestionTimeOverrides && activeBank) {
      const res = validateModeSettings({
        ...draft,
        scopedBankId: activeBank.id,
        updatedAtMs: Date.now(),
      });
      if (!res.valid) {
        setErrors(res.errors);
        return;
      }
      const dup = findDuplicateGlobalModeSettings(res.settings, settingsList);
      setScopePrompt({
        mode: "scoped-options",
        ...(dup ? { duplicatePreset: dup } : {}),
      });
      return;
    }

    const candidate: ModeSettings<unknown> = {
      ...draft,
      perQuestionTimeLimitSec: {},
      updatedAtMs: Date.now(),
    };
    delete candidate.scopedBankId;
    const res = validateModeSettings(candidate);
    if (!res.valid) {
      setErrors(res.errors);
      return;
    }
    const dup = findDuplicateGlobalModeSettings(res.settings, settingsList, res.settings.id);
    if (dup) {
      setScopePrompt({ mode: "duplicate-global", duplicatePreset: dup });
      return;
    }
    await executeScopedSave("global");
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

  const sidebarSections: EditorSidebarSection[] = [
    { id: "me-preset-manager", label: "Mode & Preset" },
    { id: "me-timers", label: "Timers & Grace" },
    ...(!isRace ? [{ id: "me-flow", label: "Round Flow" }] : []),
    ...(!isRace && activeBank && activeBank.questions.length > 0
      ? [{ id: "me-per-question", label: "Per-Question Time", badge: String(activeBank.questions.length) }]
      : []),
    { id: "me-actions", label: "Save Settings" },
  ];

  return (
    <EditorLayout title="Mode & Time" sections={sidebarSections}>
      <div className="card">
        <div className="editor-header">
          <div>
            <h2>Mode &amp; Timing Editor</h2>
            <p className="editor-subtitle">
              Configure game mode, timers, intro duration, auto-advance, and late grace window without modifying any question sheet.
            </p>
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

        {scopePrompt && (
          <div
            className="card-subtle"
            role="dialog"
            aria-label="Mode preset scope options"
            style={{ marginBottom: 14 }}
          >
            {scopePrompt.mode === "scoped-options" ? (
              <>
                <strong>Save per-question time overrides for "{activeBank?.title}"?</strong>
                <p style={{ margin: "6px 0 10px", fontSize: "0.9rem", color: "var(--text-muted)" }}>
                  This preset includes custom time limits for specific questions. Save it only for this sheet, or also save a global copy with per-question overrides stripped.
                  {scopePrompt.duplicatePreset
                    ? ` Note: global preset "${scopePrompt.duplicatePreset.name}" already has the same base settings.`
                    : ""}
                </p>
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => void executeScopedSave("scoped-only")}
                  >
                    Save for This Sheet Only
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void executeScopedSave("scoped-and-global")}
                  >
                    Save for This Sheet + Global Copy (stripped)
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setScopePrompt(null)}
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <strong>
                  Similar global preset "{scopePrompt.duplicatePreset?.name}" already exists.
                </strong>
                <p style={{ margin: "6px 0 10px", fontSize: "0.9rem", color: "var(--text-muted)" }}>
                  You can reuse the existing global preset or save this as a separate preset anyway.
                </p>
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  {scopePrompt.duplicatePreset && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        const target = scopePrompt.duplicatePreset!;
                        setScopePrompt(null);
                        applyAction(
                          { kind: "switch-preset", targetPresetId: target.id },
                          `Switched to existing global preset "${target.name}".`
                        );
                      }}
                    >
                      Use "{scopePrompt.duplicatePreset.name}"
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void executeScopedSave("global")}
                  >
                    Save Anyway
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setScopePrompt(null)}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        )}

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

        <section id="me-preset-manager" className="card-subtle" style={{ marginBottom: 14 }}>
          <strong style={{ display: "block", marginBottom: 8 }}>Mode &amp; Preset</strong>

          <div className="field mode-manager-mode-field" style={{ marginBottom: 12 }}>
            <label htmlFor="mode-id-select">Quiz Mode</label>
            <select
              id="mode-id-select"
              value={draft.modeId}
              onChange={(e) => {
                const nextModeId = e.target.value;
                if (nextModeId === "race") {
                  setDraft({
                    ...draft,
                    modeId: "race",
                    timeLimitSec: RACE_TOTAL_TIME_DEFAULT_SEC,
                    introMs: 0,
                    perQuestionTimeLimitSec: {},
                    options: { totalTimeLimitSec: RACE_TOTAL_TIME_DEFAULT_SEC },
                  });
                } else {
                  setDraft({
                    ...draft,
                    modeId: "classic",
                    timeLimitSec: Math.min(300, Math.max(5, draft.timeLimitSec)),
                    introMs: 3000,
                    options: {
                      allowEarlyEnd: true,
                      autoAdvance: false,
                      autoAdvanceDelaySec: AUTO_ADVANCE_DEFAULT_SEC,
                    },
                  });
                }
              }}
            >
              {modes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            <span className="field-hint">
              Presets appear on Live Stage under their matching Quiz Mode.
            </span>
          </div>

          <div className="mode-preset-manager-grid">
            <div className="profile-picker mode-preset-picker">
              <div className="profile-picker-header">
                <label htmlFor="mode-preset-select">Saved Presets</label>
                <div
                  className="quick-action-pills"
                  role="group"
                  aria-label="Quick time presets"
                >
                  {isRace
                    ? RACE_MODE_PRESETS.map((preset) => {
                        const isSelected =
                          raceOpts.totalTimeLimitSec === preset.totalTimeLimitSec;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            className={`quick-action-pill ${isSelected ? "active" : ""}`}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setDraft({
                                ...draft,
                                timeLimitSec: preset.totalTimeLimitSec,
                                options: { totalTimeLimitSec: preset.totalTimeLimitSec },
                              });
                              setNotice(
                                `Applied ${preset.label} total time (${preset.totalTimeLimitSec}s).`
                              );
                            }}
                          >
                            {preset.label}
                          </button>
                        );
                      })
                    : CLASSIC_MODE_PRESETS.map((preset) => {
                        const isSelected = draft.timeLimitSec === preset.timeLimitSec;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            className={`quick-action-pill ${isSelected ? "active" : ""}`}
                            aria-pressed={isSelected}
                            onClick={() =>
                              handleApplyQuickPreset(preset.timeLimitSec, preset.label)
                            }
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                </div>
              </div>
              <select
                id="mode-preset-select"
                aria-label="Saved Presets"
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
                {globalPresets.length > 0 && (
                  <optgroup label="Global Presets">
                    {globalPresets.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {scopedPresets.length > 0 && (
                  <optgroup label={`For This Sheet${activeBank ? ` (${activeBank.title})` : ""}`}>
                    {scopedPresets.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {visiblePresets.length === 0 && !isUnsavedDraft && (
                  <option value="">No presets</option>
                )}
              </select>
            </div>

            <div className="preset-name-edit mode-preset-edit">
              <div className="field preset-name-field">
                <label htmlFor="mode-name">Preset Name</label>
                <input
                  id="mode-name"
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div className="preset-create-button">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void requestGuardedAction({ kind: "new-preset" })}
                >
                  + New Mode Preset
                </button>
              </div>
            </div>
          </div>
        </section>

        <section id="me-timers" className="card-subtle" style={{ marginBottom: 14 }}>
          <strong style={{ display: "block", marginBottom: 10 }}>Timers &amp; Grace</strong>
          {isRace ? (
            <div className="two-col-fields">
              <div className="field">
                <label htmlFor="race-total-time-sec">Total Quiz Time (sec)</label>
                <input
                  id="race-total-time-sec"
                  type="number"
                  min={RACE_TOTAL_TIME_MIN_SEC}
                  max={RACE_TOTAL_TIME_MAX_SEC}
                  value={raceOpts.totalTimeLimitSec}
                  onChange={(e) => {
                    const sec = Number(e.target.value);
                    setDraft({
                      ...draft,
                      timeLimitSec: sec,
                      options: { totalTimeLimitSec: sec },
                    });
                  }}
                />
                <span className="field-hint">
                  {RACE_TOTAL_TIME_MIN_SEC}–{RACE_TOTAL_TIME_MAX_SEC} sec for the whole race.
                </span>
              </div>
              <div className="field">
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
                <span className="field-hint">
                  Buffer for final answers right at zero.
                </span>
              </div>
            </div>
          ) : (
            <div className="timers-grid">
              <div className="field">
                <label htmlFor="time-limit-sec">Default Time (sec)</label>
                <input
                  id="time-limit-sec"
                  type="number"
                  min={5}
                  max={300}
                  aria-label="Default Time Limit (5–300 sec)"
                  value={draft.timeLimitSec}
                  onChange={(e) => setDraft({ ...draft, timeLimitSec: Number(e.target.value) })}
                />
                <span className="field-hint">5–300 sec per question.</span>
              </div>
              <div className="field">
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
                <span className="field-hint">
                  Preloads images before answers unlock.
                </span>
              </div>
              <div className="field">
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
                <span className="field-hint">
                  Buffer for answers right at zero.
                </span>
              </div>
            </div>
          )}
        </section>

        {!isRace && (
        <div id="me-flow" style={{ display: "grid", gap: 10, marginBottom: 14 }}>
          <div className="card-subtle" style={{ display: "grid", gap: 6 }}>
            <label className="checkbox-row">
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
              <span>End round early once all connected eligible players answer</span>
            </label>
            <span className="field-hint">
              Skips remaining question time as soon as every connected player has submitted an answer.
            </span>
          </div>

          <div className="card-subtle" style={{ display: "grid", gap: 8 }}>
            <label className="checkbox-row">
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
              <span>Auto-advance after reveal and leaderboard</span>
            </label>
            <span className="field-hint">
              Automatically moves from Reveal → Leaderboard → Next Question without clicking.
            </span>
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
        )}

        {!isRace && activeBank && activeBank.questions.length > 0 && (
          <div id="me-per-question" className="card-subtle" style={{ marginBottom: 14 }}>
            <strong>Per-Question Time Overrides ({activeBank.title})</strong>
            <div style={{ marginTop: 8 }}>
              <table className="overrides-table">
                <colgroup>
                  <col style={{ width: "65%" }} />
                  <col style={{ width: "35%" }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Question</th>
                    <th>Time (sec)</th>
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
                          aria-label={`Q${idx + 1} time limit override`}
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

        <div id="me-actions" className="editor-footer-bar" style={{ justifyContent: "flex-end" }}>
          <button type="button" className="btn btn-primary" onClick={() => void handleSave()}>
            Save Mode Settings
          </button>
        </div>
      </div>
    </EditorLayout>
  );
}
