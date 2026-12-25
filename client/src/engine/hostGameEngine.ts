import {
  type AnswerPayload,
  type DataChannelMessage,
  type GamePhase,
  type GradedQuestionOutcome,
  type HostSessionSnapshot,
  type LeaderboardEntry,
  type ModeSettings,
  type PlayerRecord,
  type PublicQuestion,
  type Question,
  type QuestionBank,
  type QuestionReveal,
  type RacePlayerProgress,
  type RoundState,
  type ScoringProfile,
  type SessionReport,
  type SubmissionRecord,
  type TeamConfig,
  type TeamRecord,
  type TeamSummary,
  AUTO_ADVANCE_DEFAULT_SEC,
  RACE_TOTAL_TIME_DEFAULT_SEC,
  buildLeaderboardSync,
  buildPlayerScopedReport,
  buildQuestionReveal,
  buildSessionReport,
  classicMode,
  computeQuestionEndsAtMs,
  generateSecureToken,
  getQuizMode,
  raceMode,
  rankLeaderboard,
  resolveQuestionScoring,
  sanitizeTeamName,
  scoreRaceSession,
  shuffleOrderingItems,
  toPublicQuestion,
} from "@quiz-platform/shared";
import type { HostPeerManager } from "../network/hostPeerManager.js";
import type { QuizDb } from "../storage/quizDb.js";

const ASSET_CHUNK_SIZE = 16 * 1024;
const INTRO_IMAGE_WAIT_MAX_MS = 15_000;
const INTRO_IMAGE_READY_RATIO = 0.9;

export interface HostEngineTransport {
  onPeerOpen(handler: (playerId: string, nickname: string) => void): () => void;
  onPeerDisconnected(handler: (playerId: string) => void): () => void;
  onDataMessage(handler: (playerId: string, msg: DataChannelMessage) => void): () => void;
  sendToPeer(playerId: string, msg: DataChannelMessage): boolean;
  broadcastBatched(
    playerIds: string[],
    buildMessage: (playerId: string) => DataChannelMessage | null,
    batchSize?: number
  ): Promise<void>;
  getOpenPeerIds(): string[];
}

export interface HostGameEngineOptions {
  db: QuizDb;
  transport: HostPeerManager | HostEngineTransport;
  bank: QuestionBank;
  scoringProfile: ScoringProfile;
  modeSettings: ModeSettings<unknown>;
  roomCode: string;
  hostToken: string;
  sessionId?: string;
  shareFullReport?: boolean;
  teamConfig?: TeamConfig;
  nowFn?: () => number;
}

export interface HostEngineStateView {
  sessionId: string;
  roomCode: string;
  phase: GamePhase;
  questionIndex: number;
  totalQuestions: number;
  questionStartedAtMs: number | null;
  questionEndsAtMs: number | null;
  currentQuestion: Question | null;
  currentPublicQuestion: PublicQuestion | null;
  currentReveal: QuestionReveal | null;
  leaderboard: LeaderboardEntry[];
  players: PlayerRecord[];
  answeredCount: number;
  connectedCount: number;
  lastReport: SessionReport | null;
  shareFullReport: boolean;
  autoAdvance: boolean;
  autoAdvanceDelaySec: number;
  playerProgress: Record<string, RacePlayerProgress>;
  raceFinishedCount: number;
  teamConfig: TeamConfig;
  teams: TeamRecord[];
  soloConnectedCount: number;
}

function cloneFrozen<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

export class HostGameEngine {
  private readonly db: QuizDb;
  private readonly transport: HostEngineTransport;
  private readonly nowFn: () => number;

  private sessionId: string;
  private roomCode: string;
  private hostToken: string;
  private bank: QuestionBank;
  private scoringProfile: ScoringProfile;
  private modeSettings: ModeSettings<unknown>;
  private orderingShuffles: Record<string, string[]> = {};
  private phase: GamePhase = "LOBBY";
  private questionIndex = 0;
  private introStartedAtMs: number | null = null;
  private questionStartedAtMs: number | null = null;
  private questionEndsAtMs: number | null = null;
  private players: Record<string, PlayerRecord> = {};
  private playerTokens: Record<string, string> = {};
  private answersByQuestionId: Record<string, Record<string, SubmissionRecord>> = {};
  private gradedQuestionIds = new Set<string>();
  private playerProgress: Record<string, RacePlayerProgress> = {};
  private teamConfig: TeamConfig;
  private teams: Record<string, TeamRecord> = {};
  private revealsByQuestionId: Record<string, QuestionReveal> = {};
  private assetReadyByAssetId: Record<string, Set<string>> = {};
  private createdAtMs: number;
  private updatedAtMs: number;
  private shareFullReport: boolean;
  private lastReport: SessionReport | null = null;

  private introTimer: ReturnType<typeof setTimeout> | null = null;
  private introImageWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private introMinElapsed = false;
  private roundTimer: ReturnType<typeof setTimeout> | null = null;
  private teamSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private snapshotDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private emitStateTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  private readonly stateListeners = new Set<(view: HostEngineStateView) => void>();
  private readonly unsubs: Array<() => void> = [];

  public constructor(options: HostGameEngineOptions) {
    this.db = options.db;
    this.transport = options.transport;
    this.nowFn = options.nowFn ?? Date.now;
    this.sessionId = options.sessionId ?? `sess_${generateSecureToken(16).slice(0, 12)}`;
    this.roomCode = options.roomCode;
    this.hostToken = options.hostToken;
    this.bank = cloneFrozen(options.bank);
    this.scoringProfile = cloneFrozen(options.scoringProfile);
    this.modeSettings = cloneFrozen(options.modeSettings);
    this.shareFullReport = options.shareFullReport ?? false;
    this.teamConfig = options.teamConfig
      ? cloneFrozen(options.teamConfig)
      : { enabled: false, maxTeamSize: 4, allowSolo: true };
    const now = this.nowFn();
    this.createdAtMs = now;
    this.updatedAtMs = now;

    this.bindTransport();
  }

