import { useEffect, useState, type CSSProperties } from "react";
import {
  SCORING_PRESETS,
  computeFffBonus,
  computeScorePoints,
  createDefaultScoringProfile,
  findDuplicateGlobalScoringProfile,
  partitionPresetsByScope,
  resolveQuestionScoring,
  validateScoringProfile,
  type FffConfig,
  type MultiplierMode,
  type QuestionBank,
  type QuestionScoringOverride,
  type ScoringPreset,
  type ScoringProfile,
} from "@quiz-platform/shared";
import type { QuizDb } from "../../storage/quizDb.js";
import { EditorLayout, type EditorSidebarSection } from "./EditorSidebar.js";

export interface ScoringEditorProps {
  db: QuizDb;
  profiles: ScoringProfile[];
  selectedProfileId: string | null;
  activeBank: QuestionBank | null;
  onSelectProfile: (id: string) => void;
  onProfilesChanged: (next: ScoringProfile[], selectId?: string) => void;
}

function cloneProfile(profile: ScoringProfile): ScoringProfile {
  const copy = JSON.parse(JSON.stringify(profile)) as ScoringProfile;
  return {
    ...copy,
    multiplierMode: copy.multiplierMode ?? "LINEAR",
    fff: copy.fff ?? { mode: "TOP_3", bonusPoints: [...copy.fffBonusPoints] as [number, number, number] },
    overrides: {},
  };
}

function createFreshProfile(): ScoringProfile {
  const fresh = createDefaultScoringProfile(`scoring_${Date.now()}`);
  fresh.name = "New Profile";
  fresh.multiplierMode = "LINEAR";
  fresh.fff = { mode: "TOP_3", bonusPoints: [250, 150, 100] };
  fresh.overrides = {};
  return fresh;
}

function serializeProfileRules(profile: ScoringProfile): string {
  return JSON.stringify({
    name: profile.name,
    basePoints: profile.basePoints,
    multiplier: profile.multiplier,
    multiplierMode: profile.multiplierMode ?? "LINEAR",
    endMultiplier: profile.endMultiplier,
    multiplierStep: profile.multiplierStep,
    baseWeight: profile.baseWeight,
    timeWeight: profile.timeWeight,
    fff: profile.fff ?? { mode: "TOP_3", bonusPoints: profile.fffBonusPoints },
  });
}

function isDefaultEmptyProfile(profile: ScoringProfile): boolean {
  const fresh = createFreshProfile();
  return (
    profile.name === fresh.name &&
    serializeProfileRules({ ...profile, name: fresh.name }) === serializeProfileRules(fresh)
  );
}

function scoringFffMatchesPreset(current: FffConfig, preset: FffConfig): boolean {
  if (current.mode !== preset.mode) return false;
  if (current.mode === "TOP_3" && preset.mode === "TOP_3") {
    return current.bonusPoints.every((points, index) => points === preset.bonusPoints[index]);
  }
  if (current.mode === "TOP_N_DECAY" && preset.mode === "TOP_N_DECAY") {
    return current.maxBonus === preset.maxBonus && current.topN === preset.topN;
  }
  return current.mode === "AUTO" && preset.mode === "AUTO" && current.maxBonus === preset.maxBonus;
}

function matchesScoringPreset(profile: ScoringProfile, preset: ScoringPreset): boolean {
  const currentFff: FffConfig = profile.fff ?? {
    mode: "TOP_3",
    bonusPoints: profile.fffBonusPoints,
  };
  return (
    profile.basePoints === preset.basePoints &&
    profile.multiplier === preset.multiplier &&
    (profile.multiplierMode ?? "LINEAR") === preset.multiplierMode &&
    profile.endMultiplier === preset.endMultiplier &&
    profile.multiplierStep === preset.multiplierStep &&
    profile.baseWeight === preset.baseWeight &&
    profile.timeWeight === preset.timeWeight &&
    scoringFffMatchesPreset(currentFff, preset.fff)
  );
}

type PendingProfileAction =
  | { kind: "new-profile" }
  | { kind: "switch-profile"; targetProfileId: string };

