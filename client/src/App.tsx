import { type FormEvent, useEffect, useMemo, useState } from "react";
import {
  type ModeSettings,
  type QuestionBank,
  type ScoringProfile,
  createDefaultScoringProfile,
  createPresetModeSettings,
  normalizeRoomCode,
} from "@quiz-platform/shared";
import { QuizDb } from "./storage/quizDb.js";
import { HistoryView } from "./ui/host/HistoryView.js";
import { HostStage } from "./ui/host/HostStage.js";
import { ModeEditor } from "./ui/host/ModeEditor.js";
import { QuestionEditor } from "./ui/host/QuestionEditor.js";
import { ScoringEditor } from "./ui/host/ScoringEditor.js";
import { PlayerStage } from "./ui/player/PlayerStage.js";

type RouteView = "landing" | "host" | "player";
type HostTab = "stage" | "editor" | "history";
type EditorSubTab = "questions" | "scoring" | "mode";

function parseInitialRoute(): {
  view: RouteView;
  roomCode: string;
  forceRelay: boolean;
} {
  const params = new URLSearchParams(window.location.search);
  const room = normalizeRoomCode(params.get("room") ?? "");
  const forceRelay = params.get("forceRelay") === "1";
  if (room.length > 0) {
    return { view: "player", roomCode: room, forceRelay };
  }
  if (params.get("host") === "1") {
    return { view: "host", roomCode: "", forceRelay };
  }
  return { view: "landing", roomCode: "", forceRelay };
}

function updateQueryUrl(params: Record<string, string | null>): void {
  const url = new URL(window.location.href);
  for (const [k, v] of Object.entries(params)) {
    if (v === null || v === "") {
      url.searchParams.delete(k);
    } else {
      url.searchParams.set(k, v);
    }
  }
  window.history.replaceState({}, "", url.toString());
}