  public static async restoreFromSnapshot(
    snapshot: HostSessionSnapshot,
    db: QuizDb,
    transport: HostPeerManager | HostEngineTransport,
    nowFn: () => number = Date.now
  ): Promise<HostGameEngine> {
    const engine = new HostGameEngine({
      db,
      transport,
      bank: snapshot.bank,
      scoringProfile: snapshot.scoringProfile,
      modeSettings: snapshot.modeSettings,
      roomCode: snapshot.roomCode,
      hostToken: snapshot.hostToken,
      sessionId: snapshot.sessionId,
      nowFn,
    });
    engine.orderingShuffles = cloneFrozen(snapshot.orderingShuffles);
    engine.phase = snapshot.phase;
    engine.questionIndex = snapshot.questionIndex;
    engine.introStartedAtMs = snapshot.introStartedAtMs;
    engine.questionStartedAtMs = snapshot.questionStartedAtMs;
    engine.questionEndsAtMs = snapshot.questionEndsAtMs;
    engine.players = cloneFrozen(snapshot.players);
    engine.playerTokens = cloneFrozen(snapshot.playerTokens);
    engine.answersByQuestionId = cloneFrozen(snapshot.answersByQuestionId);
    engine.gradedQuestionIds = new Set(snapshot.gradedQuestionIds);
    engine.playerProgress = snapshot.playerProgress ? cloneFrozen(snapshot.playerProgress) : {};
    // Reconstruct missing Race progress from per-answer writes in case a debounced snapshot lagged
    if (engine.phase === "RACE_ACTIVE") {
      for (const pid of Object.keys(engine.players)) {
        let answeredCount = 0;
        let lastReceivedAtMs = 0;
        for (const q of engine.bank.questions) {
          const sub = engine.answersByQuestionId[q.id]?.[pid];
          if (sub) {
            answeredCount += 1;
            if (sub.receivedAtMs > lastReceivedAtMs) lastReceivedAtMs = sub.receivedAtMs;
          } else {
            break;
          }
        }
        const existing = engine.playerProgress[pid];
        if (!existing || answeredCount > existing.currentQuestionIndex) {
          engine.playerProgress[pid] = {
            currentQuestionIndex: answeredCount,
            finishedAtMs:
              answeredCount >= engine.bank.questions.length
                ? existing?.finishedAtMs ?? (lastReceivedAtMs || engine.nowFn())
                : null,
          };
        }
      }
    }
    engine.teamConfig = snapshot.teamConfig
      ? cloneFrozen(snapshot.teamConfig)
      : { enabled: false, maxTeamSize: 4, allowSolo: true };
    engine.teams = snapshot.teams ? cloneFrozen(snapshot.teams) : {};
    engine.createdAtMs = snapshot.createdAtMs;
    engine.updatedAtMs = snapshot.updatedAtMs;

    // Reconstruct reveals for already-graded questions from stored outcomes
    for (const q of engine.bank.questions) {
      if (engine.gradedQuestionIds.has(q.id)) {
        const outcomes = Object.values(engine.players)
          .map((p) => p.outcomes[q.id])
          .filter((o): o is GradedQuestionOutcome => Boolean(o));
        engine.revealsByQuestionId[q.id] = buildQuestionReveal(q, outcomes);
      }
    }

    // Resume timers or settle expired round
    if (engine.phase === "QUESTION_ACTIVE" && engine.questionEndsAtMs !== null) {
      const hardDeadline = engine.questionEndsAtMs + engine.modeSettings.lateGraceMs;
      const now = engine.nowFn();
      if (now >= hardDeadline) {
        await engine.finishActiveQuestion();
      } else {
        engine.armRoundTimer(hardDeadline - now);
      }
    } else if (engine.phase === "RACE_ACTIVE" && engine.questionEndsAtMs !== null) {
      const hardDeadline = engine.questionEndsAtMs + engine.modeSettings.lateGraceMs;
      const now = engine.nowFn();
      if (now >= hardDeadline) {
        await engine.finishRace();
      } else {
        engine.armRaceTimer(hardDeadline - now);
      }
    } else if (engine.phase === "QUESTION_INTRO") {
      engine.beginQuestionIntroTimers();
    }

    return engine;
  }

  private bindTransport(): void {
    this.unsubs.push(
      this.transport.onPeerOpen((playerId, nickname) => {
        this.handlePeerOpen(playerId, nickname);
      }),
      this.transport.onPeerDisconnected((playerId) => {
        this.handlePeerDisconnected(playerId);
      }),
      this.transport.onDataMessage((playerId, msg) => {
        void this.handleDataMessage(playerId, msg);
      })
    );
  }

  public onStateChange(listener: (view: HostEngineStateView) => void): () => void {
    this.stateListeners.add(listener);
    listener(this.getStateView());
    return () => this.stateListeners.delete(listener);
  }

  private emitState(): void {
    const view = this.getStateView();
    for (const listener of this.stateListeners) {
      listener(view);
    }
  }

  public getStateView(): HostEngineStateView {
    const currentQ = this.bank.questions[this.questionIndex] ?? null;
    const playerList = Object.values(this.players);
    const submissions = currentQ ? this.answersByQuestionId[currentQ.id] ?? {} : {};
    const validatedModeOptions =
      this.modeSettings.modeId === classicMode.id
        ? classicMode.validateSettings(this.modeSettings.options ?? {})
        : null;
    return {
      sessionId: this.sessionId,
      roomCode: this.roomCode,
      phase: this.phase,
      questionIndex: this.questionIndex,
      totalQuestions: this.bank.questions.length,
      questionStartedAtMs: this.questionStartedAtMs,
      questionEndsAtMs: this.questionEndsAtMs,
      currentQuestion: currentQ,
      currentPublicQuestion: currentQ ? this.buildPublicQuestionFor(currentQ) : null,
      currentReveal: currentQ ? this.revealsByQuestionId[currentQ.id] ?? null : null,
      leaderboard: rankLeaderboard(playerList),
      players: playerList,
      answeredCount: Object.keys(submissions).length,
      connectedCount: playerList.filter((p) => p.connected).length,
      lastReport: this.lastReport,
      shareFullReport: this.shareFullReport,
      autoAdvance: validatedModeOptions?.autoAdvance ?? false,
      autoAdvanceDelaySec: validatedModeOptions?.autoAdvanceDelaySec ?? AUTO_ADVANCE_DEFAULT_SEC,
      playerProgress: cloneFrozen(this.playerProgress),
      raceFinishedCount: Object.values(this.playerProgress).filter((p) => p.finishedAtMs !== null).length,
      teamConfig: cloneFrozen(this.teamConfig),
      teams: cloneFrozen(Object.values(this.teams)),
      soloConnectedCount: playerList.filter((p) => p.connected && !p.teamId).length,
    };
  }

  private isRaceMode(): boolean {
    return this.modeSettings.modeId === raceMode.id;
  }

  private getRaceTotalTimeSec(): number {
    const validated = raceMode.validateSettings(this.modeSettings.options ?? {});
    return validated?.totalTimeLimitSec ?? this.modeSettings.timeLimitSec ?? RACE_TOTAL_TIME_DEFAULT_SEC;
  }

