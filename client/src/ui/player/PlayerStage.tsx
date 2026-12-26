import { type FormEvent, useEffect, useRef, useState } from "react";
import {
  type AnswerPayload,
  type QuestionReveal,
  type SignalingErrorCode,
  generateSecureToken,
  isValidRoomCode,
  normalizeRoomCode,
  sanitizeNickname,
} from "@quiz-platform/shared";
import { AdManager } from "../../ads/adManager.js";
import {
  type PlayerStateSnapshot,
  PlayerStateStore,
} from "../../engine/playerStateStore.js";
import {
  type PlayerConnectionStatus,
  PlayerPeerClient,
} from "../../network/playerPeerClient.js";
import { SignalingClient } from "../../network/signalingClient.js";
import { ReportView } from "../shared/ReportView.js";

export interface PlayerStageProps {
  initialRoomCode?: string;
  initialForceRelay?: boolean;
  forceRelay?: boolean;
  onExitToLanding?: () => void;
}

const TILE_SHAPES = ["▲", "◆", "●", "■", "★", "⬟"];

interface SavedIdentity {
  playerId: string;
  resumeToken: string;
  nickname: string;
}

function loadSavedIdentity(roomCode: string): SavedIdentity | null {
  try {
    const raw = localStorage.getItem(`quiz-platform-identity:${roomCode}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedIdentity>;
    if (
      typeof parsed.playerId === "string" &&
      typeof parsed.resumeToken === "string" &&
      typeof parsed.nickname === "string"
    ) {
      return {
        playerId: parsed.playerId,
        resumeToken: parsed.resumeToken,
        nickname: parsed.nickname,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveIdentity(roomCode: string, identity: SavedIdentity): void {
  try {
    localStorage.setItem(`quiz-platform-identity:${roomCode}`, JSON.stringify(identity));
  } catch {
    // ignore storage errors
  }
}

const LAST_ACTIVE_ROOM_KEY = "quiz-platform-last-active-room";
const REJOIN_GRACE_MS = 5 * 60 * 1000;

interface LastActiveRoom {
  roomCode: string;
  nickname: string;
  expiresAtMs: number;
}

function loadLastActiveRoom(): LastActiveRoom | null {
  try {
    const raw = localStorage.getItem(LAST_ACTIVE_ROOM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastActiveRoom>;
    if (
      typeof parsed.roomCode === "string" &&
      isValidRoomCode(parsed.roomCode) &&
      typeof parsed.nickname === "string" &&
      parsed.nickname.length > 0 &&
      typeof parsed.expiresAtMs === "number" &&
      parsed.expiresAtMs > Date.now()
    ) {
      return {
        roomCode: parsed.roomCode,
        nickname: parsed.nickname,
        expiresAtMs: parsed.expiresAtMs,
      };
    }
    localStorage.removeItem(LAST_ACTIVE_ROOM_KEY);
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveLastActiveRoom(roomCode: string, nickname: string): void {
  try {
    const payload: LastActiveRoom = {
      roomCode,
      nickname,
      expiresAtMs: Date.now() + REJOIN_GRACE_MS,
    };
    localStorage.setItem(LAST_ACTIVE_ROOM_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function clearLastActiveRoom(): void {
  try {
    localStorage.removeItem(LAST_ACTIVE_ROOM_KEY);
  } catch {
    // ignore storage errors
  }
}

function mapSignalingError(code: SignalingErrorCode, fallback: string): string {
  switch (code) {
    case "ROOM_NOT_FOUND":
      return "Room not found. Double-check the 6-character code or ask the host if the room is still open.";
    case "ROOM_EXPIRED":
      return "This quiz room expired because the host was disconnected for over 5 minutes.";
    case "ROOM_FULL":
      return "This room has reached the 500-player capacity limit.";
    case "NICKNAME_TAKEN":
      return "That nickname is already taken in this room. Choose another name.";
    case "RATE_LIMITED":
      return "Too many join attempts. Wait a few seconds and try again.";
    case "INVALID_TOKEN":
      return "Saved player identity token did not match. Try joining with a fresh nickname.";
    default:
      return fallback;
  }
}

export function PlayerStage({
  initialRoomCode = "",
  initialForceRelay = false,
  forceRelay: forceRelayProp,
  onExitToLanding,
}: PlayerStageProps) {
  const forceRelay = forceRelayProp ?? initialForceRelay;
  const [roomInput, setRoomInput] = useState(normalizeRoomCode(initialRoomCode));
  const [nicknameInput, setNicknameInput] = useState(() => {
    const code = normalizeRoomCode(initialRoomCode);
    return isValidRoomCode(code) ? loadSavedIdentity(code)?.nickname ?? "" : "";
  });
  const [joinedRoomCode, setJoinedRoomCode] = useState<string | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [recoverableRoom, setRecoverableRoom] = useState<LastActiveRoom | null>(() => {
    const last = loadLastActiveRoom();
    const initialNorm = normalizeRoomCode(initialRoomCode);
    if (!last) return null;
    if (initialNorm && initialNorm !== last.roomCode) return null;
    return last;
  });
  const [connStatus, setConnStatus] = useState<PlayerConnectionStatus>("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hostGraceExpiresAt, setHostGraceExpiresAt] = useState<number | null>(null);
  const [state, setState] = useState<PlayerStateSnapshot | null>(null);
  const [remainingMs, setRemainingMs] = useState(0);
  const [showReport, setShowReport] = useState(false);

  // Per-question input state
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [selectedBool, setSelectedBool] = useState<boolean | null>(null);
  const [fillText, setFillText] = useState("");
  const [numericText, setNumericText] = useState("");
  const [orderingIds, setOrderingIds] = useState<string[]>([]);
  const [newTeamName, setNewTeamName] = useState("");

  const signalingRef = useRef<SignalingClient | null>(null);
  const peerRef = useRef<PlayerPeerClient | null>(null);
  const storeRef = useRef<PlayerStateStore | null>(null);
  const adManagerRef = useRef<AdManager>(new AdManager());
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const lastQuestionKeyRef = useRef<string | null>(null);

  const webRtcSupported = typeof RTCPeerConnection !== "undefined";

  useEffect(() => {
    return () => {
      peerRef.current?.dispose();
      signalingRef.current?.close();
      storeRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    if (!state || (state.phase !== "QUESTION_ACTIVE" && state.phase !== "RACE_ACTIVE")) {
      setRemainingMs(0);
      return;
    }
    const tick = () => {
      const offset = peerRef.current?.getClockOffsetMs() ?? null;
      setRemainingMs(storeRef.current?.getRemainingMs(offset) ?? 0);
    };
    tick();
    const id = setInterval(tick, 150);
    return () => clearInterval(id);
  }, [state?.phase, state?.questionEndsAtMs]);

  useEffect(() => {
    if (!state) return;
    const q = state.publicQuestion;
    const key = q ? `${state.sessionId ?? ""}:${q.id}` : null;
    if (key !== lastQuestionKeyRef.current) {
      lastQuestionKeyRef.current = key;
      setSelectedOptionId(null);
      setSelectedBool(null);
      setFillText("");
      setNumericText("");
      if (q?.type === "ORDERING") {
        setOrderingIds(q.items.map((item) => item.id));
      } else {
        setOrderingIds([]);
      }
    }
    if (state.phase === "LOBBY" && bannerRef.current) {
      void adManagerRef.current.renderBanner(bannerRef.current, "lobby-banner");
    }
    if (state.phase === "QUESTION_INTRO") {
      adManagerRef.current.dismissActiveInterstitial();
    }
  }, [state]);

  const cleanupConnection = () => {
    peerRef.current?.dispose();
    peerRef.current = null;
    signalingRef.current?.close();
    signalingRef.current = null;
    storeRef.current?.dispose();
    storeRef.current = null;
  };

  const connectToRoom = (code: string, nickname: string) => {
    setErrorMsg(null);
    setHostGraceExpiresAt(null);
    cleanupConnection();

    const existing = loadSavedIdentity(code);
    const id: SavedIdentity =
      existing && existing.nickname.toLowerCase() === nickname.toLowerCase()
        ? existing
        : {
            playerId: existing?.playerId ?? `p_${generateSecureToken(16).slice(0, 12)}`,
            resumeToken: existing?.resumeToken ?? generateSecureToken(16),
            nickname,
          };
    saveIdentity(code, id);
    saveLastActiveRoom(code, id.nickname);
    setRecoverableRoom(null);

    const signaling = new SignalingClient();
    const store = new PlayerStateStore();
    const peer = new PlayerPeerClient({
      signaling,
      roomCode: code,
      playerId: id.playerId,
      resumeToken: id.resumeToken,
      nickname: id.nickname,
      forceRelay,
    });

    signalingRef.current = signaling;
    storeRef.current = store;
    peerRef.current = peer;
    setJoinedRoomCode(code);
    setPlayerId(id.playerId);

    store.onChange(setState);
    store.onAssetReady((assetId) => {
      peer.sendData({ type: "ASSET_READY", assetId });
    });
    peer.onStatusChange((s) => {
      setConnStatus(s);
      if (s === "connected") {
        setHostGraceExpiresAt(null);
      }
    });
    peer.onDataMessage((msg) => store.handleMessage(msg));
    peer.onHostDisconnected((graceUntil) => setHostGraceExpiresAt(graceUntil));
    peer.onError((errCode, msg) => {
      if (errCode === "ROOM_NOT_FOUND" || errCode === "ROOM_EXPIRED") {
        clearLastActiveRoom();
      }
      setErrorMsg(mapSignalingError(errCode, msg));
    });
    signaling.onPermanentClose((_closeCode, reason) => {
      if (reason) {
        setErrorMsg(`Disconnected: ${reason}`);
      }
    });

    peer.start();
  };

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!webRtcSupported) {
      setErrorMsg("Your browser does not support WebRTC. Please use a modern browser.");
      return;
    }
    const code = normalizeRoomCode(roomInput);
    if (!isValidRoomCode(code)) {
      setErrorMsg("Enter a valid 6-character room code (no 0, O, 1, I, or L).");
      return;
    }
    const nick = sanitizeNickname(nicknameInput);
    if (!nick) {
      setErrorMsg("Enter a nickname between 1 and 20 characters.");
      return;
    }
    connectToRoom(code, nick);
  };

  const submitAnswer = (questionId: string, payload: AnswerPayload) => {
    const store = storeRef.current;
    const peer = peerRef.current;
    if (!store || !peer || store.getState().locked) return;

    store.markSubmitting(questionId, payload);
    const sent = peer.sendData({
      type: "SUBMIT_ANSWER",
      questionId,
      payload,
      clientSentAtMs: Date.now(),
    });
    if (!sent) {
      setErrorMsg("Connection to host is temporarily unavailable. Retrying...");
    }
  };

  const resolveImageSrc = (img?: { url?: string; assetId?: string }): string | null => {
    if (!img) return null;
    if ("url" in img && img.url) return img.url;
    if ("assetId" in img && img.assetId) {
      return state?.assetUrls[img.assetId] ?? null;
    }
    return null;
  };

  if (showReport && state?.report) {
    return (
      <ReportView
        report={state.report}
        viewerRole="player"
        viewerPlayerId={playerId ?? undefined}
        onClose={() => setShowReport(false)}
      />
    );
  }

  if (!joinedRoomCode || !state) {
    return (
      <div className="join-card">
        {recoverableRoom && (
          <div className="card" style={{ marginBottom: 14 }}>
            <div className="row-between" style={{ gap: 10 }}>
              <div>
                <h3 style={{ margin: 0 }}>Rejoin Room {recoverableRoom.roomCode}?</h3>
                <p style={{ margin: "4px 0 0", fontSize: "0.88rem", color: "var(--text-muted)" }}>
                  Joined as <strong>{recoverableRoom.nickname}</strong> (available until{" "}
                  {new Date(recoverableRoom.expiresAtMs).toLocaleTimeString()})
                </p>
              </div>
              <div className="row" style={{ gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    clearLastActiveRoom();
                    setRecoverableRoom(null);
                  }}
                >
                  Dismiss
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!webRtcSupported}
                  onClick={() => {
                    setRoomInput(recoverableRoom.roomCode);
                    setNicknameInput(recoverableRoom.nickname);
                    connectToRoom(recoverableRoom.roomCode, recoverableRoom.nickname);
                  }}
                >
                  Rejoin
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="card">
          <div className="card-eyebrow">Player Join</div>
          <h2 style={{ marginTop: 0 }}>Join a Live Quiz</h2>
        {!webRtcSupported && (
          <div className="banner-error">
            WebRTC is unavailable in this browser. Update your browser or disable strict WebRTC blockers.
          </div>
        )}
        {errorMsg && (
          <div className="banner-error" role="alert">
            {errorMsg}
          </div>
        )}
        <form onSubmit={handleJoinSubmit}>
          <div className="field">
            <label htmlFor="join-room-code">Room code</label>
            <p id="join-room-code-hint" className="field-hint field-helper">
              Use the six-character code shown on the host&apos;s screen.
            </p>
            <input
              id="join-room-code"
              type="text"
              required
              minLength={6}
              maxLength={6}
              pattern="[A-HJ-KM-NP-Z2-9]{6}"
              title="I, L, O, 0, and 1 are not used in room codes."
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              inputMode="text"
              aria-describedby="join-room-code-hint"
              placeholder="e.g. ABCDEF"
              value={roomInput}
              onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
              style={{ textTransform: "uppercase", fontWeight: 800, letterSpacing: "0.14em" }}
            />
          </div>
          <div className="field">
            <label htmlFor="join-nickname">Nickname</label>
            <p id="join-nickname-hint" className="field-hint field-helper">
              This is the name other players will see. Use 1–20 characters.
            </p>
            <input
              id="join-nickname"
              type="text"
              required
              minLength={1}
              maxLength={20}
              autoComplete="nickname"
              aria-describedby="join-nickname-hint"
              placeholder="Your display name"
              value={nicknameInput}
              onChange={(e) => setNicknameInput(e.target.value)}
            />
          </div>
          <div className="row-between">
            {onExitToLanding && (
              <button type="button" className="btn btn-secondary" onClick={onExitToLanding}>
                Back
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={!webRtcSupported}>
              Join Game
            </button>
          </div>
        </form>
        </div>
      </div>
    );
  }

  const q = state.publicQuestion;
  const reveal: QuestionReveal | null = state.reveal;

  return (
    <div className="player-shell">
      <div className="player-hud">
        <div>
          <strong>Room {joinedRoomCode}</strong> • Score:{" "}
          <span className="pill">{state.score} pts</span>
        </div>
        <div className="row">
          <span className={`pill ${connStatus === "connected" ? "ok" : "bad"}`}>
            {connStatus}
          </span>
          {connStatus !== "connected" && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => peerRef.current?.reconnectNow()}
            >
              Retry
            </button>
          )}
        </div>
      </div>

      {hostGraceExpiresAt && (
        <div className="banner-warn">
          <div className="row-between" style={{ gap: 8 }}>
            <span>
              Host momentarily disconnected. Holding room until{" "}
              {new Date(hostGraceExpiresAt).toLocaleTimeString()}...
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => peerRef.current?.reconnectNow()}
            >
              Retry Connection
            </button>
          </div>
        </div>
      )}

      {(connStatus === "joining" || connStatus === "reconnecting") && !errorMsg && (
        <div className="banner-info">
          Connecting to room {joinedRoomCode}... If the free signaling server is waking from sleep, this can take 30–50 seconds.
        </div>
      )}

      {errorMsg && (
        <div className="banner-error" role="alert">
          <div>{errorMsg}</div>
          <div className="row" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                const nick = sanitizeNickname(nicknameInput) ?? "Player";
                connectToRoom(joinedRoomCode, nick);
              }}
            >
              Retry Connection
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                clearLastActiveRoom();
                cleanupConnection();
                setJoinedRoomCode(null);
                setState(null);
                setErrorMsg(null);
              }}
            >
              Leave Room
            </button>
          </div>
        </div>
      )}

      {state.phase === "LOBBY" && (
        <div className="card" style={{ textAlign: "center" }}>
          <h2 style={{ marginTop: 0 }}>You&apos;re in!</h2>
          <p style={{ color: "var(--text-muted)" }}>
            Waiting for the host to start the quiz...
          </p>

          {state.teamConfig?.enabled && (
            <div className="card-subtle" style={{ textAlign: "left", marginTop: 14 }}>
              <div className="row-between" style={{ marginBottom: 8 }}>
                <strong>Teams (max {state.teamConfig.maxTeamSize})</strong>
                {state.selfTeamId && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => peerRef.current?.sendData({ type: "LEAVE_TEAM" })}
                  >
                    Leave Team
                  </button>
                )}
              </div>

              {state.teamError && (
                <div className="banner-error" role="alert" style={{ marginBottom: 8 }}>
                  {state.teamError}
                </div>
              )}

              <form
                className="row"
                style={{ gap: 8, marginBottom: 10 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  const name = newTeamName.trim();
                  if (!name) return;
                  peerRef.current?.sendData({ type: "CREATE_TEAM", name });
                  setNewTeamName("");
                }}
              >
                <input
                  type="text"
                  maxLength={24}
                  placeholder="Create a team name..."
                  value={newTeamName}
                  onChange={(e) => setNewTeamName(e.target.value)}
                  style={{ flex: "1 1 160px" }}
                />
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={newTeamName.trim().length === 0}
                >
                  Create Team
                </button>
              </form>

              {state.teams.length > 0 && (
                <div style={{ display: "grid", gap: 6 }}>
                  {state.teams.map((team) => {
                    const isMine = state.selfTeamId === team.teamId;
                    const isFull = team.memberCount >= (state.teamConfig?.maxTeamSize ?? 20);
                    return (
                      <div key={team.teamId} className="row-between" style={{ gap: 8 }}>
                        <span>
                          <strong>{team.name}</strong> ({team.memberCount}/
                          {state.teamConfig?.maxTeamSize})
                          {isMine ? " — Your team" : ""}
                        </span>
                        {!isMine && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={isFull}
                            onClick={() =>
                              peerRef.current?.sendData({ type: "JOIN_TEAM", teamId: team.teamId })
                            }
                          >
                            {isFull ? "Full" : "Join"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div ref={bannerRef} />
        </div>
      )}

      {state.phase === "QUESTION_INTRO" && state.intro && (
        <div className="card" style={{ textAlign: "center" }}>
          <span className="pill">
            Question {state.intro.questionIndex + 1} of {state.intro.totalQuestions}
          </span>
          <h2 style={{ margin: "14px 0" }}>{state.intro.prompt}</h2>
          <p style={{ color: "var(--text-muted)" }}>
            {state.intro.timeLimitSec}s • {state.intro.basePoints} pts
            {state.intro.multiplier !== 1 ? ` × ${state.intro.multiplier}` : ""}
          </p>
        </div>
      )}

      {state.phase === "RACE_ACTIVE" && state.raceFinished && (
        <div className="card" style={{ textAlign: "center" }}>
          <span className="pill ok">Finished!</span>
          <h2 style={{ margin: "12px 0 6px" }}>You completed all {state.totalQuestions} questions</h2>
          <p style={{ color: "var(--text-muted)" }}>
            Waiting for other players or the race timer ({Math.ceil(remainingMs / 1000)}s left) to reveal final scores.
          </p>
        </div>
      )}

      {(state.phase === "QUESTION_ACTIVE" ||
        (state.phase === "RACE_ACTIVE" && !state.raceFinished)) &&
        q && (
        <div className="card">
          <div className="row-between">
            <span className="pill">
              Question {state.questionIndex + 1} / {state.totalQuestions}
            </span>
            <span className="pill">{Math.ceil(remainingMs / 1000)}s left</span>
          </div>

          <div className="timer-bar-wrap">
            <div
              className="timer-bar-fill"
              style={{
                width: `${
                  state.questionEndsAtMs && state.questionStartedAtMs
                    ? Math.min(
                        100,
                        Math.max(
                          0,
                          (remainingMs /
                            Math.max(1, state.questionEndsAtMs - state.questionStartedAtMs)) *
                            100
                        )
                      )
                    : 0
                }%`,
              }}
            />
          </div>

          <h2 style={{ marginTop: 0 }}>{q.prompt}</h2>
          {resolveImageSrc(q.image) && (
            <img
              className="question-image"
              src={resolveImageSrc(q.image)!}
              alt={q.imageAlt ?? "Question visual"}
            />
          )}

          {state.locked && (
            <div className="banner-info">
              {state.phase === "RACE_ACTIVE"
                ? state.lastAck && !state.lastAck.accepted
                  ? `Submission notice: ${state.lastAck.code}`
                  : "Saving answer and loading next question..."
                : state.lastAck
                  ? state.lastAck.accepted
                    ? "Answer locked in! Waiting for other players..."
                    : `Submission notice: ${state.lastAck.code}`
                  : "Sending answer to host..."}
            </div>
          )}

          {(q.type === "MULTIPLE_CHOICE" || q.type === "IMAGE_BASED") && (
            <div className="answer-grid">
              {q.options.map((opt, idx) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={state.locked}
                  className={`answer-tile tile-${idx % 6} ${
                    selectedOptionId === opt.id ? "selected" : ""
                  }`}
                  onClick={() => {
                    setSelectedOptionId(opt.id);
                    submitAnswer(q.id, { kind: q.type, optionId: opt.id });
                  }}
                >
                  <span className="tile-shape">{TILE_SHAPES[idx % 6]}</span>
                  <span>{opt.text}</span>
                </button>
              ))}
            </div>
          )}

          {q.type === "TRUE_FALSE" && (
            <div className="answer-grid">
              <button
                type="button"
                disabled={state.locked}
                className={`answer-tile tile-1 ${selectedBool === true ? "selected" : ""}`}
                onClick={() => {
                  setSelectedBool(true);
                  submitAnswer(q.id, { kind: "TRUE_FALSE", value: true });
                }}
              >
                <span className="tile-shape">◆</span>
                <span>{q.trueLabel}</span>
              </button>
              <button
                type="button"
                disabled={state.locked}
                className={`answer-tile tile-0 ${selectedBool === false ? "selected" : ""}`}
                onClick={() => {
                  setSelectedBool(false);
                  submitAnswer(q.id, { kind: "TRUE_FALSE", value: false });
                }}
              >
                <span className="tile-shape">▲</span>
                <span>{q.falseLabel}</span>
              </button>
            </div>
          )}

          {q.type === "FILL_IN_THE_BLANK" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitAnswer(q.id, { kind: "FILL_IN_THE_BLANK", text: fillText });
              }}
            >
              <div className="field">
                <label htmlFor="fill-answer">Your Answer</label>
                <input
                  id="fill-answer"
                  type="text"
                  maxLength={200}
                  disabled={state.locked}
                  placeholder={q.placeholder || "Type your answer..."}
                  value={fillText}
                  onChange={(e) => setFillText(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={state.locked || fillText.trim().length === 0}
              >
                Submit Answer
              </button>
            </form>
          )}

          {q.type === "ORDERING" && (
            <div>
              {orderingIds.map((itemId, idx) => {
                const item = q.items.find((i) => i.id === itemId);
                if (!item) return null;
                return (
                  <div key={item.id} className="card-subtle row-between" style={{ marginBottom: 8 }}>
                    <div className="row">
                      <span className="pill">{idx + 1}</span>
                      <strong>{item.label}</strong>
                    </div>
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={state.locked || idx === 0}
                        onClick={() => {
                          const next = [...orderingIds];
                          const prev = next[idx - 1]!;
                          next[idx - 1] = next[idx]!;
                          next[idx] = prev;
                          setOrderingIds(next);
                        }}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={state.locked || idx === orderingIds.length - 1}
                        onClick={() => {
                          const next = [...orderingIds];
                          const nxt = next[idx + 1]!;
                          next[idx + 1] = next[idx]!;
                          next[idx] = nxt;
                          setOrderingIds(next);
                        }}
                      >
                        ↓
                      </button>
                    </div>
                  </div>
                );
              })}
              <button
                type="button"
                className="btn btn-primary"
                disabled={state.locked}
                onClick={() => submitAnswer(q.id, { kind: "ORDERING", orderedIds: orderingIds })}
              >
                Lock Order
              </button>
            </div>
          )}

          {q.type === "NUMERIC" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const val = Number(numericText);
                if (!Number.isFinite(val)) return;
                submitAnswer(q.id, { kind: "NUMERIC", value: val });
              }}
            >
              <div className="field">
                <label htmlFor="numeric-answer">
                  Numeric Answer {q.unit ? `(${q.unit})` : ""}
                </label>
                <input
                  id="numeric-answer"
                  type="number"
                  step="any"
                  disabled={state.locked}
                  value={numericText}
                  onChange={(e) => setNumericText(e.target.value)}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={state.locked || numericText.trim() === "" || !Number.isFinite(Number(numericText))}
              >
                Submit Number
              </button>
            </form>
          )}
        </div>
      )}

      {state.phase === "QUESTION_REVEAL" && reveal && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>
            {state.lastOutcome?.correct
              ? `Correct! +${state.lastOutcome.pointsAwarded} pts`
              : state.lastOutcome?.status === "ANSWERED"
                ? "Not quite (+0 pts)"
                : "Time's up (+0 pts)"}
          </h2>
          {state.lastOutcome?.rank && (
            <p>
              Speed rank: <strong>#{state.lastOutcome.rank}</strong>
              {state.lastOutcome.bonus > 0 ? ` (+${state.lastOutcome.bonus} fastest-finger bonus)` : ""}
            </p>
          )}
          {reveal.explanation && <div className="banner-info">{reveal.explanation}</div>}
          <p>
            Total Score: <strong>{state.score}</strong>
          </p>
        </div>
      )}

      {state.phase === "LEADERBOARD" && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Standings</h2>
          {state.leaderboardSelf && (
            <div className="banner-info">
              Your Rank: <strong>#{state.leaderboardSelf.rank}</strong> —{" "}
              <strong>{state.leaderboardSelf.score} pts</strong>
            </div>
          )}
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Player</th>
                  <th>Score</th>
                </tr>
              </thead>
              <tbody>
                {state.leaderboardTop.map((entry) => (
                  <tr key={entry.playerId}>
                    <td>#{entry.rank}</td>
                    <td>{entry.nickname}</td>
                    <td>
                      <strong>{entry.score}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {state.phase === "PODIUM" && (
        <div className="card">
          <div className="row-between">
            <h2 style={{ margin: 0 }}>Final Podium</h2>
            {state.report && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setShowReport(true)}
              >
                Detailed Report
              </button>
            )}
          </div>
          {state.leaderboardSelf && (
            <div className="banner-info" style={{ marginTop: 12 }}>
              You finished <strong>#{state.leaderboardSelf.rank}</strong> with{" "}
              <strong>{state.leaderboardSelf.score} pts</strong>!
            </div>
          )}
          <div className="podium-grid">
            {state.leaderboardTop.slice(0, 3).map((entry) => (
              <div key={entry.playerId} className={`podium-card rank-${entry.rank}`}>
                <div style={{ fontSize: "1.5rem", fontWeight: 900 }}>#{entry.rank}</div>
                <div style={{ fontWeight: 800, margin: "6px 0" }}>{entry.nickname}</div>
                <div className="pill">{entry.score} pts</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