export function App({ dbOverride }: { dbOverride?: QuizDb } = {}) {
  const initial = useMemo(() => parseInitialRoute(), []);
  const db = useMemo(() => dbOverride ?? new QuizDb(), [dbOverride]);

  const [view, setView] = useState<RouteView>(initial.view);
  const [hostTab, setHostTab] = useState<HostTab>("stage");
  const [editorSubTab, setEditorSubTab] = useState<EditorSubTab>("questions");
  const [roomCode, setRoomCode] = useState<string>(initial.roomCode);
  const [landingCodeInput, setLandingCodeInput] = useState("");
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [networkMenuOpen, setNetworkMenuOpen] = useState(false);
  const [forceRelay, setForceRelay] = useState(initial.forceRelay);

  const [banks, setBanks] = useState<QuestionBank[]>([]);
  const [profiles, setProfiles] = useState<ScoringProfile[]>([]);
  const [modeSettingsList, setModeSettingsList] = useState<ModeSettings<unknown>[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [selectedModeId, setSelectedModeId] = useState<string | null>(null);

  useEffect(() => {
    if (view !== "host") return;
    let cancelled = false;
    void (async () => {
      const [loadedBanks, loadedProfiles, loadedModes] = await Promise.all([
        db.listQuestionBanks(),
        db.listScoringProfiles(),
        db.listModeSettings(),
      ]);

      let nextProfiles = loadedProfiles;
      if (nextProfiles.length === 0) {
        const def = createDefaultScoringProfile();
        await db.saveScoringProfile(def);
        nextProfiles = [def];
      }

      let nextModes = loadedModes;
      if (nextModes.length === 0) {
        const presets = createPresetModeSettings();
        for (const preset of presets) {
          await db.saveModeSettings(preset);
        }
        nextModes = presets;
      }

      if (cancelled) return;
      setBanks(loadedBanks);
      setProfiles(nextProfiles);
      setModeSettingsList(nextModes);
      setSelectedBankId((prev) => prev ?? loadedBanks[0]?.id ?? null);
      setSelectedProfileId((prev) => prev ?? nextProfiles[0]?.id ?? null);
      setSelectedModeId((prev) => prev ?? nextModes[0]?.id ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [db, view]);

  const goLanding = () => {
    setView("landing");
    setRoomCode("");
    updateQueryUrl({ host: null, room: null });
  };

  const goHost = () => {
    setView("host");
    updateQueryUrl({ host: "1", room: null });
  };

  const goPlayer = (code = "") => {
    const normalized = normalizeRoomCode(code);
    setRoomCode(normalized);
    setView("player");
    updateQueryUrl({ host: null, room: normalized || null });
  };

  const handleLandingJoin = (e: FormEvent) => {
    e.preventDefault();
    goPlayer(landingCodeInput);
  };

  const activeBank = banks.find((b) => b.id === selectedBankId) ?? banks[0] ?? null;

  return (
    <div className="app-shell">
      <header className="app-header no-print">
        <button type="button" className="brand" onClick={goLanding}>
          <span className="brand-badge">LIVE</span>
          <span>Quiz Platform</span>
        </button>
        <div className="row">
          {view !== "host" && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={goHost}>
              Host a Quiz
            </button>
          )}
          {view !== "player" && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => goPlayer("")}>
              Join with Code
            </button>
          )}
        </div>
      </header>

      <main className="app-main">
        {view === "landing" && (
          <div>
            <section className="landing-hero">
              <h1>Run Live Quizzes Anywhere</h1>
              <p>
                No accounts needed. Host a quiz straight from your browser or join with a
                6-character room code or invite link.
              </p>
            </section>

            <div className="landing-grid">
              <div className="card">
                <h2 style={{ marginTop: 0 }}>Join a Room</h2>
                <p style={{ color: "var(--text-muted)" }}>
                  Enter the 6-character code from your host&apos;s screen.
                </p>
                <form onSubmit={handleLandingJoin}>
                  <div className="field">
                    <label htmlFor="landing-room-code">Room Code</label>
                    <input
                      id="landing-room-code"
                      type="text"
                      maxLength={6}
                      placeholder="ABCDEF"
                      value={landingCodeInput}
                      onChange={(e) => setLandingCodeInput(e.target.value.toUpperCase())}
                      style={{ textTransform: "uppercase", fontWeight: 800, letterSpacing: "0.14em" }}
                    />
                  </div>
                  <button type="submit" className="btn btn-primary">
                    Join Room
                  </button>
                </form>
              </div>

              <div className="card">
                <h2 style={{ marginTop: 0 }}>Host a Quiz</h2>
                <p style={{ color: "var(--text-muted)" }}>
                  Build or import question sheets, customize points and timers, and host up to 250
                  players directly in your browser.
                </p>
                <button type="button" className="btn btn-success" onClick={goHost}>
                  Open Host Studio
                </button>
              </div>
            </div>
          </div>
        )}

        {view === "host" && (
          <div>
            <div className="tabs no-print" role="tablist" aria-label="Host Studio Sections">
              <button
                type="button"
                role="tab"
                aria-selected={hostTab === "stage"}
                className={`tab-btn ${hostTab === "stage" ? "active" : ""}`}
                onClick={() => setHostTab("stage")}
              >
                Live Stage
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={hostTab === "editor"}
                className={`tab-btn ${hostTab === "editor" ? "active" : ""}`}
                onClick={() => setHostTab("editor")}
              >
                Question Editor ({banks.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={hostTab === "history"}
                className={`tab-btn ${hostTab === "history" ? "active" : ""}`}
                onClick={() => setHostTab("history")}
              >
                History
              </button>
            </div>

            {hostTab === "stage" && (
              <HostStage
                db={db}
                banks={banks}
                profiles={profiles}
                modeSettingsList={modeSettingsList}
                selectedBankId={selectedBankId}
                selectedProfileId={selectedProfileId}
                selectedModeId={selectedModeId}
                onSelectBank={setSelectedBankId}
                onSelectProfile={setSelectedProfileId}
                onSelectMode={setSelectedModeId}
                initialForceRelay={initial.forceRelay}
                forceRelay={forceRelay}
                onOpenHistory={() => setHostTab("history")}
              />
            )}

            {hostTab === "editor" && (
              <div>
                <div
                  className="tabs no-print"
                  role="tablist"
                  aria-label="Question Editor Sections"
                  style={{ marginBottom: 14 }}
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={editorSubTab === "questions"}
                    className={`tab-btn ${editorSubTab === "questions" ? "active" : ""}`}
                    onClick={() => setEditorSubTab("questions")}
                  >
                    Questions ({banks.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={editorSubTab === "scoring"}
                    className={`tab-btn ${editorSubTab === "scoring" ? "active" : ""}`}
                    onClick={() => setEditorSubTab("scoring")}
                  >
                    Scoring
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={editorSubTab === "mode"}
                    className={`tab-btn ${editorSubTab === "mode" ? "active" : ""}`}
                    onClick={() => setEditorSubTab("mode")}
                  >
                    Mode &amp; Time
                  </button>
                </div>

                {editorSubTab === "questions" && (
                  <QuestionEditor
                    db={db}
                    banks={banks}
                    selectedBankId={selectedBankId}
                    onSelectBank={setSelectedBankId}
                    onBanksChanged={(next, selectId) => {
                      setBanks(next);
                      if (selectId) setSelectedBankId(selectId);
                    }}
                  />
                )}

                {editorSubTab === "scoring" && (
                  <ScoringEditor
                    db={db}
                    profiles={profiles}
                    selectedProfileId={selectedProfileId}
                    activeBank={activeBank}
                    onSelectProfile={setSelectedProfileId}
                    onProfilesChanged={(next, selectId) => {
                      setProfiles(next);
                      if (selectId) setSelectedProfileId(selectId);
                    }}
                  />
                )}

                {editorSubTab === "mode" && (
                  <ModeEditor
                    db={db}
                    settingsList={modeSettingsList}
                    selectedModeSettingsId={selectedModeId}
                    activeBank={activeBank}
                    onSelectModeSettings={setSelectedModeId}
                    onModeSettingsChanged={(next, selectId) => {
                      setModeSettingsList(next);
                      if (selectId) setSelectedModeId(selectId);
                    }}
                  />
                )}
              </div>
            )}

            {hostTab === "history" && <HistoryView db={db} />}
          </div>
        )}

        {view === "player" && (
          <PlayerStage
            initialRoomCode={roomCode}
            initialForceRelay={initial.forceRelay}
            forceRelay={forceRelay}
            onExitToLanding={goLanding}
          />
        )}
      </main>

      <footer className="app-footer no-print">
        No accounts • Nicknames live in signaling RAM only during active rooms • Questions,
        answers &amp; scores stay on the host device • TURN relays may observe peer IP/traffic.{" "}
        <button type="button" onClick={() => setPrivacyOpen(true)}>
          Privacy Notice
        </button>{" "}
        <span style={{ position: "relative", display: "inline-block", marginLeft: 8 }}>
          <button
            type="button"
            aria-expanded={networkMenuOpen}
            onClick={() => setNetworkMenuOpen((prev) => !prev)}
          >
            Network ▾
          </button>
          {networkMenuOpen && (
            <div
              role="menu"
              style={{
                position: "absolute",
                right: 0,
                bottom: "calc(100% + 8px)",
                minWidth: 240,
                padding: 12,
                borderRadius: 10,
                background: "var(--surface, #fff)",
                border: "1px solid var(--border, #d0d7de)",
                boxShadow: "0 8px 24px rgba(0, 0, 0, 0.14)",
                textAlign: "left",
                zIndex: 50,
              }}
            >
              <label className="row" style={{ marginBottom: 4, fontSize: "0.85rem", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={forceRelay}
                  onChange={(e) => setForceRelay(e.target.checked)}
                />
                Force TURN relay
              </label>
              <div style={{ fontSize: "0.75rem", color: "var(--text-muted)" }}>
                Auto-switches between direct WebRTC and TURN by default. Enable only on strict
                firewalls (resets on reload).
              </div>
            </div>
          )}
        </span>
      </footer>

      {privacyOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Privacy Notice">
          <div className="modal-panel">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Privacy Notice</h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPrivacyOpen(false)}
              >
                Close
              </button>
            </div>
            <ul>
              <li>
                <strong>No accounts:</strong> Hosts and players never sign up or log in.
              </li>
              <li>
                <strong>Ephemeral signaling:</strong> Room codes, player IDs, nicknames, and WebRTC
                SDP/ICE handshake data live only in memory on the signaling server while the room
                is open (plus up to 5 minutes after host disconnect).
              </li>
              <li>
                <strong>Host-local storage:</strong> Question sheets, uploaded images, scoring
                profiles, mode settings, answers, and reports are stored only in the host
                browser&apos;s IndexedDB. Clearing browser <strong>site data</strong> deletes them.
              </li>
              <li>
                <strong>Direct &amp; TURN connections:</strong> Gameplay traffic travels directly
                between host and players over WebRTC DataChannels, or via Metered TURN relays when
                direct peer connections are blocked by NAT/firewalls (which sees peer IP addresses).
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
