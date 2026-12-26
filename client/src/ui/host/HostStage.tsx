import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  computeRemainingMs,
  findLocalImageQuestions,
  formatCorrectAnswer,
  generateSecureToken,
  getQuizMode,
  listQuizModes,
  partitionPresetsByScope,
  rankTeamLeaderboard,
  type HostSessionSnapshot,
  type ModeSettings,
  type Question,
  type QuestionBank,
  type ScoringProfile,
  type SessionReport,
  type TeamConfig,
} from "@quiz-platform/shared";
import { AdManager } from "../../ads/adManager.js";
import {
  type HostEngineStateView,
  HostGameEngine,
} from "../../engine/hostGameEngine.js";
import { HostPeerManager } from "../../network/hostPeerManager.js";
import { SignalingClient, type SignalingStatus } from "../../network/signalingClient.js";
import { type QuizDb, base64ToUint8 } from "../../storage/quizDb.js";
import { ReportView } from "../shared/ReportView.js";

export interface HostStageProps {
  db: QuizDb;
  banks: QuestionBank[];
  profiles: ScoringProfile[];
  modeSettingsList: ModeSettings<unknown>[];
  selectedBankId: string | null;
  selectedProfileId: string | null;
  selectedModeId: string | null;
  onSelectBank: (id: string) => void;
  onSelectProfile: (id: string) => void;
  onSelectMode: (id: string) => void;
  initialForceRelay?: boolean;
  forceRelay?: boolean;
  onOpenHistory?: () => void;
  onOpenEditor?: () => void;
}

const TILE_SHAPES = ["▲", "◆", "●", "■", "★", "⬟"];

export function buildJoinInviteUrl(roomCode: string): string {
  const base = import.meta.env.BASE_URL || "/";
  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return `${window.location.origin}${normalizedBase}?room=${encodeURIComponent(roomCode)}`;
}

