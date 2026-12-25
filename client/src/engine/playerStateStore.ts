import {
  type AllowedImageMimeType,
  type AnswerAckCode,
  type AnswerPayload,
  type AssetRef,
  type DataChannelMessage,
  type GamePhase,
  type GradedQuestionOutcome,
  type LeaderboardEntry,
  type PublicQuestion,
  type QuestionReveal,
  type QuestionType,
  type SessionReport,
  type TeamConfig,
  type TeamSummary,
  computeRemainingMs,
  hasDangerousKeys,
  isPlainObject,
} from "@quiz-platform/shared";
import { base64ToUint8, detectImageMimeFromBytes } from "../storage/quizDb.js";

export interface IntroView {
  questionIndex: number;
  totalQuestions: number;
  prompt: string;
  questionType: QuestionType;
  basePoints: number;
  multiplier: number;
  timeLimitSec: number;
  image?: AssetRef;
  imageAlt?: string;
}

export interface PlayerStateSnapshot {
  sessionId: string | null;
  modeId: string | null;
  phase: GamePhase;
  questionIndex: number;
  totalQuestions: number;
  questionStartedAtMs: number | null;
  questionEndsAtMs: number | null;
  intro: IntroView | null;
  publicQuestion: PublicQuestion | null;
  pendingQuestionId: string | null;
  locked: boolean;
  lastAck: { questionId: string; accepted: boolean; code: AnswerAckCode } | null;
  score: number;
  lastOutcome: GradedQuestionOutcome | null;
  reveal: QuestionReveal | null;
  leaderboardTop: LeaderboardEntry[];
  leaderboardSelf: LeaderboardEntry | null;
  isFinalLeaderboard: boolean;
  raceFinished: boolean;
  teamConfig: TeamConfig | null;
  teams: TeamSummary[];
  selfTeamId: string | null;
  teamError: string | null;
  assetUrls: Record<string, string>;
  report: SessionReport | null;
}

interface ChunkAccumulator {
  mimeType?: AllowedImageMimeType;
  total: number;
  parts: Array<string | undefined>;
  receivedCount: number;
}

export class PlayerStateStore {
  private state: PlayerStateSnapshot = {
    sessionId: null,
    modeId: null,
    phase: "LOBBY",
    questionIndex: 0,
    totalQuestions: 0,
    questionStartedAtMs: null,
    questionEndsAtMs: null,
    intro: null,
    publicQuestion: null,
    pendingQuestionId: null,
    locked: false,
    lastAck: null,
    score: 0,
    lastOutcome: null,
    reveal: null,
    leaderboardTop: [],
    leaderboardSelf: null,
    isFinalLeaderboard: false,
    raceFinished: false,
    teamConfig: null,
    teams: [],
    selfTeamId: null,
    teamError: null,
    assetUrls: {},
    report: null,
  };

  private readonly assetChunks = new Map<string, ChunkAccumulator>();
  private readonly reportChunks = new Map<string, ChunkAccumulator>();
  private readonly listeners = new Set<(state: PlayerStateSnapshot) => void>();
  private readonly assetReadyCallbacks = new Set<(assetId: string) => void>();

  public getState(): PlayerStateSnapshot {
    return this.state;
  }