  public setShareFullReport(enabled: boolean): void {
    this.shareFullReport = enabled;
    this.emitState();
    if (this.phase === "PODIUM" && enabled && this.lastReport) {
      void this.sendReportToConnectedPlayers(this.lastReport);
    }
  }

  private buildPublicQuestionFor(question: Question): PublicQuestion {
    if (question.type !== "ORDERING") {
      return toPublicQuestion(question);
    }
    const existingOrder = this.orderingShuffles[question.id];
    if (existingOrder) {
      const byId = new Map(question.items.map((item) => [item.id, item]));
      const ordered = existingOrder
        .map((id) => byId.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
      if (ordered.length === question.items.length) {
        return toPublicQuestion(question, ordered);
      }
    }
    const shuffled = shuffleOrderingItems(question.items, question.correctOrderIds);
    this.orderingShuffles[question.id] = shuffled.map((item) => item.id);
    return toPublicQuestion(question, shuffled);
  }

  private getQuestionTimeLimitSec(questionId: string): number {
    return (
      this.modeSettings.perQuestionTimeLimitSec[questionId] ?? this.modeSettings.timeLimitSec
    );
  }

  private getSnapshot(): HostSessionSnapshot {
    const assetIds: string[] = [];
    for (const q of this.bank.questions) {
      if (q.image && "assetId" in q.image && q.image.assetId) {
        assetIds.push(q.image.assetId);
      }
    }
    return {
      sessionId: this.sessionId,
      roomCode: this.roomCode,
      hostToken: this.hostToken,
      bank: this.bank,
      scoringProfile: this.scoringProfile,
      modeSettings: this.modeSettings,
      assetIds,
      orderingShuffles: this.orderingShuffles,
      phase: this.phase,
      questionIndex: this.questionIndex,
      introStartedAtMs: this.introStartedAtMs,
      questionStartedAtMs: this.questionStartedAtMs,
      questionEndsAtMs: this.questionEndsAtMs,
      players: this.players,
      playerTokens: this.playerTokens,
      answersByQuestionId: this.answersByQuestionId,
      gradedQuestionIds: Array.from(this.gradedQuestionIds),
      playerProgress: this.playerProgress,
      teamConfig: this.teamConfig,
      teams: this.teams,
      createdAtMs: this.createdAtMs,
      updatedAtMs: this.nowFn(),
    };
  }

  private async persistSnapshot(): Promise<void> {
    this.updatedAtMs = this.nowFn();
    await this.db.saveSnapshot(this.getSnapshot());
  }

  private handlePeerOpen(playerId: string, nickname: string): void {
    const existing = this.players[playerId];
    if (!existing) {
      this.players[playerId] = {
        playerId,
        nickname,
        connected: true,
        joinQuestionIndex: this.isRaceMode() ? 0 : this.questionIndex,
        score: 0,
        correctCount: 0,
        fffWins: 0,
        totalCorrectTimeMs: 0,
        outcomes: {},
      };
    } else {
      existing.connected = true;
    }
    if (this.phase === "RACE_ACTIVE" && !this.playerProgress[playerId]) {
      this.playerProgress[playerId] = {
        currentQuestionIndex: 0,
        finishedAtMs: null,
      };
    }
    this.emitState();
    void this.persistSnapshot();

    if (this.phase === "RACE_ACTIVE") {
      return;
    }

    // Pre-warm asset for current or upcoming question for this peer
    const preloadQuestion =
      this.phase === "LOBBY"
        ? this.bank.questions[0]
        : this.phase === "LEADERBOARD"
          ? this.bank.questions[this.questionIndex + 1]
          : this.bank.questions[this.questionIndex];
    if (preloadQuestion?.image && "assetId" in preloadQuestion.image && preloadQuestion.image.assetId) {
      void this.sendAssetToPeer(playerId, preloadQuestion.image.assetId);
    }
  }

  private handlePeerDisconnected(playerId: string): void {
    const existing = this.players[playerId];
    if (existing) {
      existing.connected = false;
      this.emitState();
      void this.persistSnapshot();
    }
  }

  private async sendAssetToPeer(playerId: string, assetId: string): Promise<void> {
    const asset = await this.db.getAsset(assetId);
    if (!asset || this.disposed) return;

    const total = Math.max(1, Math.ceil(asset.dataBase64.length / ASSET_CHUNK_SIZE));
    for (let index = 0; index < total; index++) {
      const data = asset.dataBase64.slice(
        index * ASSET_CHUNK_SIZE,
        (index + 1) * ASSET_CHUNK_SIZE
      );
      this.transport.sendToPeer(playerId, {
        type: "ASSET_CHUNK",
        assetId,
        mimeType: asset.mimeType,
        index,
        total,
        data,
      });
    }
  }

  private async preloadAssetForNextQuestion(index: number): Promise<void> {
    const q = this.bank.questions[index];
    if (!q?.image || !("assetId" in q.image) || !q.image.assetId) return;
    const assetId = q.image.assetId;
    const asset = await this.db.getAsset(assetId);
    if (!asset || this.disposed) return;

    const connectedIds = Object.values(this.players)
      .filter((p) => p.connected)
      .map((p) => p.playerId);
    const total = Math.max(1, Math.ceil(asset.dataBase64.length / ASSET_CHUNK_SIZE));
    for (let chunkIdx = 0; chunkIdx < total; chunkIdx++) {
      const data = asset.dataBase64.slice(
        chunkIdx * ASSET_CHUNK_SIZE,
        (chunkIdx + 1) * ASSET_CHUNK_SIZE
      );
      await this.transport.broadcastBatched(connectedIds, () => ({
        type: "ASSET_CHUNK",
        assetId,
        mimeType: asset.mimeType,
        index: chunkIdx,
        total,
        data,
      }));
    }
  }

  public async handleDataMessage(playerId: string, msg: DataChannelMessage): Promise<void> {
    if (this.disposed) return;

    // Check deadline on every incoming message in case background tab throttled timers
    await this.checkDeadline();

    switch (msg.type) {
      case "PING":
        this.transport.sendToPeer(playerId, {
          type: "PONG",
          clientSentAtMs: msg.clientSentAtMs,
          hostNowMs: this.nowFn(),
        });
        break;

      case "PLAYER_HELLO": {
        const player = this.players[playerId];
        if (!player) return;

        if (this.phase === "RACE_ACTIVE") {
          const progress =
            this.playerProgress[playerId] ?? { currentQuestionIndex: 0, finishedAtMs: null };
          this.playerProgress[playerId] = progress;
          const raceFinished =
            progress.finishedAtMs !== null ||
            progress.currentQuestionIndex >= this.bank.questions.length;
          const playerQ = raceFinished
            ? null
            : this.bank.questions[progress.currentQuestionIndex] ?? null;
          this.transport.sendToPeer(playerId, {
            type: "WELCOME_SYNC",
            hostNowMs: this.nowFn(),
            sessionId: this.sessionId,
            modeId: this.modeSettings.modeId,
            phase: "RACE_ACTIVE",
            questionIndex: progress.currentQuestionIndex,
            totalQuestions: this.bank.questions.length,
            questionStartedAtMs: this.questionStartedAtMs,
            questionEndsAtMs: this.questionEndsAtMs,
            publicQuestion: playerQ ? this.buildPublicQuestionFor(playerQ) : null,
            alreadyAnswered: raceFinished,
            score: player.score,
            lastOutcome: null,
            reveal: null,
            leaderboard: null,
            raceFinished,
          });
          break;
        }

        const currentQ = this.bank.questions[this.questionIndex] ?? null;
        const submissions = currentQ ? this.answersByQuestionId[currentQ.id] ?? {} : {};
        const alreadyAnswered = Boolean(submissions[playerId]);
        const lastOutcome = currentQ ? player.outcomes[currentQ.id] ?? null : null;
        const reveal = currentQ ? this.revealsByQuestionId[currentQ.id] ?? null : null;
        const leaderboard =
          this.phase === "LEADERBOARD" || this.phase === "PODIUM"
            ? buildLeaderboardSync(Object.values(this.players), playerId)
            : null;

        this.transport.sendToPeer(playerId, {
          type: "WELCOME_SYNC",
          hostNowMs: this.nowFn(),
          sessionId: this.sessionId,
          modeId: this.modeSettings.modeId,
          phase: this.phase,
          questionIndex: this.questionIndex,
          totalQuestions: this.bank.questions.length,
          questionStartedAtMs: this.questionStartedAtMs,
          questionEndsAtMs: this.questionEndsAtMs,
          publicQuestion:
            this.phase === "QUESTION_ACTIVE" && currentQ
              ? this.buildPublicQuestionFor(currentQ)
              : null,
          alreadyAnswered,
          score: player.score,
          lastOutcome,
          reveal,
          leaderboard,
        });
        if (this.teamConfig.enabled) {
          this.sendTeamSyncToPeer(playerId);
        }
        break;
      }

      case "CREATE_TEAM": {
        this.handleCreateTeam(playerId, msg.name);
        break;
      }

      case "JOIN_TEAM": {
        this.handleJoinTeam(playerId, msg.teamId);
        break;
      }

      case "LEAVE_TEAM": {
        this.handleLeaveTeam(playerId);
        break;
      }

      case "ASSET_READY": {
        let readySet = this.assetReadyByAssetId[msg.assetId];
        if (!readySet) {
          readySet = new Set();
          this.assetReadyByAssetId[msg.assetId] = readySet;
        }
        readySet.add(playerId);
        this.maybeAdvanceFromIntro();
        break;
      }

      case "SUBMIT_ANSWER": {
        await this.handleSubmitAnswer(playerId, msg.questionId, msg.payload);
        break;
      }

      default:
        break;
    }
  }

  private validateSubmissionMatchesQuestion(
    question: Question,
    payload: AnswerPayload
  ): boolean {
    if (payload.kind !== question.type) {
      return false;
    }
    switch (question.type) {
      case "MULTIPLE_CHOICE":
      case "IMAGE_BASED":
        return (
          (payload.kind === "MULTIPLE_CHOICE" || payload.kind === "IMAGE_BASED") &&
          question.options.some((o) => o.id === payload.optionId)
        );
      case "TRUE_FALSE":
      case "FILL_IN_THE_BLANK":
      case "NUMERIC":
        return true;
      case "ORDERING": {
        if (payload.kind !== "ORDERING") return false;
        if (payload.orderedIds.length !== question.items.length) return false;
        const itemIds = new Set(question.items.map((i) => i.id));
        const seen = new Set<string>();
        for (const id of payload.orderedIds) {
          if (!itemIds.has(id) || seen.has(id)) return false;
          seen.add(id);
        }
        return true;
      }
    }
  }

  private async handleSubmitAnswer(
    playerId: string,
    questionId: string,
    payload: AnswerPayload
  ): Promise<void> {
    if (this.isRaceMode()) {
      await this.handleRaceSubmitAnswer(playerId, questionId, payload);
      return;
    }
    const currentQ = this.bank.questions[this.questionIndex];
    const now = this.nowFn();
    if (
      this.phase !== "QUESTION_ACTIVE" ||
      !currentQ ||
      currentQ.id !== questionId ||
      this.questionStartedAtMs === null ||
      this.questionEndsAtMs === null
    ) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "QUESTION_CLOSED",
      });
      return;
    }

    if (now > this.questionEndsAtMs + this.modeSettings.lateGraceMs) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "QUESTION_CLOSED",
      });
      await this.finishActiveQuestion();
      return;
    }

    const player = this.players[playerId];
    if (!player) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "QUESTION_CLOSED",
      });
      return;
    }

    let submissions = this.answersByQuestionId[questionId];
    if (!submissions) {
      submissions = {};
      this.answersByQuestionId[questionId] = submissions;
    }

    if (submissions[playerId]) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "DUPLICATE",
      });
      return;
    }

    if (!this.validateSubmissionMatchesQuestion(currentQ, payload)) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "INVALID_PAYLOAD",
      });
      return;
    }

    const mode = getQuizMode(this.modeSettings.modeId);
    if (!mode) {
      throw new Error(`Unknown modeId: ${this.modeSettings.modeId}`);
    }

    const roundState: RoundState = {
      phase: this.phase,
      questionIndex: this.questionIndex,
      question: currentQ,
      startedAtMs: this.questionStartedAtMs,
      endsAtMs: this.questionEndsAtMs,
      lateGraceMs: this.modeSettings.lateGraceMs,
      nowMs: now,
      players: Object.values(this.players),
      submissionsByPlayerId: submissions,
    };

    if (!mode.canAnswer(player, roundState)) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "QUESTION_CLOSED",
      });
      return;
    }

    const submission: SubmissionRecord = {
      playerId,
      questionId,
      payload,
      receivedAtMs: now,
    };

    // Persist accepted answer to IndexedDB BEFORE acknowledging
    await this.db.saveAnswer(this.sessionId, submission);
    submissions[playerId] = submission;

    this.transport.sendToPeer(playerId, {
      type: "ANSWER_ACK",
      questionId,
      accepted: true,
      code: "ACCEPTED",
    });
    this.emitState();

    const updatedRoundState: RoundState = {
      ...roundState,
      submissionsByPlayerId: submissions,
    };
    if (mode.shouldEndRound(updatedRoundState, this.modeSettings.options)) {
      await this.finishActiveQuestion();
    }
  }

  public async checkDeadline(): Promise<void> {
    if (
      this.phase === "QUESTION_ACTIVE" &&
      this.questionEndsAtMs !== null &&
      this.nowFn() >= this.questionEndsAtMs + this.modeSettings.lateGraceMs
    ) {
      await this.finishActiveQuestion();
    } else if (
      this.phase === "RACE_ACTIVE" &&
      this.questionEndsAtMs !== null &&
      this.nowFn() >= this.questionEndsAtMs + this.modeSettings.lateGraceMs
    ) {
      await this.finishRace();
    }
  }

  private toTeamSummaries(): TeamSummary[] {
    return Object.values(this.teams).map((t) => ({
      teamId: t.teamId,
      name: t.name,
      memberCount: t.memberIds.length,
    }));
  }

  private sendTeamSyncToPeer(playerId: string): void {
    const player = this.players[playerId];
    this.transport.sendToPeer(playerId, {
      type: "TEAM_SYNC",
      teamConfig: cloneFrozen(this.teamConfig),
      teams: this.toTeamSummaries(),
      selfTeamId: player?.teamId ?? null,
    });
  }

  private broadcastTeamSync(): void {
    if (this.teamSyncTimer !== null || this.disposed) return;
    this.teamSyncTimer = setTimeout(() => {
      this.teamSyncTimer = null;
      if (this.disposed) return;
      const connectedIds = Object.values(this.players)
        .filter((p) => p.connected)
        .map((p) => p.playerId);
      const teamConfig = cloneFrozen(this.teamConfig);
      const teams = this.toTeamSummaries();
      void this.transport.broadcastBatched(connectedIds, (pid) => ({
        type: "TEAM_SYNC",
        teamConfig,
        teams,
        selfTeamId: this.players[pid]?.teamId ?? null,
      }));
    }, 200);
  }

  private schedulePersistSnapshot(): void {
    if (this.snapshotDebounceTimer !== null || this.disposed) return;
    this.snapshotDebounceTimer = setTimeout(() => {
      this.snapshotDebounceTimer = null;
      if (!this.disposed) {
        void this.persistSnapshot();
      }
    }, 1500);
  }

  private scheduleEmitState(): void {
    if (this.emitStateTimer !== null || this.disposed) return;
    this.emitStateTimer = setTimeout(() => {
      this.emitStateTimer = null;
      if (!this.disposed) {
        this.emitState();
      }
    }, 200);
  }

  private removePlayerFromCurrentTeam(playerId: string): void {
    const player = this.players[playerId];
    const currentTeamId = player?.teamId;
    if (!currentTeamId) return;
    const team = this.teams[currentTeamId];
    if (team) {
      team.memberIds = team.memberIds.filter((id) => id !== playerId);
      if (team.memberIds.length === 0) {
        delete this.teams[currentTeamId];
      }
    }
    if (player) {
      player.teamId = null;
    }
  }

  private handleCreateTeam(playerId: string, rawName: string): void {
    if (!this.teamConfig.enabled || this.phase !== "LOBBY") {
      this.transport.sendToPeer(playerId, {
        type: "TEAM_ERROR",
        message: "Teams can only be created in the lobby before the quiz starts.",
      });
      return;
    }
    const player = this.players[playerId];
    if (!player) return;
    const cleanName = sanitizeTeamName(rawName);
    if (!cleanName) {
      this.transport.sendToPeer(playerId, {
        type: "TEAM_ERROR",
        message: "Team name must be 1–24 characters.",
      });
      return;
    }
    const exists = Object.values(this.teams).some(
      (t) => t.name.toLowerCase() === cleanName.toLowerCase()
    );
    if (exists) {
      this.transport.sendToPeer(playerId, {
        type: "TEAM_ERROR",
        message: `A team named "${cleanName}" already exists.`,
      });
      return;
    }
    this.removePlayerFromCurrentTeam(playerId);
    const teamId = `team_${generateSecureToken(8).slice(0, 8)}`;
    this.teams[teamId] = {
      teamId,
      name: cleanName,
      memberIds: [playerId],
    };
    player.teamId = teamId;
    void this.persistSnapshot();
    this.emitState();
    this.broadcastTeamSync();
  }

  private handleJoinTeam(playerId: string, teamId: string): void {
    if (!this.teamConfig.enabled || this.phase !== "LOBBY") {
      this.transport.sendToPeer(playerId, {
        type: "TEAM_ERROR",
        message: "Teams are locked once the quiz starts.",
      });
      return;
    }
    const player = this.players[playerId];
    if (!player) return;
    const target = this.teams[teamId];
    if (!target) {
      this.transport.sendToPeer(playerId, {
        type: "TEAM_ERROR",
        message: "That team no longer exists.",
      });
      return;
    }
    if (player.teamId === teamId) {
      this.sendTeamSyncToPeer(playerId);
      return;
    }
    if (target.memberIds.length >= this.teamConfig.maxTeamSize) {
      this.transport.sendToPeer(playerId, {
        type: "TEAM_ERROR",
        message: `"${target.name}" is already full (max ${this.teamConfig.maxTeamSize}).`,
      });
      return;
    }
    this.removePlayerFromCurrentTeam(playerId);
    target.memberIds.push(playerId);
    player.teamId = teamId;
    void this.persistSnapshot();
    this.emitState();
    this.broadcastTeamSync();
  }

  private handleLeaveTeam(playerId: string): void {
    if (!this.teamConfig.enabled || this.phase !== "LOBBY") {
      this.transport.sendToPeer(playerId, {
        type: "TEAM_ERROR",
        message: "Teams are locked once the quiz starts.",
      });
      return;
    }
    this.removePlayerFromCurrentTeam(playerId);
    void this.persistSnapshot();
    this.emitState();
    this.broadcastTeamSync();
  }

  public async startGame(): Promise<void> {
    if (this.phase !== "LOBBY" || this.bank.questions.length === 0) {
      return;
    }
    if (this.teamConfig.enabled && !this.teamConfig.allowSolo) {
      const hasSoloConnected = Object.values(this.players).some(
        (p) => p.connected && !p.teamId
      );
      if (hasSoloConnected) {
        return;
      }
    }
    this.questionIndex = 0;
    if (this.isRaceMode()) {
      await this.startRace();
      return;
    }
    await this.enterQuestionIntro();
  }

  private async startRace(): Promise<void> {
    this.clearRoundTimers();
    const now = this.nowFn();
    const totalTimeSec = this.getRaceTotalTimeSec();
    this.phase = "RACE_ACTIVE";
    this.questionIndex = 0;
    this.introStartedAtMs = null;
    this.questionStartedAtMs = now;
    this.questionEndsAtMs = computeQuestionEndsAtMs(now, totalTimeSec);
    this.playerProgress = {};

    for (const player of Object.values(this.players)) {
      this.playerProgress[player.playerId] = {
        currentQuestionIndex: 0,
        finishedAtMs: null,
      };
    }

    const firstQ = this.bank.questions[0];
    if (!firstQ) return;
    if (!this.answersByQuestionId[firstQ.id]) {
      this.answersByQuestionId[firstQ.id] = {};
    }
    const publicQuestion = this.buildPublicQuestionFor(firstQ);

    await this.persistSnapshot();
    this.emitState();
    this.armRaceTimer(totalTimeSec * 1000 + this.modeSettings.lateGraceMs);

    const connectedIds = Object.values(this.players)
      .filter((p) => p.connected)
      .map((p) => p.playerId);

    await this.transport.broadcastBatched(connectedIds, () => ({
      type: "QUESTION_START",
      hostNowMs: this.nowFn(),
      modeId: this.modeSettings.modeId,
      questionIndex: 0,
      totalQuestions: this.bank.questions.length,
      questionStartedAtMs: this.questionStartedAtMs!,
      questionEndsAtMs: this.questionEndsAtMs!,
      publicQuestion,
    }));
  }

  private armRaceTimer(delayMs: number): void {
    if (this.roundTimer !== null) {
      clearTimeout(this.roundTimer);
    }
    this.roundTimer = setTimeout(() => {
      this.roundTimer = null;
      void this.finishRace();
    }, Math.max(0, delayMs));
  }

  private async handleRaceSubmitAnswer(
    playerId: string,
    questionId: string,
    payload: AnswerPayload
  ): Promise<void> {
    const now = this.nowFn();
    if (
      this.phase !== "RACE_ACTIVE" ||
      this.questionStartedAtMs === null ||
      this.questionEndsAtMs === null
    ) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "QUESTION_CLOSED",
      });
      return;
    }

    if (now > this.questionEndsAtMs + this.modeSettings.lateGraceMs) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "QUESTION_CLOSED",
      });
      await this.finishRace();
      return;
    }

    const player = this.players[playerId];
    if (!player || !player.connected) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "QUESTION_CLOSED",
      });
      return;
    }

    const progress =
      this.playerProgress[playerId] ?? { currentQuestionIndex: 0, finishedAtMs: null };
    this.playerProgress[playerId] = progress;

    if (progress.finishedAtMs !== null) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "DUPLICATE",
        raceFinished: true,
      });
      return;
    }

    const expectedQ = this.bank.questions[progress.currentQuestionIndex];
    if (!expectedQ || expectedQ.id !== questionId) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "QUESTION_CLOSED",
      });
      return;
    }

    let submissions = this.answersByQuestionId[questionId];
    if (!submissions) {
      submissions = {};
      this.answersByQuestionId[questionId] = submissions;
    }
    if (submissions[playerId]) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "DUPLICATE",
      });
      return;
    }

    if (!this.validateSubmissionMatchesQuestion(expectedQ, payload)) {
      this.transport.sendToPeer(playerId, {
        type: "ANSWER_ACK",
        questionId,
        accepted: false,
        code: "INVALID_PAYLOAD",
      });
      return;
    }

    const submission: SubmissionRecord = {
      playerId,
      questionId,
      payload,
      receivedAtMs: now,
    };

    // Persist accepted answer to IndexedDB BEFORE acknowledging
    await this.db.saveAnswer(this.sessionId, submission);
    submissions[playerId] = submission;

    const nextIndex = progress.currentQuestionIndex + 1;
    progress.currentQuestionIndex = nextIndex;
    const finished = nextIndex >= this.bank.questions.length;
    if (finished) {
      progress.finishedAtMs = now;
    }
    const nextQ = finished ? null : this.bank.questions[nextIndex] ?? null;

    this.transport.sendToPeer(playerId, {
      type: "ANSWER_ACK",
      questionId,
      accepted: true,
      code: "ACCEPTED",
      nextQuestionIndex: nextIndex,
      nextPublicQuestion: nextQ ? this.buildPublicQuestionFor(nextQ) : null,
      raceFinished: finished,
    });

    this.schedulePersistSnapshot();
    this.scheduleEmitState();

    const connected = Object.values(this.players).filter((p) => p.connected);
    if (
      connected.length > 0 &&
      connected.every((p) => this.playerProgress[p.playerId]?.finishedAtMs !== null)
    ) {
      await this.finishRace();
    }
  }

  public async endRaceEarly(): Promise<void> {
    if (this.phase !== "RACE_ACTIVE") return;
    await this.finishRace();
  }

  private async finishRace(): Promise<void> {
    if (this.phase !== "RACE_ACTIVE" || this.disposed) return;
    this.clearRoundTimers();

    const startedAtMs = this.questionStartedAtMs ?? this.nowFn();
    const durationMs = this.getRaceTotalTimeSec() * 1000;
    const scoredPlayers = scoreRaceSession({
      bank: this.bank,
      players: Object.values(this.players),
      answersByQuestionId: this.answersByQuestionId,
      playerProgress: this.playerProgress,
      startedAtMs,
      durationMs,
      scoringProfile: this.scoringProfile,
    });

    const nextPlayersMap: Record<string, PlayerRecord> = {};
    for (const p of scoredPlayers) {
      nextPlayersMap[p.playerId] = p;
    }
    this.players = nextPlayersMap;

    this.phase = "PODIUM";
    const playerList = Object.values(this.players);
    const report = buildSessionReport({
      sessionId: this.sessionId,
      bank: this.bank,
      modeId: this.modeSettings.modeId,
      players: playerList,
      createdAtMs: this.createdAtMs,
      finishedAtMs: this.nowFn(),
      teamConfig: this.teamConfig,
      teams: Object.values(this.teams),
    });
    this.lastReport = report;
    await this.db.saveReport(report);
    await this.persistSnapshot();
    this.emitState();

    const connectedIds = playerList.filter((p) => p.connected).map((p) => p.playerId);
    await this.transport.broadcastBatched(connectedIds, (pid) => {
      const sync = buildLeaderboardSync(playerList, pid);
      return {
        type: "GAME_OVER",
        hostNowMs: this.nowFn(),
        top: sync.top,
        self: sync.self,
      };
    });

    await this.sendReportToConnectedPlayers(report);
  }

  private clearRoundTimers(): void {
    if (this.introTimer !== null) {
      clearTimeout(this.introTimer);
      this.introTimer = null;
    }
    if (this.introImageWaitTimer !== null) {
      clearTimeout(this.introImageWaitTimer);
      this.introImageWaitTimer = null;
    }
    if (this.roundTimer !== null) {
      clearTimeout(this.roundTimer);
      this.roundTimer = null;
    }
  }

  private async enterQuestionIntro(): Promise<void> {
    this.clearRoundTimers();
    const question = this.bank.questions[this.questionIndex];
    if (!question) return;

    this.phase = "QUESTION_INTRO";
    this.introStartedAtMs = this.nowFn();
    this.questionStartedAtMs = null;
    this.questionEndsAtMs = null;
    this.introMinElapsed = this.modeSettings.introMs <= 0;

    if (question.image && "assetId" in question.image && question.image.assetId) {
      void this.preloadAssetForNextQuestion(this.questionIndex);
    }

    const { basePoints, multiplier } = resolveQuestionScoring(
      question.id,
      this.scoringProfile,
      this.questionIndex,
      this.bank.questions.length
    );
    const timeLimitSec = this.getQuestionTimeLimitSec(question.id);
    const connectedIds = Object.values(this.players)
      .filter((p) => p.connected)
      .map((p) => p.playerId);

    await this.persistSnapshot();
    this.emitState();

    await this.transport.broadcastBatched(connectedIds, () => ({
      type: "QUESTION_INTRO_MSG",
      hostNowMs: this.nowFn(),
      questionIndex: this.questionIndex,
      totalQuestions: this.bank.questions.length,
      prompt: question.prompt,
      questionType: question.type,
      basePoints,
      multiplier,
      timeLimitSec,
      image: question.image,
      imageAlt: question.imageAlt,
    }));

    this.beginQuestionIntroTimers();
  }

  private beginQuestionIntroTimers(): void {
    const elapsed =
      this.introStartedAtMs !== null ? Math.max(0, this.nowFn() - this.introStartedAtMs) : 0;
    const remainingIntro = Math.max(0, this.modeSettings.introMs - elapsed);

    if (remainingIntro === 0) {
      this.introMinElapsed = true;
      this.maybeAdvanceFromIntro();
    } else {
      this.introTimer = setTimeout(() => {
        this.introTimer = null;
        this.introMinElapsed = true;
        this.maybeAdvanceFromIntro();
      }, remainingIntro);
    }

    this.introImageWaitTimer = setTimeout(() => {
      this.introImageWaitTimer = null;
      if (this.phase === "QUESTION_INTRO") {
        void this.activateCurrentQuestion();
      }
    }, Math.max(remainingIntro, INTRO_IMAGE_WAIT_MAX_MS));
  }

  private isAssetReadyForIntro(): boolean {
    const q = this.bank.questions[this.questionIndex];
    if (!q?.image || !("assetId" in q.image) || !q.image.assetId) {
      return true;
    }
    const connected = Object.values(this.players).filter((p) => p.connected);
    if (connected.length === 0) {
      return true;
    }
    const readySet = this.assetReadyByAssetId[q.image.assetId];
    if (!readySet) {
      return false;
    }
    let readyCount = 0;
    for (const p of connected) {
      if (readySet.has(p.playerId)) {
        readyCount += 1;
      }
    }
    return readyCount / connected.length >= INTRO_IMAGE_READY_RATIO;
  }

  private maybeAdvanceFromIntro(): void {
    if (this.phase !== "QUESTION_INTRO" || !this.introMinElapsed) {
      return;
    }
    if (this.isAssetReadyForIntro()) {
      void this.activateCurrentQuestion();
    }
  }

  public async activateCurrentQuestion(): Promise<void> {
    if (this.phase !== "QUESTION_INTRO" || this.disposed) return;
    this.clearRoundTimers();
    const question = this.bank.questions[this.questionIndex];
    if (!question) return;

    const now = this.nowFn();
    const timeLimitSec = this.getQuestionTimeLimitSec(question.id);
    this.phase = "QUESTION_ACTIVE";
    this.questionStartedAtMs = now;
    this.questionEndsAtMs = computeQuestionEndsAtMs(now, timeLimitSec);
    if (!this.answersByQuestionId[question.id]) {
      this.answersByQuestionId[question.id] = {};
    }

    const publicQuestion = this.buildPublicQuestionFor(question);
    await this.persistSnapshot();
    this.emitState();

    this.armRoundTimer(timeLimitSec * 1000 + this.modeSettings.lateGraceMs);

    const connectedIds = Object.values(this.players)
      .filter((p) => p.connected)
      .map((p) => p.playerId);

    await this.transport.broadcastBatched(connectedIds, () => ({
      type: "QUESTION_START",
      hostNowMs: this.nowFn(),
      modeId: this.modeSettings.modeId,
      questionIndex: this.questionIndex,
      totalQuestions: this.bank.questions.length,
      questionStartedAtMs: this.questionStartedAtMs!,
      questionEndsAtMs: this.questionEndsAtMs!,
      publicQuestion,
    }));
  }

  private armRoundTimer(delayMs: number): void {
    if (this.roundTimer !== null) {
      clearTimeout(this.roundTimer);
    }
    this.roundTimer = setTimeout(() => {
      this.roundTimer = null;
      void this.finishActiveQuestion();
    }, Math.max(0, delayMs));
  }

  public async endQuestionEarly(): Promise<void> {
    if (this.phase !== "QUESTION_ACTIVE") return;
    await this.finishActiveQuestion();
  }

  private async finishActiveQuestion(): Promise<void> {
    if (this.phase !== "QUESTION_ACTIVE" || this.disposed) return;
    this.clearRoundTimers();

    const question = this.bank.questions[this.questionIndex];
    if (!question) return;

    if (!this.gradedQuestionIds.has(question.id)) {
      this.gradedQuestionIds.add(question.id);
      const mode = getQuizMode(this.modeSettings.modeId);
      if (!mode) {
        throw new Error(`Unknown modeId: ${this.modeSettings.modeId}`);
      }

      const playerList = Object.values(this.players);
      const startedAtMs = this.questionStartedAtMs ?? this.nowFn();
      const durationMs = this.getQuestionTimeLimitSec(question.id) * 1000;
      const submissions = this.answersByQuestionId[question.id] ?? {};

      const outcomes = mode.scoreRound(
        {
          question,
          questionIndex: this.questionIndex,
          totalQuestions: this.bank.questions.length,
          startedAtMs,
          durationMs,
          lateGraceMs: this.modeSettings.lateGraceMs,
          players: playerList,
          submissionsByPlayerId: submissions,
        },
        this.modeSettings.options,
        this.scoringProfile
      );

      playerList.forEach((player, idx) => {
        const outcome = outcomes[idx];
        if (!outcome) return;
        player.outcomes[question.id] = outcome;
        player.score = outcome.scoreAfter;
        if (outcome.correct) {
          player.correctCount += 1;
          if (outcome.elapsedMs !== null) {
            player.totalCorrectTimeMs += outcome.elapsedMs;
          }
          if (outcome.rank === 1) {
            player.fffWins += 1;
          }
        }
      });

      const updatedPlayers = mode.afterRound(playerList, this.modeSettings.options);
      const nextPlayersMap: Record<string, PlayerRecord> = {};
      for (const p of updatedPlayers) {
        nextPlayersMap[p.playerId] = p;
      }
      this.players = nextPlayersMap;

      this.revealsByQuestionId[question.id] = buildQuestionReveal(question, outcomes);
    }

    this.phase = "QUESTION_REVEAL";
    await this.persistSnapshot();
    this.emitState();

    const reveal = this.revealsByQuestionId[question.id]!;
    const connectedIds = Object.values(this.players)
      .filter((p) => p.connected)
      .map((p) => p.playerId);

    await this.transport.broadcastBatched(connectedIds, (pid) => ({
      type: "QUESTION_END",
      hostNowMs: this.nowFn(),
      questionId: question.id,
      reveal,
      outcome: this.players[pid]?.outcomes[question.id] ?? null,
    }));
  }

  public async showLeaderboard(): Promise<void> {
    if (this.phase !== "QUESTION_REVEAL") return;
    this.phase = "LEADERBOARD";
    await this.persistSnapshot();
    this.emitState();

    const isFinal = this.questionIndex + 1 >= this.bank.questions.length;
    if (!isFinal) {
      void this.preloadAssetForNextQuestion(this.questionIndex + 1);
    }

    const playerList = Object.values(this.players);
    const connectedIds = playerList.filter((p) => p.connected).map((p) => p.playerId);

    await this.transport.broadcastBatched(connectedIds, (pid) => {
      const sync = buildLeaderboardSync(playerList, pid);
      return {
        type: "LEADERBOARD_SYNC",
        hostNowMs: this.nowFn(),
        top: sync.top,
        self: sync.self,
        isFinal,
      };
    });
  }

  public async nextQuestion(): Promise<void> {
    if (this.phase !== "LEADERBOARD") return;
    if (this.questionIndex + 1 < this.bank.questions.length) {
      this.questionIndex += 1;
      await this.enterQuestionIntro();
      return;
    }

    this.phase = "PODIUM";
    const playerList = Object.values(this.players);
    const report = buildSessionReport({
      sessionId: this.sessionId,
      bank: this.bank,
      modeId: this.modeSettings.modeId,
      players: playerList,
      createdAtMs: this.createdAtMs,
      finishedAtMs: this.nowFn(),
      teamConfig: this.teamConfig,
      teams: Object.values(this.teams),
    });
    this.lastReport = report;
    await this.db.saveReport(report);
    await this.persistSnapshot();
    this.emitState();

    const connectedIds = playerList.filter((p) => p.connected).map((p) => p.playerId);
    await this.transport.broadcastBatched(connectedIds, (pid) => {
      const sync = buildLeaderboardSync(playerList, pid);
      return {
        type: "GAME_OVER",
        hostNowMs: this.nowFn(),
        top: sync.top,
        self: sync.self,
      };
    });

    await this.sendReportToConnectedPlayers(report);
  }

  private async sendReportToConnectedPlayers(report: SessionReport): Promise<void> {
    const connectedIds = Object.values(this.players)
      .filter((p) => p.connected)
      .map((p) => p.playerId);

    for (const pid of connectedIds) {
      const playerReport = this.shareFullReport
        ? report
        : buildPlayerScopedReport(report, pid);
      const encoded = btoa(unescape(encodeURIComponent(JSON.stringify(playerReport))));
      const total = Math.max(1, Math.ceil(encoded.length / ASSET_CHUNK_SIZE));
      for (let index = 0; index < total; index++) {
        this.transport.sendToPeer(pid, {
          type: "REPORT_CHUNK",
          sessionId: this.sessionId,
          index,
          total,
          data: encoded.slice(index * ASSET_CHUNK_SIZE, (index + 1) * ASSET_CHUNK_SIZE),
        });
      }
    }
  }

  public async playAgain(): Promise<void> {
    if (this.phase !== "PODIUM") return;
    this.clearRoundTimers();

    // New sessionId; clear scores, answers, outcomes, gradedQuestionIds; keep players & saved report
    this.sessionId = `sess_${generateSecureToken(16).slice(0, 12)}`;
    this.phase = "LOBBY";
    this.questionIndex = 0;
    this.introStartedAtMs = null;
    this.questionStartedAtMs = null;
    this.questionEndsAtMs = null;
    this.answersByQuestionId = {};
    this.gradedQuestionIds.clear();
    this.playerProgress = {};
    this.revealsByQuestionId = {};
    this.orderingShuffles = {};
    this.createdAtMs = this.nowFn();

    for (const player of Object.values(this.players)) {
      player.score = 0;
      player.correctCount = 0;
      player.fffWins = 0;
      player.totalCorrectTimeMs = 0;
      player.joinQuestionIndex = 0;
      player.finishedAtMs = null;
      player.outcomes = {};
    }

    await this.persistSnapshot();
    this.emitState();

    const connectedIds = Object.values(this.players)
      .filter((p) => p.connected)
      .map((p) => p.playerId);
    await this.transport.broadcastBatched(connectedIds, (pid) => ({
      type: "WELCOME_SYNC",
      hostNowMs: this.nowFn(),
      sessionId: this.sessionId,
      modeId: this.modeSettings.modeId,
      phase: "LOBBY",
      questionIndex: 0,
      totalQuestions: this.bank.questions.length,
      questionStartedAtMs: null,
      questionEndsAtMs: null,
      publicQuestion: null,
      alreadyAnswered: false,
      score: 0,
      lastOutcome: null,
      reveal: null,
      leaderboard: null,
    }));
  }

  public dispose(): void {
    this.disposed = true;
    this.clearRoundTimers();
    if (this.teamSyncTimer !== null) {
      clearTimeout(this.teamSyncTimer);
      this.teamSyncTimer = null;
    }
    if (this.snapshotDebounceTimer !== null) {
      clearTimeout(this.snapshotDebounceTimer);
      this.snapshotDebounceTimer = null;
    }
    if (this.emitStateTimer !== null) {
      clearTimeout(this.emitStateTimer);
      this.emitStateTimer = null;
    }
    for (const unsub of this.unsubs) {
      unsub();
    }
    this.unsubs.length = 0;
  }
}