export function HostStage({
  db,
  banks,
  profiles,
  modeSettingsList,
  selectedBankId,
  selectedProfileId,
  selectedModeId,
  onSelectBank,
  onSelectProfile,
  onSelectMode,
  initialForceRelay = false,
  forceRelay: forceRelayProp,
  onOpenHistory,
  onOpenEditor,
}: HostStageProps) {
  const forceRelay = forceRelayProp ?? initialForceRelay;
  const [signalingStatus, setSignalingStatus] = useState<SignalingStatus>("disconnected");
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [selectedGameModeId, setSelectedGameModeId] = useState<string | null>(null);
  const [teamConfig, setTeamConfig] = useState<TeamConfig>({
    enabled: false,
    maxTeamSize: 4,
    allowSolo: true,
  });
  const [expectLargeRoom, setExpectLargeRoom] = useState(false);
  const [showAllRacePlayers, setShowAllRacePlayers] = useState(false);
  const [engineState, setEngineState] = useState<HostEngineStateView | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrZoomed, setQrZoomed] = useState(false);
  const qrCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrZoomCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [autoAdvanceRemainingMs, setAutoAdvanceRemainingMs] = useState(0);
  const [autoAdvancePaused, setAutoAdvancePaused] = useState(false);
  const autoAdvanceDeadlineRef = useRef<number | null>(null);
  const autoAdvanceFiredKeyRef = useRef<string | null>(null);
  const [showReport, setShowReport] = useState(false);
  const [pastReports, setPastReports] = useState<SessionReport[]>([]);
  const [selectedPastReport, setSelectedPastReport] = useState<SessionReport | null>(null);
  const [recoverableSnapshot, setRecoverableSnapshot] = useState<HostSessionSnapshot | null>(null);
  const [localAssetUrls, setLocalAssetUrls] = useState<Record<string, string>>({});

  const signalingRef = useRef<SignalingClient | null>(null);
  const peerManagerRef = useRef<HostPeerManager | null>(null);
  const engineRef = useRef<HostGameEngine | null>(null);
  const adManagerRef = useRef<AdManager>(new AdManager());
  const bannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    void db.getLatestSnapshot().then((snap) => {
      if (active && snap && snap.phase !== "PODIUM") {
        setRecoverableSnapshot(snap);
      }
    });
    void db.listReports().then((list) => {
      if (active) setPastReports(list);
    });
    return () => {
      active = false;
    };
  }, [db]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void engineRef.current?.checkDeadline();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (
      !engineState ||
      (engineState.phase !== "QUESTION_ACTIVE" && engineState.phase !== "RACE_ACTIVE")
    ) {
      setRemainingMs(0);
      return;
    }
    const tick = () => {
      setRemainingMs(computeRemainingMs(engineState.questionEndsAtMs, Date.now()));
    };
    tick();
    const id = setInterval(tick, 150);
    return () => clearInterval(id);
  }, [engineState?.phase, engineState?.questionEndsAtMs]);

  useEffect(() => {
    const phase = engineState?.phase;
    const isAutoPhase = phase === "QUESTION_REVEAL" || phase === "LEADERBOARD";
    if (!engineState?.autoAdvance || !isAutoPhase) {
      autoAdvanceDeadlineRef.current = null;
      autoAdvanceFiredKeyRef.current = null;
      setAutoAdvanceRemainingMs(0);
      setAutoAdvancePaused(false);
      return;
    }
    const delayMs = Math.max(1000, engineState.autoAdvanceDelaySec * 1000);
    autoAdvanceDeadlineRef.current = Date.now() + delayMs;
    autoAdvanceFiredKeyRef.current = null;
    setAutoAdvanceRemainingMs(delayMs);
    setAutoAdvancePaused(false);
  }, [
    engineState?.phase,
    engineState?.questionIndex,
    engineState?.autoAdvance,
    engineState?.autoAdvanceDelaySec,
  ]);

  useEffect(() => {
    const phase = engineState?.phase;
    const isAutoPhase = phase === "QUESTION_REVEAL" || phase === "LEADERBOARD";
    if (!engineState?.autoAdvance || !isAutoPhase || autoAdvancePaused) {
      return;
    }
    const phaseKey = `${phase}:${engineState.questionIndex}`;
    const tick = () => {
      const deadline = autoAdvanceDeadlineRef.current;
      if (deadline === null) return;
      const left = Math.max(0, deadline - Date.now());
      setAutoAdvanceRemainingMs(left);
      if (left <= 0 && autoAdvanceFiredKeyRef.current !== phaseKey) {
        autoAdvanceFiredKeyRef.current = phaseKey;
        if (phase === "QUESTION_REVEAL") {
          void adManagerRef.current.showInterstitial("round-interstitial");
          void engineRef.current?.showLeaderboard();
        } else if (phase === "LEADERBOARD") {
          void engineRef.current?.nextQuestion();
        }
      }
    };
    tick();
    const id = setInterval(tick, 150);
    return () => clearInterval(id);
  }, [
    engineState?.phase,
    engineState?.questionIndex,
    engineState?.autoAdvance,
    autoAdvancePaused,
  ]);

  const handleToggleAutoAdvancePause = () => {
    if (autoAdvancePaused) {
      autoAdvanceDeadlineRef.current = Date.now() + Math.max(0, autoAdvanceRemainingMs);
      setAutoAdvancePaused(false);
    } else {
      const left =
        autoAdvanceDeadlineRef.current !== null
          ? Math.max(0, autoAdvanceDeadlineRef.current - Date.now())
          : autoAdvanceRemainingMs;
      setAutoAdvanceRemainingMs(left);
      autoAdvanceDeadlineRef.current = null;
      setAutoAdvancePaused(true);
    }
  };

  useEffect(() => {
    if (engineState?.phase === "LOBBY" && bannerRef.current) {
      void adManagerRef.current.renderBanner(bannerRef.current, "lobby-banner");
    }
    if (engineState?.phase === "QUESTION_INTRO") {
      adManagerRef.current.dismissActiveInterstitial();
    }
  }, [engineState?.phase]);

  useEffect(() => {
    if (!engineState?.roomCode || !qrCanvasRef.current) {
      return;
    }
    const url = buildJoinInviteUrl(engineState.roomCode);
    void QRCode.toCanvas(qrCanvasRef.current, url, { width: 170, margin: 1 }).catch(() => {
      // ignore QR render errors in headless tests without canvas
    });
  }, [engineState?.roomCode, engineState?.phase]);

  useEffect(() => {
    if (!qrZoomed || !engineState?.roomCode || !qrZoomCanvasRef.current) {
      return;
    }
    const url = buildJoinInviteUrl(engineState.roomCode);
    void QRCode.toCanvas(qrZoomCanvasRef.current, url, { width: 340, margin: 2 }).catch(() => {
      // ignore QR render errors in headless tests without canvas
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setQrZoomed(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [qrZoomed, engineState?.roomCode]);

  useEffect(() => {
    const q = engineState?.currentQuestion;
    if (!q?.image || !("assetId" in q.image) || !q.image.assetId) return;
    const assetId = q.image.assetId;
    if (localAssetUrls[assetId]) return;

    let cancelled = false;
    void db.getAsset(assetId).then((record) => {
      if (!record || cancelled) return;
      const bytes = base64ToUint8(record.dataBase64);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: record.mimeType });
      const blobUrl = URL.createObjectURL(blob);
      setLocalAssetUrls((prev) => ({ ...prev, [assetId]: blobUrl }));
    });
    return () => {
      cancelled = true;
    };
  }, [db, engineState?.currentQuestion, localAssetUrls]);

  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
      peerManagerRef.current?.dispose();
      signalingRef.current?.close();
    };
  }, []);

  const cleanupSession = () => {
    engineRef.current?.dispose();
    engineRef.current = null;
    peerManagerRef.current?.dispose();
    peerManagerRef.current = null;
    signalingRef.current?.close();
    signalingRef.current = null;
    setCreatingRoom(false);
    setEngineState(null);
    setShowReport(false);
  };

  const attachEngineSession = (
    signaling: SignalingClient,
    peerManager: HostPeerManager,
    engine: HostGameEngine
  ) => {
    signalingRef.current = signaling;
    peerManagerRef.current = peerManager;
    engineRef.current = engine;
    engine.onStateChange((view) => {
      setEngineState(view);
      if (view.phase === "PODIUM") {
        void db.listReports().then(setPastReports);
      }
    });
  };

  const handleLaunchRoom = async () => {
    setRoomError(null);
    const bank = banks.find((b) => b.id === selectedBankId) ?? banks[0];
    const profile = profiles.find((p) => p.id === selectedProfileId) ?? profiles[0];
    const availableGameModes = listQuizModes();
    const initialPreset = modeSettingsList.find((m) => m.id === selectedModeId) ?? modeSettingsList[0] ?? null;
    const effectiveGameModeId =
      selectedGameModeId && getQuizMode(selectedGameModeId)
        ? selectedGameModeId
        : initialPreset?.modeId ?? availableGameModes[0]?.id ?? "classic";
    const modeScopedList = modeSettingsList.filter((m) => m.modeId === effectiveGameModeId);
    const { global: launchGlobalModes, scoped: launchScopedModes } = partitionPresetsByScope(
      modeScopedList,
      bank?.id ?? null
    );
    const launchVisibleModes = [...launchGlobalModes, ...launchScopedModes];
    const mode =
      launchVisibleModes.find((m) => m.id === selectedModeId) ?? launchVisibleModes[0] ?? null;

    if (!bank || bank.questions.length === 0) {
      setRoomError("Create or select a valid Question Sheet with at least 1 question first.");
      return;
    }
    if (!profile || !mode) {
      setRoomError("Scoring Profile and a matching Mode Settings preset for the selected Quiz Mode are required.");
      return;
    }

    cleanupSession();
    setCreatingRoom(true);
    const bankOverrides = await db.getBankScoringOverrides(bank.id);
    const effectiveProfile = {
      ...profile,
      overrides: bankOverrides?.overrides ?? {},
    };
    const hostToken = generateSecureToken();
    const signaling = new SignalingClient();
    signaling.onStatusChange(setSignalingStatus);
    signaling.connect();

    const unsub = signaling.onMessage((msg) => {
      if (msg.type === "ROOM_CREATED") {
        unsub();
        setCreatingRoom(false);
        const peerManager = new HostPeerManager({
          signaling,
          roomCode: msg.roomCode,
          forceRelay,
        });
        const engine = new HostGameEngine({
          db,
          transport: peerManager,
          bank,
          scoringProfile: effectiveProfile,
          modeSettings: mode,
          roomCode: msg.roomCode,
          hostToken,
          teamConfig,
        });
        attachEngineSession(signaling, peerManager, engine);
      } else if (msg.type === "ROOM_ERROR") {
        setCreatingRoom(false);
        setRoomError(`${msg.code}: ${msg.message}`);
      }
    });

    signaling.onOpen(() => {
      if (!engineRef.current) {
        signaling.send({ type: "CREATE_ROOM", hostToken });
      } else {
        // Signaling restarted or dropped: attempt reclaim, or recreate same room code if free
        const current = engineRef.current.getStateView();
        signaling.send({
          type: "RECLAIM_ROOM",
          roomCode: current.roomCode,
          hostToken,
        });
      }
    });
  };

  const handleResumeSnapshot = async () => {
    if (!recoverableSnapshot) return;
    setRoomError(null);
    cleanupSession();

    const snap = recoverableSnapshot;
    const signaling = new SignalingClient();
    signaling.onStatusChange(setSignalingStatus);
    signaling.connect();

    const peerManager = new HostPeerManager({
      signaling,
      roomCode: snap.roomCode,
      forceRelay,
    });
    peerManager.seedKnownTokens(snap.playerTokens);

    const engine = await HostGameEngine.restoreFromSnapshot(snap, db, peerManager);
    attachEngineSession(signaling, peerManager, engine);
    setRecoverableSnapshot(null);

    signaling.onMessage((msg) => {
      if (msg.type === "ROOM_ERROR" && msg.code === "ROOM_NOT_FOUND") {
        // Signaling server restarted; recreate room with same code if free
        signaling.send({
          type: "CREATE_ROOM",
          hostToken: snap.hostToken,
          preferredRoomCode: snap.roomCode,
        });
      } else if (msg.type === "ROOM_ERROR") {
        setRoomError(`${msg.code}: ${msg.message}`);
      } else if (msg.type === "ROOM_CREATED") {
        peerManager.setRoomCode(msg.roomCode);
      }
    });

    signaling.onOpen(() => {
      signaling.send({
        type: "RECLAIM_ROOM",
        roomCode: snap.roomCode,
        hostToken: snap.hostToken,
      });
    });
  };

  const inviteUrl = useMemo(
    () => (engineState?.roomCode ? buildJoinInviteUrl(engineState.roomCode) : ""),
    [engineState?.roomCode]
  );

  const handleCopyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const resolveImageSrc = (q: Question | null): string | null => {
    if (!q?.image) return null;
    if ("url" in q.image && q.image.url) return q.image.url;
    if ("assetId" in q.image && q.image.assetId) {
      return localAssetUrls[q.image.assetId] ?? null;
    }
    return null;
  };

  if (selectedPastReport) {
    return (
      <ReportView
        report={selectedPastReport}
        viewerRole="host"
        onClose={() => setSelectedPastReport(null)}
      />
    );
  }

  if (showReport && engineState?.lastReport) {
    return (
      <ReportView
        report={engineState.lastReport}
        viewerRole="host"
        onClose={() => setShowReport(false)}
      />
    );
  }

  if (!engineState) {
    const activeBank = banks.find((b) => b.id === selectedBankId) ?? banks[0] ?? null;
    const activeBankId = activeBank?.id ?? null;
    const { global: globalProfiles, scoped: scopedProfiles } = partitionPresetsByScope(
      profiles,
      activeBankId
    );
    const visibleProfiles = [...globalProfiles, ...scopedProfiles];
    const effectiveSelectedProfileId = visibleProfiles.some((p) => p.id === selectedProfileId)
      ? selectedProfileId!
      : visibleProfiles[0]?.id ?? "";

    const availableGameModes = listQuizModes();
    const initialModePreset =
      modeSettingsList.find((m) => m.id === selectedModeId) ?? modeSettingsList[0] ?? null;
    const effectiveGameModeId =
      selectedGameModeId && getQuizMode(selectedGameModeId)
        ? selectedGameModeId
        : initialModePreset?.modeId ?? availableGameModes[0]?.id ?? "classic";
    const modesForSelectedGameMode = modeSettingsList.filter(
      (m) => m.modeId === effectiveGameModeId
    );
    const { global: globalModes, scoped: scopedModes } = partitionPresetsByScope(
      modesForSelectedGameMode,
      activeBankId
    );
    const visibleModes = [...globalModes, ...scopedModes];
    const effectiveSelectedModeId = visibleModes.some((m) => m.id === selectedModeId)
      ? selectedModeId!
      : visibleModes[0]?.id ?? "";

    const localImageQs = activeBank ? findLocalImageQuestions(activeBank.questions) : [];
    const blockForLocalImages =
      localImageQs.length > 0 && (effectiveGameModeId === "race" || expectLargeRoom);

    return (
      <div>
        {banks.length > 0 && (
          <div className="banner-info">
            <strong>Before you host:</strong> Use a stable upload connection and keep this tab open during the quiz.
          </div>
        )}

        {roomError && (
          <div className="banner-error" role="alert">
            {roomError}
          </div>
        )}

        {creatingRoom && (
          <div className="banner-info">
            Connecting to signaling server ({signalingStatus})... On a free Render instance, waking from idle spin-down can take 30–50 seconds.
          </div>
        )}

        {recoverableSnapshot && (
          <div className="card">
            <div className="row-between">
              <div>
                <h3 style={{ margin: 0 }}>Resume Interrupted Session?</h3>
                <p style={{ margin: "4px 0 0", color: "var(--text-muted)" }}>
                  Room <strong>{recoverableSnapshot.roomCode}</strong> ({recoverableSnapshot.bank.title}) was in phase{" "}
                  <strong>{recoverableSnapshot.phase}</strong>.
                </p>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    void db.deleteSnapshot(recoverableSnapshot.sessionId);
                    setRecoverableSnapshot(null);
                  }}
                >
                  Discard
                </button>
                <button type="button" className="btn btn-primary" onClick={() => void handleResumeSnapshot()}>
                  Resume Room {recoverableSnapshot.roomCode}
                </button>
              </div>
            </div>
          </div>
        )}

        {banks.length === 0 ? (
          <div className="card host-first-quiz">
            <div>
              <div className="card-eyebrow">Your first quiz</div>
              <h2>Start with a question sheet</h2>
              <p>
                Add your own questions or import a CSV. Then choose a game mode and start your room.
              </p>
              {onOpenEditor ? (
                <button type="button" className="btn btn-primary" onClick={onOpenEditor}>
                  Create question sheet
                </button>
              ) : (
                <p>Open Question Editor to create or import a sheet.</p>
              )}
            </div>
            <ol className="host-setup-steps" aria-label="Quiz setup steps">
              <li aria-current="step">
                <span>1</span>
                <div>
                  <strong>Add questions</strong>
                  <small>Create a sheet or import CSV</small>
                </div>
              </li>
              <li>
                <span>2</span>
                <div>
                  <strong>Choose how to play</strong>
                  <small>Pick a mode, timer, and scoring</small>
                </div>
              </li>
              <li>
                <span>3</span>
                <div>
                  <strong>Open your room</strong>
                  <small>Share the code or QR link</small>
                </div>
              </li>
            </ol>
          </div>
        ) : (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Launch a Live Quiz Room</h2>
          <div className="two-col-fields" style={{ marginBottom: 14 }}>
            <div className="field">
              <label htmlFor="launch-bank">Question Sheet</label>
              <select
                id="launch-bank"
                value={selectedBankId ?? banks[0]?.id ?? ""}
                onChange={(e) => onSelectBank(e.target.value)}
              >
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title} ({b.questions.length} Qs)
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="launch-game-mode">Quiz Mode</label>
              <select
                id="launch-game-mode"
                value={effectiveGameModeId}
                onChange={(e) => {
                  const nextModeId = e.target.value;
                  setSelectedGameModeId(nextModeId);
                  const matching = modeSettingsList.filter((m) => m.modeId === nextModeId);
                  const { global: nextGlobal, scoped: nextScoped } = partitionPresetsByScope(
                    matching,
                    activeBankId
                  );
                  const nextVisible = [...nextGlobal, ...nextScoped];
                  if (nextVisible.length > 0 && !nextVisible.some((m) => m.id === selectedModeId)) {
                    onSelectMode(nextVisible[0]!.id);
                  }
                }}
              >
                {availableGameModes.map((gm) => (
                  <option key={gm.id} value={gm.id}>
                    {gm.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="launch-scoring">Scoring Profile</label>
              <select
                id="launch-scoring"
                value={effectiveSelectedProfileId}
                onChange={(e) => onSelectProfile(e.target.value)}
              >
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
            <div className="field">
              <label htmlFor="launch-mode">Mode Settings</label>
              <select
                id="launch-mode"
                value={effectiveSelectedModeId}
                onChange={(e) => onSelectMode(e.target.value)}
              >
                {globalModes.length > 0 && (
                  <optgroup label="Global Presets">
                    {globalModes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.timeLimitSec}s)
                      </option>
                    ))}
                  </optgroup>
                )}
                {scopedModes.length > 0 && (
                  <optgroup label={`For This Sheet${activeBank ? ` (${activeBank.title})` : ""}`}>
                    {scopedModes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.timeLimitSec}s)
                      </option>
                    ))}
                  </optgroup>
                )}
                {visibleModes.length === 0 && (
                  <option value="">No presets for this mode</option>
                )}
              </select>
            </div>
          </div>

          <div className="card-subtle" style={{ marginBottom: 14 }}>
            <div className="row-between" style={{ flexWrap: "wrap", gap: 10 }}>
              <div>
                <strong>Play Format</strong>
                <div className="field-hint">
                  Teams works with both Classic and Race to Finish (ranked by team average score).
                </div>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${!teamConfig.enabled ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setTeamConfig((prev) => ({ ...prev, enabled: false }))}
                >
                  Solo
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${teamConfig.enabled ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setTeamConfig((prev) => ({ ...prev, enabled: true }))}
                >
                  Teams
                </button>
              </div>
            </div>
            {teamConfig.enabled && (
              <div className="two-col-fields" style={{ marginTop: 12 }}>
                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="max-team-size">Max Team Size (2–20)</label>
                  <input
                    id="max-team-size"
                    type="number"
                    min={2}
                    max={20}
                    value={teamConfig.maxTeamSize}
                    onChange={(e) =>
                      setTeamConfig((prev) => ({
                        ...prev,
                        maxTeamSize: Math.min(20, Math.max(2, Number(e.target.value) || 2)),
                      }))
                    }
                  />
                </div>
                <label className="checkbox-row" style={{ alignSelf: "end", marginBottom: 6 }}>
                  <input
                    type="checkbox"
                    checked={teamConfig.allowSolo}
                    onChange={(e) =>
                      setTeamConfig((prev) => ({ ...prev, allowSolo: e.target.checked }))
                    }
                  />
                  <span>Allow solo players</span>
                </label>
              </div>
            )}
          </div>

          {visibleModes.length === 0 && (
            <div className="banner-info" style={{ marginTop: 4 }}>
              No saved presets match this Quiz Mode yet. Open Question Editor → Mode &amp; Time to create one.
            </div>
          )}

          {localImageQs.length > 0 && (
            <div className="banner-warn" role="alert" style={{ marginTop: 4 }}>
              {effectiveGameModeId === "race" ? (
                <>
                  <strong>Race to Finish requires HTTPS image URLs.</strong> Question(s){" "}
                  {localImageQs.map((n) => `#${n}`).join(", ")} use local uploaded images. Replace them with HTTPS URLs in Question Editor to launch Race mode.
                </>
              ) : (
                <>
                  <strong>Local uploaded images detected</strong> on question(s){" "}
                  {localImageQs.map((n) => `#${n}`).join(", ")}. For large rooms (200+ players), use HTTPS URLs to avoid high host upload bandwidth and TURN relay usage.
                </>
              )}
            </div>
          )}

          {effectiveGameModeId !== "race" && localImageQs.length > 0 && (
            <label className="checkbox-row" style={{ marginBottom: 12 }}>
              <input
                type="checkbox"
                checked={expectLargeRoom}
                onChange={(e) => setExpectLargeRoom(e.target.checked)}
              />
              <span>Expecting 200+ players (require HTTPS image URLs)</span>
            </label>
          )}

          <button
            type="button"
            className="btn btn-primary"
            disabled={
              visibleModes.length === 0 ||
              blockForLocalImages ||
              creatingRoom
            }
            onClick={() => void handleLaunchRoom()}
          >
            {creatingRoom ? "Connecting to Server..." : "Create Room & Open Lobby"}
          </button>

          {pastReports.length > 0 && onOpenHistory && (
            <p style={{ margin: "14px 0 0", fontSize: "0.9rem", color: "var(--text-muted)" }}>
              {pastReports.length} past session report(s) saved locally.{" "}
              <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenHistory}>
                View History →
              </button>
            </p>
          )}
        </div>
        )}
      </div>
    );
  }

  const currentQ = engineState.currentQuestion;
  const imgSrc = resolveImageSrc(currentQ);

  return (
    <div>
      <div className="stage-status-bar">
        <span>Keep this host tab visible during the quiz.</span>
        <div className="row" style={{ gap: 8 }}>
          <span className="pill">Signaling: {signalingStatus}</span>
          <span className="pill ok">
            Players: {engineState.connectedCount} / {engineState.players.length}
          </span>
        </div>
      </div>

      {roomError && <div className="banner-error">{roomError}</div>}

      {engineState.phase === "LOBBY" && (
        <div className="card">
          <div className="lobby-hero">
            <div>
              <p style={{ margin: "0 0 6px", color: "var(--text-muted)", fontWeight: 700, fontSize: "0.82rem", letterSpacing: "0.06em" }}>
                JOIN WITH CODE OR LINK
              </p>
              <div className="room-code-display">{engineState.roomCode}</div>
              <div className="row" style={{ marginTop: 14 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void handleCopyInvite()}>
                  {copied ? "Copied Invite Link!" : "Copy Invite Link"}
                </button>
                <button type="button" className="btn btn-danger btn-sm" onClick={cleanupSession}>
                  Close Room
                </button>
              </div>
            </div>
            <button
              type="button"
              className="qr-box"
              aria-label={`Enlarge QR code for room ${engineState.roomCode}`}
              onClick={() => setQrZoomed(true)}
            >
              <canvas
                ref={qrCanvasRef}
                aria-label={`QR code for room ${engineState.roomCode}`}
                width={170}
                height={170}
              />
              <div style={{ fontSize: "0.8rem", color: "var(--text-muted)", marginTop: 4 }}>
                Tap to enlarge
              </div>
            </button>
          </div>

          {qrZoomed && (
            <div
              className="modal-backdrop"
              role="dialog"
              aria-modal="true"
              aria-label="Enlarged QR Code"
              onClick={(e) => {
                if (e.target === e.currentTarget) setQrZoomed(false);
              }}
            >
              <div className="modal-panel qr-zoom-panel">
                <div className="row-between" style={{ marginBottom: 12 }}>
                  <strong>Room {engineState.roomCode}</strong>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setQrZoomed(false)}
                  >
                    Close
                  </button>
                </div>
                <canvas
                  ref={qrZoomCanvasRef}
                  aria-label={`Enlarged QR code for room ${engineState.roomCode}`}
                  width={340}
                  height={340}
                />
                <p style={{ margin: "10px 0 0", fontSize: "0.9rem", color: "var(--text-muted)" }}>
                  Scan to join Room <strong>{engineState.roomCode}</strong>
                </p>
              </div>
            </div>
          )}

          <div ref={bannerRef} />

          <h3 style={{ marginTop: 18 }}>Players in Lobby ({engineState.players.length})</h3>
          {engineState.players.length === 0 ? (
            <p style={{ color: "var(--text-muted)" }}>Waiting for players to join...</p>
          ) : (
            <div className="row" style={{ marginBottom: 16 }}>
              {engineState.players.map((p) => (
                <span key={p.playerId} className={`pill ${p.connected ? "ok" : "bad"}`}>
                  {p.nickname} {!p.connected ? "(offline)" : ""}
                </span>
              ))}
            </div>
          )}

          {engineState.teamConfig.enabled && (
            <div className="card-subtle" style={{ marginBottom: 16 }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <strong>Teams ({engineState.teams.length})</strong>
                <span className="pill">Max {engineState.teamConfig.maxTeamSize} / team</span>
              </div>
              {engineState.teams.length === 0 ? (
                <p style={{ margin: 0, color: "var(--text-muted)" }}>
                  Waiting for players to create or join teams...
                </p>
              ) : (
                <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
                  {engineState.teams.map((team) => {
                    const memberNames = team.memberIds
                      .map((id) => engineState.players.find((p) => p.playerId === id)?.nickname)
                      .filter(Boolean);
                    return (
                      <span key={team.teamId} className="pill ok">
                        {team.name} ({team.memberIds.length}/{engineState.teamConfig.maxTeamSize}):{" "}
                        {memberNames.join(", ")}
                      </span>
                    );
                  })}
                </div>
              )}
              {!engineState.teamConfig.allowSolo && engineState.soloConnectedCount > 0 && (
                <div className="banner-warn" style={{ marginTop: 10, marginBottom: 0 }}>
                  {engineState.soloConnectedCount} connected player(s) have not joined a team yet. Solo play is disabled for this room.
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            className="btn btn-primary"
            disabled={
              engineState.totalQuestions === 0 ||
              (engineState.teamConfig.enabled &&
                !engineState.teamConfig.allowSolo &&
                engineState.soloConnectedCount > 0)
            }
            onClick={() => void engineRef.current?.startGame()}
          >
            Start Quiz ({engineState.totalQuestions} Questions)
          </button>
        </div>
      )}

      {engineState.phase === "RACE_ACTIVE" && (
        <div className="card">
          <div className="row-between" style={{ gap: 10, flexWrap: "wrap" }}>
            <span className="pill">Race to Finish</span>
            <div className="row">
              <strong>
                Finished: {engineState.raceFinishedCount} / {engineState.connectedCount}
              </strong>
              <span className="pill">{Math.ceil(remainingMs / 1000)}s left</span>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => void engineRef.current?.endRaceEarly()}
              >
                End Race
              </button>
            </div>
          </div>

          <div className="timer-bar-wrap">
            <div
              className="timer-bar-fill"
              style={{
                width: `${
                  engineState.questionEndsAtMs && engineState.questionStartedAtMs
                    ? Math.min(
                        100,
                        Math.max(
                          0,
                          (remainingMs /
                            Math.max(1, engineState.questionEndsAtMs - engineState.questionStartedAtMs)) *
                            100
                        )
                      )
                    : 0
                }%`,
              }}
            />
          </div>

          <p style={{ color: "var(--text-muted)", marginTop: 0 }}>
            Players are answering at their own pace. Final scores and accuracy-scaled speed bonuses are revealed when the race ends.
          </p>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Player</th>
                  <th>Progress</th>
                  <th>Finish Time</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {[...engineState.players]
                  .sort((a, b) => {
                    const pa = engineState.playerProgress[a.playerId];
                    const pb = engineState.playerProgress[b.playerId];
                    const fa = pa?.finishedAtMs ?? null;
                    const fb = pb?.finishedAtMs ?? null;
                    if (fa !== null && fb === null) return -1;
                    if (fa === null && fb !== null) return 1;
                    if (fa !== null && fb !== null) return fa - fb;
                    return (pb?.currentQuestionIndex ?? 0) - (pa?.currentQuestionIndex ?? 0);
                  })
                  .slice(0, showAllRacePlayers ? engineState.players.length : 25)
                  .map((p, idx) => {
                    const prog = engineState.playerProgress[p.playerId];
                    const answered = prog?.currentQuestionIndex ?? 0;
                    const finMs = prog?.finishedAtMs ?? null;
                    const elapsedSec =
                      finMs !== null && engineState.questionStartedAtMs !== null
                        ? `${((finMs - engineState.questionStartedAtMs) / 1000).toFixed(1)}s`
                        : "—";
                    return (
                      <tr key={p.playerId}>
                        <td>#{idx + 1}</td>
                        <td>{p.nickname}</td>
                        <td>
                          {Math.min(answered, engineState.totalQuestions)} / {engineState.totalQuestions}
                        </td>
                        <td>{elapsedSec}</td>
                        <td>
                          {finMs !== null
                            ? "Finished"
                            : p.connected
                              ? "Racing"
                              : "Disconnected"}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
          {engineState.players.length > 25 && (
            <div style={{ marginTop: 10, textAlign: "right" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowAllRacePlayers((prev) => !prev)}
              >
                {showAllRacePlayers
                  ? "Show top 25"
                  : `Show all (${engineState.players.length})`}
              </button>
            </div>
          )}
        </div>
      )}

      {engineState.phase === "QUESTION_INTRO" && currentQ && (
        <div className="card" style={{ textAlign: "center" }}>
          <span className="pill">
            Question {engineState.questionIndex + 1} of {engineState.totalQuestions}
          </span>
          <h2 style={{ fontSize: "1.8rem", margin: "14px 0" }}>{currentQ.prompt}</h2>
          <p style={{ color: "var(--text-muted)" }}>Get ready! Preparing options and images...</p>
        </div>
      )}

      {engineState.phase === "QUESTION_ACTIVE" && currentQ && (
        <div className="card">
          <div className="row-between">
            <span className="pill">
              Question {engineState.questionIndex + 1} / {engineState.totalQuestions}
            </span>
            <div className="row">
              <strong>
                Answers: {engineState.answeredCount} / {engineState.connectedCount}
              </strong>
              <span className="pill">{Math.ceil(remainingMs / 1000)}s</span>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => void engineRef.current?.endQuestionEarly()}
              >
                End Question
              </button>
            </div>
          </div>

          <div className="timer-bar-wrap">
            <div
              className="timer-bar-fill"
              style={{
                width: `${engineState.questionEndsAtMs && engineState.questionStartedAtMs
                  ? Math.min(
                    100,
                    Math.max(
                      0,
                      (remainingMs /
                        Math.max(1, engineState.questionEndsAtMs - engineState.questionStartedAtMs)) *
                      100
                    )
                  )
                  : 0
                  }%`,
              }}
            />
          </div>

          <h2 style={{ marginTop: 0 }}>{currentQ.prompt}</h2>
          {imgSrc && (
            <img
              className="question-image"
              src={imgSrc}
              alt={currentQ.imageAlt ?? "Question visual"}
            />
          )}

          {(currentQ.type === "MULTIPLE_CHOICE" || currentQ.type === "IMAGE_BASED") && (
            <div className="answer-grid">
              {currentQ.options.map((opt, idx) => (
                <div key={opt.id} className={`answer-tile tile-${idx % 6}`}>
                  <span className="tile-shape">{TILE_SHAPES[idx % 6]}</span>
                  <span>{opt.text}</span>
                </div>
              ))}
            </div>
          )}

          {currentQ.type === "TRUE_FALSE" && (
            <div className="answer-grid">
              <div className="answer-tile tile-1">
                <span className="tile-shape">◆</span>
                <span>{currentQ.trueLabel}</span>
              </div>
              <div className="answer-tile tile-0">
                <span className="tile-shape">▲</span>
                <span>{currentQ.falseLabel}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {engineState.phase === "QUESTION_REVEAL" && currentQ && engineState.currentReveal && (
        <div className="card">
          <div className="row-between" style={{ gap: 10, flexWrap: "wrap" }}>
            <span className="pill">Question Reveal</span>
            <div className="row" style={{ alignItems: "center", gap: 8 }}>
              {engineState.autoAdvance && (
                <>
                  <span style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
                    {autoAdvancePaused
                      ? `Auto-advance paused (${Math.ceil(autoAdvanceRemainingMs / 1000)}s left)`
                      : `Leaderboard in ${Math.ceil(autoAdvanceRemainingMs / 1000)}s…`}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleToggleAutoAdvancePause}
                  >
                    {autoAdvancePaused ? "Resume" : "Pause"}
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  autoAdvanceFiredKeyRef.current = `${engineState.phase}:${engineState.questionIndex}`;
                  autoAdvanceDeadlineRef.current = null;
                  void adManagerRef.current.showInterstitial("round-interstitial");
                  void engineRef.current?.showLeaderboard();
                }}
              >
                Show Leaderboard
              </button>
            </div>
          </div>

          <h2>{currentQ.prompt}</h2>
          <div className="banner-info">
            <strong>Correct Answer:</strong> {formatCorrectAnswer(currentQ)}
            {currentQ.explanation ? ` — ${currentQ.explanation}` : ""}
          </div>
          <p>
            <strong>{engineState.currentReveal.correctCount}</strong> of{" "}
            <strong>{engineState.currentReveal.totalResponses}</strong> response(s) correct.
          </p>
        </div>
      )}

      {engineState.phase === "LEADERBOARD" && (
        <div className="card">
          <div className="row-between" style={{ marginBottom: 12, gap: 10, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0 }}>Standings</h2>
            <div className="row" style={{ alignItems: "center", gap: 8 }}>
              {engineState.autoAdvance && (
                <>
                  <span style={{ fontSize: "0.9rem", color: "var(--text-muted)" }}>
                    {autoAdvancePaused
                      ? `Auto-advance paused (${Math.ceil(autoAdvanceRemainingMs / 1000)}s left)`
                      : engineState.questionIndex + 1 < engineState.totalQuestions
                        ? `Next question in ${Math.ceil(autoAdvanceRemainingMs / 1000)}s…`
                        : `Final podium in ${Math.ceil(autoAdvanceRemainingMs / 1000)}s…`}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleToggleAutoAdvancePause}
                  >
                    {autoAdvancePaused ? "Resume" : "Pause"}
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  autoAdvanceFiredKeyRef.current = `${engineState.phase}:${engineState.questionIndex}`;
                  autoAdvanceDeadlineRef.current = null;
                  void engineRef.current?.nextQuestion();
                }}
              >
                {engineState.questionIndex + 1 < engineState.totalQuestions
                  ? "Next Question"
                  : "Show Final Podium"}
              </button>
            </div>
          </div>
          {engineState.teamConfig.enabled && engineState.teams.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <h3 style={{ marginTop: 0 }}>Team Standings (Average Score)</h3>
              <div className="table-scroll">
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
                    {rankTeamLeaderboard(engineState.teams, engineState.players).map((t) => (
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
            </div>
          )}
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Player</th>
                  <th>Score</th>
                  <th>Correct</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {engineState.leaderboard.slice(0, 10).map((entry) => (
                  <tr key={entry.playerId}>
                    <td>#{entry.rank}</td>
                    <td>{entry.nickname}</td>
                    <td>
                      <strong>{entry.score}</strong>
                    </td>
                    <td>{entry.correctCount}</td>
                    <td>{entry.connected ? "Online" : "Disconnected"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {engineState.phase === "PODIUM" && (
        <div className="card">
          <div className="row-between">
            <h2 style={{ margin: 0 }}>Final Podium</h2>
            <div className="row">
              {engineState.lastReport && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setShowReport(true)}
                >
                  Detailed Report
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void engineRef.current?.playAgain()}
              >
                Play Again
              </button>
            </div>
          </div>

          {engineState.teamConfig.enabled && engineState.teams.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <h3>Team Podium (Average Score)</h3>
              <div className="podium-grid">
                {rankTeamLeaderboard(engineState.teams, engineState.players)
                  .slice(0, 3)
                  .map((team) => (
                    <div key={team.teamId} className={`podium-card rank-${team.rank}`}>
                      <div style={{ fontSize: "1.6rem", fontWeight: 900 }}>#{team.rank}</div>
                      <div style={{ fontSize: "1.15rem", fontWeight: 800, margin: "6px 0" }}>
                        {team.name}
                      </div>
                      <div className="pill">{team.avgScore} avg pts</div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="podium-grid">
            {engineState.leaderboard.slice(0, 3).map((entry) => (
              <div key={entry.playerId} className={`podium-card rank-${entry.rank}`}>
                <div style={{ fontSize: "1.6rem", fontWeight: 900 }}>#{entry.rank}</div>
                <div style={{ fontSize: "1.15rem", fontWeight: 800, margin: "6px 0" }}>
                  {entry.nickname}
                </div>
                <div className="pill">{entry.score} pts</div>
              </div>
            ))}
          </div>

          <label className="row">
            <input
              type="checkbox"
              checked={engineState.shareFullReport}
              onChange={(e) => engineRef.current?.setShareFullReport(e.target.checked)}
            />
            Share full report with all players (off by default; players otherwise see only their own rows)
          </label>
        </div>
      )}
    </div>
  );
}