  public onChange(listener: (state: PlayerStateSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  public onAssetReady(cb: (assetId: string) => void): () => void {
    this.assetReadyCallbacks.add(cb);
    return () => this.assetReadyCallbacks.delete(cb);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  public getRemainingMs(clockOffsetMs: number | null, nowMs = Date.now()): number {
    const hostNowEstimate = nowMs + (clockOffsetMs ?? 0);
    return computeRemainingMs(this.state.questionEndsAtMs, hostNowEstimate);
  }

  public markSubmitting(questionId: string, _payload: AnswerPayload): void {
    if (this.state.locked) return;
    this.state = {
      ...this.state,
      pendingQuestionId: questionId,
      locked: true,
      lastAck: null,
    };
    this.emit();
  }

  public handleMessage(msg: DataChannelMessage): void {
    switch (msg.type) {
      case "WELCOME_SYNC": {
        const currentQId = msg.publicQuestion?.id ?? null;
        const raceFinished = msg.phase === "RACE_ACTIVE" ? Boolean(msg.raceFinished) : false;
        const shouldStayLocked =
          (msg.phase === "QUESTION_ACTIVE" && msg.alreadyAnswered && currentQId !== null) ||
          (msg.phase === "RACE_ACTIVE" && raceFinished);
        this.state = {
          ...this.state,
          sessionId: msg.sessionId,
          modeId: msg.modeId,
          phase: msg.phase,
          questionIndex: msg.questionIndex,
          totalQuestions: msg.totalQuestions,
          questionStartedAtMs: msg.questionStartedAtMs,
          questionEndsAtMs: msg.questionEndsAtMs,
          publicQuestion: msg.publicQuestion,
          pendingQuestionId: null,
          locked: shouldStayLocked,
          lastAck: shouldStayLocked && currentQId
            ? { questionId: currentQId, accepted: true, code: "ACCEPTED" }
            : null,
          score: msg.score,
          lastOutcome: msg.lastOutcome,
          reveal: msg.reveal,
          leaderboardTop: msg.leaderboard?.top ?? this.state.leaderboardTop,
          leaderboardSelf: msg.leaderboard?.self ?? this.state.leaderboardSelf,
          isFinalLeaderboard: msg.phase === "PODIUM",
          raceFinished,
        };
        this.emit();
        break;
      }

      case "QUESTION_INTRO_MSG": {
        this.state = {
          ...this.state,
          phase: "QUESTION_INTRO",
          questionIndex: msg.questionIndex,
          totalQuestions: msg.totalQuestions,
          questionStartedAtMs: null,
          questionEndsAtMs: null,
          publicQuestion: null,
          pendingQuestionId: null,
          locked: false,
          lastAck: null,
          lastOutcome: null,
          reveal: null,
          intro: {
            questionIndex: msg.questionIndex,
            totalQuestions: msg.totalQuestions,
            prompt: msg.prompt,
            questionType: msg.questionType,
            basePoints: msg.basePoints,
            multiplier: msg.multiplier,
            timeLimitSec: msg.timeLimitSec,
            image: msg.image,
            imageAlt: msg.imageAlt,
          },
        };
        this.emit();
        break;
      }

      case "QUESTION_START": {
        const sameQuestion = this.state.publicQuestion?.id === msg.publicQuestion.id;
        const isRace = msg.modeId === "race";
        this.state = {
          ...this.state,
          modeId: msg.modeId,
          phase: isRace ? "RACE_ACTIVE" : "QUESTION_ACTIVE",
          questionIndex: msg.questionIndex,
          totalQuestions: msg.totalQuestions,
          questionStartedAtMs: msg.questionStartedAtMs,
          questionEndsAtMs: msg.questionEndsAtMs,
          publicQuestion: msg.publicQuestion,
          pendingQuestionId: sameQuestion ? this.state.pendingQuestionId : null,
          locked: sameQuestion ? this.state.locked : false,
          lastAck: sameQuestion ? this.state.lastAck : null,
          lastOutcome: null,
          reveal: null,
          raceFinished: false,
        };
        this.emit();
        break;
      }

      case "ANSWER_ACK": {
        if (this.state.phase === "RACE_ACTIVE" && msg.accepted) {
          if (msg.raceFinished) {
            this.state = {
              ...this.state,
              publicQuestion: null,
              pendingQuestionId: null,
              locked: true,
              raceFinished: true,
              lastAck: {
                questionId: msg.questionId,
                accepted: msg.accepted,
                code: msg.code,
              },
            };
          } else if (msg.nextPublicQuestion) {
            this.state = {
              ...this.state,
              questionIndex: msg.nextQuestionIndex ?? this.state.questionIndex + 1,
              publicQuestion: msg.nextPublicQuestion,
              pendingQuestionId: null,
              locked: false,
              raceFinished: false,
              lastAck: {
                questionId: msg.questionId,
                accepted: msg.accepted,
                code: msg.code,
              },
            };
          } else {
            this.state = {
              ...this.state,
              pendingQuestionId: null,
              locked: true,
              lastAck: {
                questionId: msg.questionId,
                accepted: msg.accepted,
                code: msg.code,
              },
            };
          }
          this.emit();
          break;
        }
        const keepLocked = msg.accepted || msg.code === "DUPLICATE" || msg.code === "QUESTION_CLOSED";
        this.state = {
          ...this.state,
          pendingQuestionId: null,
          locked: keepLocked,
          lastAck: {
            questionId: msg.questionId,
            accepted: msg.accepted,
            code: msg.code,
          },
        };
        this.emit();
        break;
      }

      case "QUESTION_END": {
        this.state = {
          ...this.state,
          phase: "QUESTION_REVEAL",
          locked: true,
          reveal: msg.reveal,
          lastOutcome: msg.outcome,
          score: msg.outcome ? msg.outcome.scoreAfter : this.state.score,
        };
        this.emit();
        break;
      }

      case "LEADERBOARD_SYNC": {
        this.state = {
          ...this.state,
          phase: "LEADERBOARD",
          leaderboardTop: msg.top,
          leaderboardSelf: msg.self,
          isFinalLeaderboard: msg.isFinal,
        };
        this.emit();
        break;
      }

      case "GAME_OVER": {
        this.state = {
          ...this.state,
          phase: "PODIUM",
          leaderboardTop: msg.top,
          leaderboardSelf: msg.self,
          isFinalLeaderboard: true,
        };
        this.emit();
        break;
      }

      case "TEAM_SYNC": {
        this.state = {
          ...this.state,
          teamConfig: msg.teamConfig,
          teams: msg.teams,
          selfTeamId: msg.selfTeamId,
          teamError: null,
        };
        this.emit();
        break;
      }

      case "TEAM_ERROR": {
        this.state = {
          ...this.state,
          teamError: msg.message,
        };
        this.emit();
        break;
      }

      case "ASSET_CHUNK": {
        this.handleAssetChunk(msg);
        break;
      }

      case "REPORT_CHUNK": {
        this.handleReportChunk(msg);
        break;
      }

      default:
        break;
    }
  }

  private handleAssetChunk(msg: Extract<DataChannelMessage, { type: "ASSET_CHUNK" }>): void {
    if (this.state.assetUrls[msg.assetId]) {
      return;
    }
    let acc = this.assetChunks.get(msg.assetId);
    if (!acc || acc.total !== msg.total || acc.mimeType !== msg.mimeType) {
      acc = {
        mimeType: msg.mimeType,
        total: msg.total,
        parts: new Array<string | undefined>(msg.total),
        receivedCount: 0,
      };
      this.assetChunks.set(msg.assetId, acc);
    }
    if (acc.parts[msg.index] === undefined) {
      acc.parts[msg.index] = msg.data;
      acc.receivedCount += 1;
    }
    if (acc.receivedCount === acc.total) {
      const joined = acc.parts.join("");
      this.assetChunks.delete(msg.assetId);
      try {
        const bytes = base64ToUint8(joined);
        const detected = detectImageMimeFromBytes(bytes);
        if (!detected || detected !== msg.mimeType) {
          return;
        }
        const blob = new Blob([bytes.buffer as ArrayBuffer], { type: detected });
        const url =
          typeof URL.createObjectURL === "function"
            ? URL.createObjectURL(blob)
            : `data:${detected};base64,${joined}`;
        this.state = {
          ...this.state,
          assetUrls: {
            ...this.state.assetUrls,
            [msg.assetId]: url,
          },
        };
        this.emit();
        for (const cb of this.assetReadyCallbacks) {
          cb(msg.assetId);
        }
      } catch {
        // Ignore corrupt chunk payload
      }
    }
  }

  private handleReportChunk(msg: Extract<DataChannelMessage, { type: "REPORT_CHUNK" }>): void {
    let acc = this.reportChunks.get(msg.sessionId);
    if (!acc || acc.total !== msg.total) {
      acc = {
        total: msg.total,
        parts: new Array<string | undefined>(msg.total),
        receivedCount: 0,
      };
      this.reportChunks.set(msg.sessionId, acc);
    }
    if (acc.parts[msg.index] === undefined) {
      acc.parts[msg.index] = msg.data;
      acc.receivedCount += 1;
    }
    if (acc.receivedCount === acc.total) {
      const joined = acc.parts.join("");
      this.reportChunks.delete(msg.sessionId);
      try {
        const jsonStr = decodeURIComponent(escape(atob(joined)));
        const parsed: unknown = JSON.parse(jsonStr);
        if (
          isPlainObject(parsed) &&
          !hasDangerousKeys(parsed) &&
          typeof parsed.sessionId === "string" &&
          Array.isArray(parsed.contestants) &&
          Array.isArray(parsed.questionSummaries)
        ) {
          this.state = {
            ...this.state,
            report: parsed as unknown as SessionReport,
          };
          this.emit();
        }
      } catch {
        // Ignore corrupt report chunks
      }
    }
  }

  public dispose(): void {
    for (const url of Object.values(this.state.assetUrls)) {
      if (url.startsWith("blob:") && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(url);
      }
    }
    this.listeners.clear();
    this.assetReadyCallbacks.clear();
  }
}