interface PendingPromptState {
  action: PendingProfileAction;
  mode: "unsaved-invalid" | "unsaved-switch" | "saved-dirty";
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
    active ? cloneProfile(active) : createFreshProfile()
  );
  const [draftSourceId, setDraftSourceId] = useState<string | null>(active?.id ?? null);
  const [syncedPropId, setSyncedPropId] = useState<string | null>(active?.id ?? null);
  const [bankOverrides, setBankOverrides] = useState<Record<string, QuestionScoringOverride>>({});
  const [overridesDirty, setOverridesDirty] = useState(false);
  const [speedShareInfoOpen, setSpeedShareInfoOpen] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PendingPromptState | null>(null);
  const [scopePrompt, setScopePrompt] = useState<{
    mode: "scoped-options" | "duplicate-global";
    duplicateProfile?: ScoringProfile;
  } | null>(null);

  if (active && active.id !== syncedPropId) {
    setDraft(cloneProfile(active));
    setDraftSourceId(active.id);
    setSyncedPropId(active.id);
    setErrors([]);
    setNotice(null);
    setPendingPrompt(null);
    setScopePrompt(null);
  }

  const { global: globalProfiles, scoped: scopedProfiles } = partitionPresetsByScope(
    profiles,
    activeBank?.id ?? null
  );

  useEffect(() => {
    let cancelled = false;
    if (!activeBank) {
      setBankOverrides({});
      setOverridesDirty(false);
      return;
    }
    void (async () => {
      const record = await db.getBankScoringOverrides(activeBank.id);
      if (cancelled) return;
      setBankOverrides(record?.overrides ?? {});
      setOverridesDirty(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [db, activeBank]);

  const sourceProfile = draftSourceId ? profiles.find((p) => p.id === draftSourceId) ?? null : null;
  const isUnsavedDraft = sourceProfile === null;
  const isSavedDirty =
    sourceProfile !== null &&
    serializeProfileRules(draft) !== serializeProfileRules(sourceProfile);

  const speedPercent = Math.round(
    (draft.baseWeight + draft.timeWeight > 0
      ? draft.timeWeight / (draft.baseWeight + draft.timeWeight)
      : 0.5) * 100
  );
  const speedSliderStyle: CSSProperties & { "--speed-progress": string } = {
    "--speed-progress": `${speedPercent}%`,
  };
  const fff: FffConfig = draft.fff ?? {
    mode: "TOP_3",
    bonusPoints: [...draft.fffBonusPoints] as [number, number, number],
  };
  const multiplierMode: MultiplierMode = draft.multiplierMode ?? "LINEAR";
  const selectedPresetId =
    SCORING_PRESETS.find((preset) => matchesScoringPreset(draft, preset))?.id ?? null;
  const hasCustomMultiplierOverride = Object.values(bankOverrides).some(
    (ov) => ov.multiplier !== undefined
  );

  const previewInstant = computeScorePoints({
    basePoints: draft.basePoints,
    multiplier: draft.multiplier,
    baseWeight: draft.baseWeight,
    timeWeight: draft.timeWeight,
    elapsedMs: 0,
    durationMs: 20_000,
    bonus: 0,
  }).pointsAwarded;
  const previewHalf = computeScorePoints({
    basePoints: draft.basePoints,
    multiplier: draft.multiplier,
    baseWeight: draft.baseWeight,
    timeWeight: draft.timeWeight,
    elapsedMs: 10_000,
    durationMs: 20_000,
    bonus: 0,
  }).pointsAwarded;
  const previewLast = computeScorePoints({
    basePoints: draft.basePoints,
    multiplier: draft.multiplier,
    baseWeight: draft.baseWeight,
    timeWeight: draft.timeWeight,
    elapsedMs: 20_000,
    durationMs: 20_000,
    bonus: 0,
  }).pointsAwarded;

  const normalizeCandidateProfile = (source: ScoringProfile): ScoringProfile => {
    const resolvedFff: FffConfig = source.fff ?? {
      mode: "TOP_3",
      bonusPoints: [...source.fffBonusPoints] as [number, number, number],
    };
    const fffTuple: [number, number, number] =
      resolvedFff.mode === "TOP_3"
        ? resolvedFff.bonusPoints
        : [
            computeFffBonus(1, 5, { ...source, fff: resolvedFff }),
            computeFffBonus(2, 5, { ...source, fff: resolvedFff }),
            computeFffBonus(3, 5, { ...source, fff: resolvedFff }),
          ];
    return {
      ...source,
      fff: resolvedFff,
      fffBonusPoints: fffTuple,
      overrides: {},
      updatedAtMs: Date.now(),
    };
  };

  const executeAction = (
    action: PendingProfileAction,
    nextNotice: string | null = null,
    list: ScoringProfile[] = profiles
  ) => {
    if (action.kind === "new-profile") {
      const fresh = createFreshProfile();
      setDraft(fresh);
      setDraftSourceId(null);
      setErrors([]);
      setNotice(nextNotice);
      return;
    }
    const found = list.find((p) => p.id === action.targetProfileId);
    if (!found) return;
    onSelectProfile(found.id);
    setSyncedPropId(found.id);
    setDraft(cloneProfile(found));
    setDraftSourceId(found.id);
    setErrors([]);
    setNotice(nextNotice);
  };

  const persistProfileAndOverrides = async (candidate: ScoringProfile) => {
    const res = validateScoringProfile(normalizeCandidateProfile(candidate));
    if (!res.valid) {
      return res;
    }
    await db.saveScoringProfile(res.profile);
    if (activeBank && overridesDirty) {
      await db.saveBankScoringOverrides(activeBank.id, bankOverrides);
      setOverridesDirty(false);
    }
    const next = await db.listScoringProfiles();
    return { valid: true as const, profile: res.profile, next };
  };

  const executeScopedSave = async (
    variant: "global" | "scoped-only" | "scoped-and-global"
  ) => {
    setErrors([]);
    setNotice(null);
    setScopePrompt(null);
    const now = Date.now();
    const baseCandidate = normalizeCandidateProfile({ ...draft, updatedAtMs: now });

    if (variant === "global") {
      const globalCandidate: ScoringProfile = { ...baseCandidate, overrides: {} };
      delete globalCandidate.scopedBankId;
      const res = validateScoringProfile(globalCandidate);
      if (!res.valid) {
        setErrors(res.errors);
        return;
      }
      await db.saveScoringProfile(res.profile);
      if (activeBank && overridesDirty) {
        await db.saveBankScoringOverrides(activeBank.id, bankOverrides);
        setOverridesDirty(false);
      }
      const next = await db.listScoringProfiles();
      setDraft(cloneProfile(res.profile));
      setDraftSourceId(res.profile.id);
      setSyncedPropId(res.profile.id);
      onProfilesChanged(next, res.profile.id);
      setNotice("Scoring profile saved as global preset.");
      return;
    }

    if (!activeBank) {
      setErrors(["Select a question sheet before saving sheet-specific overrides."]);
      return;
    }

    const scopedCandidate: ScoringProfile = {
      ...baseCandidate,
      overrides: {},
      scopedBankId: activeBank.id,
    };
    const scopedRes = validateScoringProfile(scopedCandidate);
    if (!scopedRes.valid) {
      setErrors(scopedRes.errors);
      return;
    }
    await db.saveScoringProfile(scopedRes.profile);
    await db.saveBankScoringOverrides(activeBank.id, bankOverrides);
    setOverridesDirty(false);

    let extraMsg = "";
    if (variant === "scoped-and-global") {
      const globalCopy: ScoringProfile = {
        ...baseCandidate,
        id: `scoring_global_${now}`,
        name: `${baseCandidate.name.trim()} (Global)`,
        overrides: {},
        createdAtMs: now,
        updatedAtMs: now,
      };
      delete globalCopy.scopedBankId;
      const dup = findDuplicateGlobalScoringProfile(globalCopy, profiles);
      if (dup) {
        extraMsg = ` Matching global profile "${dup.name}" already exists, so no duplicate global copy was created.`;
      } else {
        const gRes = validateScoringProfile(globalCopy);
        if (gRes.valid) {
          await db.saveScoringProfile(gRes.profile);
          extraMsg = ` Also saved global copy "${gRes.profile.name}".`;
        }
      }
    }

    const next = await db.listScoringProfiles();
    setDraft(cloneProfile(scopedRes.profile));
    setDraftSourceId(scopedRes.profile.id);
    setSyncedPropId(scopedRes.profile.id);
    onProfilesChanged(next, scopedRes.profile.id);
    setNotice(`Saved scoring profile and overrides for "${activeBank.title}".${extraMsg}`);
  };

  const handleSave = async () => {
    setErrors([]);
    setNotice(null);
    setScopePrompt(null);

    const hasBankOverrides = Boolean(activeBank && Object.keys(bankOverrides).length > 0);
    if (hasBankOverrides && activeBank) {
      const res = validateScoringProfile(
        normalizeCandidateProfile({
          ...draft,
          scopedBankId: activeBank.id,
          updatedAtMs: Date.now(),
        })
      );
      if (!res.valid) {
        setErrors(res.errors);
        return;
      }
      const dup = findDuplicateGlobalScoringProfile(res.profile, profiles);
      setScopePrompt({
        mode: "scoped-options",
        ...(dup ? { duplicateProfile: dup } : {}),
      });
      return;
    }

    const candidate = normalizeCandidateProfile({ ...draft, updatedAtMs: Date.now() });
    delete candidate.scopedBankId;
    const res = validateScoringProfile(candidate);
    if (!res.valid) {
      setErrors(res.errors);
      return;
    }
    const dup = findDuplicateGlobalScoringProfile(res.profile, profiles, res.profile.id);
    if (dup) {
      setScopePrompt({ mode: "duplicate-global", duplicateProfile: dup });
      return;
    }
    await executeScopedSave("global");
  };

  const handleNewProfile = async () => {
    if (isUnsavedDraft && isDefaultEmptyProfile(draft)) {
      return;
    }
    if (isUnsavedDraft) {
      const res = await persistProfileAndOverrides(draft);
      if (!res.valid) {
        setErrors(res.errors);
        setNotice(null);
        setPendingPrompt({ action: { kind: "new-profile" }, mode: "unsaved-invalid" });
        return;
      }
      setSyncedPropId(res.profile.id);
      onProfilesChanged(res.next, res.profile.id);
      executeAction({ kind: "new-profile" }, "Previous profile saved.", res.next);
      return;
    }
    if (isSavedDirty) {
      setPendingPrompt({ action: { kind: "new-profile" }, mode: "saved-dirty" });
      return;
    }
    executeAction({ kind: "new-profile" }, null);
  };

  const handleSelectProfileChange = (targetValue: string) => {
    const currentValue = isUnsavedDraft ? draft.id : (draftSourceId ?? "");
    if (targetValue === currentValue) {
      return;
    }
    const action: PendingProfileAction = { kind: "switch-profile", targetProfileId: targetValue };
    if (isUnsavedDraft && isDefaultEmptyProfile(draft)) {
      executeAction(action, null);
      return;
    }
    if (isUnsavedDraft) {
      setPendingPrompt({ action, mode: "unsaved-switch" });
      return;
    }
    if (isSavedDirty) {
      setPendingPrompt({ action, mode: "saved-dirty" });
      return;
    }
    executeAction(action, null);
  };

  const handlePromptSaveAndContinue = async () => {
    if (!pendingPrompt) return;
    const { action } = pendingPrompt;
    setErrors([]);
    setNotice(null);
    const res = await persistProfileAndOverrides(draft);
    if (!res.valid) {
      setPendingPrompt(null);
      setErrors(res.errors);
      return;
    }
    setPendingPrompt(null);
    if (action.kind === "new-profile") {
      setSyncedPropId(res.profile.id);
      onProfilesChanged(res.next, res.profile.id);
      executeAction(action, "Previous profile saved.", res.next);
      return;
    }
    const found = res.next.find((p) => p.id === action.targetProfileId);
    onProfilesChanged(res.next, found?.id ?? res.profile.id);
    if (found) {
      setSyncedPropId(found.id);
      setDraft(cloneProfile(found));
      setDraftSourceId(found.id);
      setErrors([]);
      setNotice("Previous profile saved.");
    }
  };

  const handlePromptDiscardAndContinue = () => {
    if (!pendingPrompt) return;
    const { action } = pendingPrompt;
    setPendingPrompt(null);
    executeAction(action, null);
  };

  const applyPreset = (preset: ScoringPreset) => {
    setDraft({
      ...draft,
      basePoints: preset.basePoints,
      multiplier: preset.multiplier,
      multiplierMode: preset.multiplierMode,
      endMultiplier: preset.endMultiplier,
      multiplierStep: preset.multiplierStep,
      baseWeight: preset.baseWeight,
      timeWeight: preset.timeWeight,
      fff: JSON.parse(JSON.stringify(preset.fff)) as FffConfig,
      fffBonusPoints:
        preset.fff.mode === "TOP_3" ? [...preset.fff.bonusPoints] as [number, number, number] : draft.fffBonusPoints,
    });
    setNotice(`Applied "${preset.name}" preset. Save to keep it.`);
  };

  const setSpeedPercent = (percent: number) => {
    const clamped = Math.min(100, Math.max(0, percent));
    const timeWeight = Math.round(clamped) / 100;
    const baseWeight = Math.round((1 - timeWeight) * 100) / 100;
    setDraft({ ...draft, baseWeight, timeWeight });
  };

  const updateOverride = (questionId: string, patch: Partial<QuestionScoringOverride>) => {
    const nextOv = { ...bankOverrides };
    const merged: QuestionScoringOverride = {
      ...(nextOv[questionId] ?? {}),
      ...patch,
    };
    if (merged.basePoints === undefined && merged.multiplier === undefined) {
      delete nextOv[questionId];
    } else {
      nextOv[questionId] = merged;
    }
    setBankOverrides(nextOv);
    setOverridesDirty(true);
  };

  const sidebarSections: EditorSidebarSection[] = [
    { id: "se-profile-manager", label: "Profile & Presets" },
    { id: "se-base-speed", label: "Base Points & Speed" },
    { id: "se-multiplier", label: "Question Multiplier" },
    { id: "se-fff", label: "Fastest Finger First" },
    ...(activeBank && activeBank.questions.length > 0
      ? [{ id: "se-per-question", label: "Per-Question Overrides", badge: String(activeBank.questions.length) }]
      : []),
    { id: "se-actions", label: "Save Profile" },
  ];

  return (
    <EditorLayout title="Scoring" sections={sidebarSections}>
    <div className="card">
      <div className="editor-header">
        <div>
          <h2>Points &amp; Scoring Editor</h2>
          <p className="editor-subtitle">
            Choose a preset or create your own reusable scoring profile. Per-question tweaks are
            saved separately for each question sheet.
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
          aria-label="Scoring profile scope options"
          style={{ marginBottom: 14 }}
        >
          {scopePrompt.mode === "scoped-options" ? (
            <>
              <strong>Save scoring overrides for "{activeBank?.title}"?</strong>
              <p style={{ margin: "6px 0 10px", fontSize: "0.9rem", color: "var(--text-muted)" }}>
                This sheet has custom per-question scoring overrides. Save this profile only for this sheet, or also save a global copy without overrides.
                {scopePrompt.duplicateProfile
                  ? ` Note: global profile "${scopePrompt.duplicateProfile.name}" already has the same base scoring rules.`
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
                Similar global profile "{scopePrompt.duplicateProfile?.name}" already exists.
              </strong>
              <p style={{ margin: "6px 0 10px", fontSize: "0.9rem", color: "var(--text-muted)" }}>
                You can reuse the existing global profile or save this as a separate profile anyway.
              </p>
              <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                {scopePrompt.duplicateProfile && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      const target = scopePrompt.duplicateProfile!;
                      setScopePrompt(null);
                      executeAction(
                        { kind: "switch-profile", targetProfileId: target.id },
                        `Switched to existing global profile "${target.name}".`
                      );
                    }}
                  >
                    Use "{scopePrompt.duplicateProfile.name}"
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

      <div id="se-profile-manager" className="card-subtle" style={{ marginBottom: 14 }}>
        <div className="scoring-manager-grid">
          <strong className="scoring-manager-heading">Profile &amp; Quick Presets</strong>

          <div className="preset-name-edit scoring-profile-edit">
            <div className="field preset-name-field">
              <label htmlFor="scoring-name">Profile Name</label>
              <input
                id="scoring-name"
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="preset-create-button">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleNewProfile()}
              >
                + New Profile
              </button>
            </div>
          </div>

          <div className="profile-picker scoring-profile-picker">
            <div className="profile-picker-header">
              <label htmlFor="scoring-select">Saved Profiles</label>
              <div className="quick-action-pills" role="group" aria-label="Quick scoring presets">
                {SCORING_PRESETS.map((preset) => {
                  const isSelected = selectedPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`quick-action-pill ${isSelected ? "active" : ""}`}
                      aria-pressed={isSelected}
                      title={preset.description}
                      onClick={() => applyPreset(preset)}
                    >
                      {preset.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <select
              id="scoring-select"
              aria-label="Saved Profiles"
              value={isUnsavedDraft ? draft.id : (draftSourceId ?? "")}
              onChange={(e) => handleSelectProfileChange(e.target.value)}
            >
              {isUnsavedDraft && (
                <option value={draft.id}>
                  {draft.name.trim() || "New Profile"} (unsaved)
                </option>
              )}
              {globalProfiles.length > 0 && (
                <optgroup label="Global Presets">
                  {globalProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {scopedProfiles.length > 0 && (
                <optgroup label={`For This Sheet${activeBank ? ` (${activeBank.title})` : ""}`}>
                  {scopedProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        </div>
      </div>

      <div id="se-base-speed" className="card-subtle" style={{ marginBottom: 14 }}>
        <div className="row-between" style={{ marginBottom: 8, flexWrap: "wrap", gap: 8 }}>
          <strong>Base Points &amp; Speed Share</strong>
        </div>
        <div className="scoring-speed-base-grid">
          <div className="scoring-speed-share">
            <div className="scoring-speed-label-row">
              <label htmlFor="speed-bonus-slider">
                <strong>Speed Bonus Share: {speedPercent}%</strong>
              </label>
              <div className="scoring-speed-summary">
                <button
                  type="button"
                  className="scoring-speed-info-trigger"
                  aria-label="Speed Bonus Share information"
                  aria-expanded={speedShareInfoOpen}
                  aria-controls="speed-bonus-info"
                  onClick={() => setSpeedShareInfoOpen((open) => !open)}
                >
                  i
                </button>
                <span className="scoring-speed-summary-text">
                  {100 - speedPercent}% accuracy · {speedPercent}% speed
                </span>
                <div
                  id="speed-bonus-info"
                  className="scoring-speed-info-popup"
                  role="note"
                  hidden={!speedShareInfoOpen}
                >
                  Controls how much of Base Points depends on answering quickly. At 0%, every
                  correct answer earns full points. At 100%, points scale linearly from full
                  (instant) to 0 (last second).
                </div>
              </div>
            </div>
            <input
              id="speed-bonus-slider"
              className="speed-bonus-slider"
              type="range"
              min={0}
              max={100}
              step={5}
              value={speedPercent}
              onChange={(e) => setSpeedPercent(Number(e.target.value))}
              style={speedSliderStyle}
            />
            <div className="row scoring-speed-preview">
              <span>
                Instant answer: <strong>{previewInstant}</strong>
              </span>
              <span>
                Halfway: <strong>{previewHalf}</strong>
              </span>
              <span>
                Last second: <strong>{previewLast}</strong>
              </span>
            </div>
          </div>
          <div className="field scoring-base-points-field">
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
        </div>
      </div>

      <div id="se-multiplier" className="card-subtle" style={{ marginBottom: 14 }}>
        <div className="row-between" style={{ marginBottom: 8, flexWrap: "wrap", gap: 8 }}>
          <strong>Question Multiplier</strong>
          {hasCustomMultiplierOverride && (
            <span className="pill">Custom per-question multipliers active</span>
          )}
        </div>
        <div className="row" style={{ gap: 12, flexWrap: "wrap" }}>
          <div className="field" style={{ flex: "1 1 220px", marginBottom: 0 }}>
            <label htmlFor="multiplier-mode">Multiplier Mode</label>
            <select
              id="multiplier-mode"
              value={multiplierMode}
              onChange={(e) => {
                const nextMode = e.target.value as MultiplierMode;
                setDraft({
                  ...draft,
                  multiplierMode: nextMode,
                  endMultiplier:
                    nextMode === "INCREASING_LIMIT" ? (draft.endMultiplier ?? Math.max(2, draft.multiplier)) : draft.endMultiplier,
                  multiplierStep:
                    nextMode === "INCREASING_STEP" ? (draft.multiplierStep ?? 0.5) : draft.multiplierStep,
                });
              }}
            >
              <option value="LINEAR">Linear (same multiplier for all)</option>
              <option value="INCREASING_LIMIT">Increasing (ramp to upper limit)</option>
              <option value="INCREASING_STEP">Increasing (fixed step per question)</option>
            </select>
          </div>
          <div className="field" style={{ flex: "1 1 140px", marginBottom: 0 }}>
            <label htmlFor="multiplier">
              {multiplierMode === "LINEAR" ? "Multiplier (0.5–10)" : "Start Multiplier"}
            </label>
            <input
              id="multiplier"
              type="number"
              step="0.25"
              min={0.5}
              max={10}
              value={draft.multiplier}
              onChange={(e) => setDraft({ ...draft, multiplier: Number(e.target.value) })}
            />
          </div>
          {multiplierMode === "INCREASING_LIMIT" && (
            <div className="field" style={{ flex: "1 1 140px", marginBottom: 0 }}>
              <label htmlFor="end-multiplier">End Multiplier (last Q)</label>
              <input
                id="end-multiplier"
                type="number"
                step="0.25"
                min={0.5}
                max={10}
                value={draft.endMultiplier ?? 2}
                onChange={(e) => setDraft({ ...draft, endMultiplier: Number(e.target.value) })}
              />
            </div>
          )}
          {multiplierMode === "INCREASING_STEP" && (
            <div className="field" style={{ flex: "1 1 140px", marginBottom: 0 }}>
              <label htmlFor="multiplier-step">Step per Question (+)</label>
              <input
                id="multiplier-step"
                type="number"
                step="0.25"
                min={0}
                max={5}
                value={draft.multiplierStep ?? 0.5}
                onChange={(e) => setDraft({ ...draft, multiplierStep: Number(e.target.value) })}
              />
            </div>
          )}
        </div>
      </div>

      <div id="se-fff" className="card-subtle" style={{ marginBottom: 14 }}>
        <div className="row-between" style={{ marginBottom: 8, flexWrap: "wrap", gap: 8 }}>
          <strong>Fastest Finger First (Bonus Points)</strong>
          <select
            id="fff-mode"
            aria-label="Fastest Finger First Mode"
            value={fff.mode}
            onChange={(e) => {
              const mode = e.target.value as FffConfig["mode"];
              if (mode === "TOP_3") {
                setDraft({
                  ...draft,
                  fff: { mode: "TOP_3", bonusPoints: [...draft.fffBonusPoints] as [number, number, number] },
                });
              } else if (mode === "TOP_N_DECAY") {
                setDraft({
                  ...draft,
                  fff: { mode: "TOP_N_DECAY", maxBonus: 500, topN: 5 },
                });
              } else {
                setDraft({
                  ...draft,
                  fff: { mode: "AUTO", maxBonus: 500 },
                });
              }
            }}
          >
            <option value="TOP_3">Top 3 (custom bonuses)</option>
            <option value="TOP_N_DECAY">Top N Decay (max bonus + count)</option>
            <option value="AUTO">Auto (all correct decay to 0)</option>
          </select>
        </div>

        {fff.mode === "TOP_3" && (
          <div className="row" style={{ gap: 12 }}>
            <div className="field" style={{ flex: 1, marginBottom: 0 }}>
              <label htmlFor="fff-1">#1 Bonus</label>
              <input
                id="fff-1"
                type="number"
                min={0}
                value={fff.bonusPoints[0]}
                onChange={(e) => {
                  const next: [number, number, number] = [
                    Number(e.target.value),
                    fff.bonusPoints[1],
                    fff.bonusPoints[2],
                  ];
                  setDraft({ ...draft, fffBonusPoints: next, fff: { mode: "TOP_3", bonusPoints: next } });
                }}
              />
            </div>
            <div className="field" style={{ flex: 1, marginBottom: 0 }}>
              <label htmlFor="fff-2">#2 Bonus</label>
              <input
                id="fff-2"
                type="number"
                min={0}
                value={fff.bonusPoints[1]}
                onChange={(e) => {
                  const next: [number, number, number] = [
                    fff.bonusPoints[0],
                    Number(e.target.value),
                    fff.bonusPoints[2],
                  ];
                  setDraft({ ...draft, fffBonusPoints: next, fff: { mode: "TOP_3", bonusPoints: next } });
                }}
              />
            </div>
            <div className="field" style={{ flex: 1, marginBottom: 0 }}>
              <label htmlFor="fff-3">#3 Bonus</label>
              <input
                id="fff-3"
                type="number"
                min={0}
                value={fff.bonusPoints[2]}
                onChange={(e) => {
                  const next: [number, number, number] = [
                    fff.bonusPoints[0],
                    fff.bonusPoints[1],
                    Number(e.target.value),
                  ];
                  setDraft({ ...draft, fffBonusPoints: next, fff: { mode: "TOP_3", bonusPoints: next } });
                }}
              />
            </div>
          </div>
        )}

        {fff.mode === "TOP_N_DECAY" && (
          <div>
            <div className="row" style={{ gap: 12 }}>
              <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                <label htmlFor="fff-max-bonus">Highest Bonus (#1)</label>
                <input
                  id="fff-max-bonus"
                  type="number"
                  min={0}
                  value={fff.maxBonus}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fff: { ...fff, maxBonus: Number(e.target.value) },
                    })
                  }
                />
              </div>
              <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                <label htmlFor="fff-top-n">Top Participants (N)</label>
                <input
                  id="fff-top-n"
                  type="number"
                  min={1}
                  max={500}
                  value={fff.topN}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      fff: { ...fff, topN: Number(e.target.value) },
                    })
                  }
                />
              </div>
            </div>
            <p style={{ margin: "8px 0 0", fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Preview:{" "}
              {Array.from({ length: Math.min(5, Math.max(1, fff.topN)) }, (_, idx) => {
                const r = idx + 1;
                return `#${r}: +${computeFffBonus(r, fff.topN, { ...draft, fff })}`;
              }).join(" · ")}
              {fff.topN > 5 ? ` · … · #${fff.topN}: +${computeFffBonus(fff.topN, fff.topN, { ...draft, fff })}` : ""}
            </p>
          </div>
        )}

        {fff.mode === "AUTO" && (
          <div>
            <div className="field" style={{ maxWidth: 240, marginBottom: 6 }}>
              <label htmlFor="fff-auto-max">Highest Bonus (#1)</label>
              <input
                id="fff-auto-max"
                type="number"
                min={0}
                value={fff.maxBonus}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    fff: { mode: "AUTO", maxBonus: Number(e.target.value) },
                  })
                }
              />
            </div>
            <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>
              Decreases linearly across all players who answer correctly. Fastest gets +
              {fff.maxBonus}; slowest correct player gets +0.
            </p>
          </div>
        )}
      </div>

      {activeBank && activeBank.questions.length > 0 && (
        <div id="se-per-question" className="card-subtle" style={{ marginBottom: 14 }}>
          <div className="row-between" style={{ marginBottom: 6, flexWrap: "wrap", gap: 6 }}>
            <strong>Per-Question Customizations ({activeBank.title})</strong>
            <span style={{ fontSize: "0.8rem", color: "var(--text-muted)" }}>
              Saved for this question sheet only — never stored in global presets.
            </span>
          </div>
          <div style={{ marginTop: 8 }}>
            <table className="overrides-table">
              <colgroup>
                <col style={{ width: "50%" }} />
                <col style={{ width: "25%" }} />
                <col style={{ width: "25%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Question</th>
                  <th>Base Pts</th>
                  <th>Mult</th>
                </tr>
              </thead>
              <tbody>
                {activeBank.questions.map((q, idx) => {
                  const ov = bankOverrides[q.id] ?? {};
                  const computed = resolveQuestionScoring(
                    q.id,
                    { ...draft, overrides: {} },
                    idx,
                    activeBank.questions.length
                  );
                  return (
                    <tr key={q.id}>
                      <td>
                        #{idx + 1}: {q.prompt.slice(0, 60) || "(Untitled)"}
                      </td>
                      <td>
                        <input
                          type="number"
                          aria-label={`Q${idx + 1} base points override`}
                          placeholder={String(computed.basePoints)}
                          value={ov.basePoints ?? ""}
                          onChange={(e) =>
                            updateOverride(q.id, {
                              basePoints: e.target.value === "" ? undefined : Number(e.target.value),
                            })
                          }
                        />
                      </td>
                      <td>
                        <input
                          type="number"
                          aria-label={`Q${idx + 1} multiplier override`}
                          step="0.25"
                          placeholder={String(computed.multiplier)}
                          value={ov.multiplier ?? ""}
                          onChange={(e) =>
                            updateOverride(q.id, {
                              multiplier: e.target.value === "" ? undefined : Number(e.target.value),
                            })
                          }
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

      <div id="se-actions" className="editor-footer-bar" style={{ justifyContent: "flex-end" }}>
        <button type="button" className="btn btn-primary" onClick={() => void handleSave()}>
          Save Scoring Profile
        </button>
      </div>

      {pendingPrompt && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Unsaved Profile Changes"
        >
          <div className="modal-panel">
            {pendingPrompt.mode === "unsaved-invalid" && (
              <>
                <h3 style={{ marginTop: 0 }}>Profile is incomplete</h3>
                <p style={{ color: "var(--text-muted)" }}>
                  Fix the validation errors above before saving, or discard this unsaved profile.
                </p>
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPendingPrompt(null)}
                  >
                    Keep Editing
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handlePromptDiscardAndContinue}
                  >
                    Discard &amp; Start New
                  </button>
                </div>
              </>
            )}

            {pendingPrompt.mode === "unsaved-switch" && (
              <>
                <h3 style={{ marginTop: 0 }}>Save unsaved profile?</h3>
                <p style={{ color: "var(--text-muted)" }}>
                  You have unsaved changes on &ldquo;{draft.name.trim() || "New Profile"}&rdquo;.
                  Save it before switching, or discard it.
                </p>
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPendingPrompt(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handlePromptDiscardAndContinue}
                  >
                    Discard &amp; Switch
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handlePromptSaveAndContinue()}
                  >
                    Save &amp; Switch
                  </button>
                </div>
              </>
            )}

            {pendingPrompt.mode === "saved-dirty" && (
              <>
                <h3 style={{ marginTop: 0 }}>Update existing profile?</h3>
                <p style={{ color: "var(--text-muted)" }}>
                  You have unsaved changes to &ldquo;{sourceProfile?.name ?? draft.name}&rdquo;.
                  Update it or revert your changes?
                </p>
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPendingPrompt(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handlePromptDiscardAndContinue}
                  >
                    {pendingPrompt.action.kind === "new-profile"
                      ? "Revert & Start New"
                      : "Revert & Switch"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handlePromptSaveAndContinue()}
                  >
                    {pendingPrompt.action.kind === "new-profile"
                      ? "Update & Start New"
                      : "Update & Switch"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
    </EditorLayout>
  );
}
