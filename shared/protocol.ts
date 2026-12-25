import type {
  AllowedImageMimeType,
  AnswerPayload,
  AssetRef,
  GamePhase,
  GradedQuestionOutcome,
  LeaderboardEntry,
  PublicQuestion,
  QuestionReveal,
  QuestionType,
  TeamConfig,
  TeamRecord,
} from "./types.js";

export const MAX_PLAYERS = 250;
export const MAX_PENDING_SETUPS = 10;
export const MAX_MESSAGE_BYTES = 32 * 1024;
export const BUFFERED_AMOUNT_PAUSE_BYTES = 1_048_576;
export const DATA_CHANNEL_LABEL = "quiz-v1";
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;
export const HOST_GRACE_MS = 5 * 60 * 1000;
export const WS_HEARTBEAT_INTERVAL_MS = 15_000;
export const WS_HEARTBEAT_TIMEOUT_MS = 45_000;

export const MAX_TEXT_ANSWER_LEN = 200;
export const MAX_PROMPT_LEN = 1000;
export const MAX_EXPLANATION_LEN = 2000;
export const MAX_ID_LEN = 128;
export const MAX_TOKEN_LEN = 256;
export const MAX_SDP_LEN = 24_000;
export const MAX_ICE_LEN = 8_000;
export const MAX_BASE64_CHUNK_LEN = 24_000;

const DANGEROUS_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const ROOM_CODE_SET = new Set(ROOM_CODE_ALPHABET.split(""));
const ALLOWED_IMAGE_MIME_SET = new Set<string>(["image/jpeg", "image/png", "image/webp"]);
const GAME_PHASE_SET = new Set<string>([
  "LOBBY",
  "QUESTION_INTRO",
  "QUESTION_ACTIVE",
  "QUESTION_REVEAL",
  "LEADERBOARD",
  "RACE_ACTIVE",
  "PODIUM",
]);
const QUESTION_TYPE_SET = new Set<string>([
  "MULTIPLE_CHOICE",
  "IMAGE_BASED",
  "TRUE_FALSE",
  "FILL_IN_THE_BLANK",
  "ORDERING",
  "NUMERIC",
]);
const ANSWER_ACK_CODE_SET = new Set<string>([
  "ACCEPTED",
  "DUPLICATE",
  "QUESTION_CLOSED",
  "INVALID_PAYLOAD",
]);
const SIGNALING_ERROR_CODE_SET = new Set<string>([
  "ROOM_NOT_FOUND",
  "ROOM_EXPIRED",
  "INVALID_TOKEN",
  "ROOM_FULL",
  "NICKNAME_TAKEN",
  "RATE_LIMITED",
  "BAD_REQUEST",
]);

export type SignalingErrorCode =
  | "ROOM_NOT_FOUND"
  | "ROOM_EXPIRED"
  | "INVALID_TOKEN"
  | "ROOM_FULL"
  | "NICKNAME_TAKEN"
  | "RATE_LIMITED"
  | "BAD_REQUEST";

export interface IceCandidatePayload {
  candidate: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export type SignalingMessage =
  | { type: "CREATE_ROOM"; hostToken: string; preferredRoomCode?: string }
  | { type: "ROOM_CREATED"; roomCode: string; hostToken: string; expiresAtMs: number }
  | { type: "RECLAIM_ROOM"; roomCode: string; hostToken: string }
  | {
      type: "ROOM_RECLAIMED";
      roomCode: string;
      activePlayerIds: string[];
      graceExpiresAtMs: number;
    }
  | {
      type: "JOIN_ROOM";
      roomCode: string;
      playerId: string;
      resumeToken: string;
      nickname: string;
    }
  | { type: "JOIN_ACCEPTED"; roomCode: string; playerId: string }
  | {
      type: "PEER_JOINED";
      roomCode: string;
      playerId: string;
      resumeToken: string;
      nickname: string;
    }
  | { type: "HOST_DISCONNECTED"; roomCode: string; graceExpiresAtMs: number }
  | { type: "HOST_RECONNECTED"; roomCode: string }
  | { type: "SDP_OFFER"; roomCode: string; targetPlayerId: string; sdp: string }
  | { type: "SDP_ANSWER"; roomCode: string; playerId: string; sdp: string }
  | {
      type: "ICE_CANDIDATE";
      roomCode: string;
      senderRole: "host" | "player";
      playerId: string;
      candidate: IceCandidatePayload | null;
    }
  | { type: "ROOM_ERROR"; code: SignalingErrorCode; message: string };

export type AnswerAckCode =
  | "ACCEPTED"
  | "DUPLICATE"
  | "QUESTION_CLOSED"
  | "INVALID_PAYLOAD";

export interface LeaderboardSyncPayload {
  top: LeaderboardEntry[];
  self: LeaderboardEntry | null;
}

export type DataChannelMessage =
  | { type: "PLAYER_HELLO"; clientSentAtMs: number }
  | {
      type: "WELCOME_SYNC";
      hostNowMs: number;
      sessionId: string;
      modeId: string;
      phase: GamePhase;
      questionIndex: number;
      totalQuestions: number;
      questionStartedAtMs: number | null;
      questionEndsAtMs: number | null;
      publicQuestion: PublicQuestion | null;
      alreadyAnswered: boolean;
      score: number;
      lastOutcome: GradedQuestionOutcome | null;
      reveal: QuestionReveal | null;
      leaderboard: LeaderboardSyncPayload | null;
      raceFinished?: boolean;
    }
  | {
      type: "QUESTION_INTRO_MSG";
      hostNowMs: number;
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
  | {
      type: "QUESTION_START";
      hostNowMs: number;
      modeId: string;
      questionIndex: number;
      totalQuestions: number;
      questionStartedAtMs: number;
      questionEndsAtMs: number;
      publicQuestion: PublicQuestion;
    }
  | {
      type: "SUBMIT_ANSWER";
      questionId: string;
      payload: AnswerPayload;
      clientSentAtMs: number;
    }
  | {
      type: "ANSWER_ACK";
      questionId: string;
      accepted: boolean;
      code: AnswerAckCode;
      nextQuestionIndex?: number;
      nextPublicQuestion?: PublicQuestion | null;
      raceFinished?: boolean;
    }
  | {
      type: "QUESTION_END";
      hostNowMs: number;
      questionId: string;
      reveal: QuestionReveal;
      outcome: GradedQuestionOutcome | null;
    }
  | {
      type: "LEADERBOARD_SYNC";
      hostNowMs: number;
      top: LeaderboardEntry[];
      self: LeaderboardEntry | null;
      isFinal: boolean;
    }
  | {
      type: "GAME_OVER";
      hostNowMs: number;
      top: LeaderboardEntry[];
      self: LeaderboardEntry | null;
    }
  | {
      type: "ASSET_CHUNK";
      assetId: string;
      mimeType: AllowedImageMimeType;
      index: number;
      total: number;
      data: string;
    }
  | { type: "ASSET_READY"; assetId: string }
  | {
      type: "REPORT_CHUNK";
      sessionId: string;
      index: number;
      total: number;
      data: string;
    }
  | { type: "CREATE_TEAM"; name: string }
  | { type: "JOIN_TEAM"; teamId: string }
  | { type: "LEAVE_TEAM" }
  | {
      type: "TEAM_SYNC";
      teamConfig: TeamConfig;
      teams: TeamRecord[];
      selfTeamId: string | null;
    }
  | { type: "TEAM_ERROR"; message: string }
  | { type: "PING"; clientSentAtMs: number }
  | { type: "PONG"; clientSentAtMs: number; hostNowMs: number };

const textEncoder = new TextEncoder();

export function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value) as object | null;
  return proto === Object.prototype || proto === null;
}

/**
 * Checks recursively whether any object in the parsed tree contains
 * prototype-pollution keys as own properties.
 */
export function hasDangerousKeys(value: unknown, depth = 0): boolean {
  if (depth > 32 || value === null || typeof value !== "object") {
    return false;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasDangerousKeys(item, depth + 1)) {
        return true;
      }
    }
    return false;
  }
  for (const key of Object.getOwnPropertyNames(value)) {
    if (DANGEROUS_KEYS.has(key)) {
      return true;
    }
    const child = (value as Record<string, unknown>)[key];
    if (hasDangerousKeys(child, depth + 1)) {
      return true;
    }
  }
  return false;
}

export function safeJsonParse(raw: string, maxBytes = MAX_MESSAGE_BYTES): unknown | null {
  if (typeof raw !== "string" || raw.length === 0 || utf8ByteLength(raw) > maxBytes) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (hasDangerousKeys(parsed)) {
    return null;
  }
  return parsed;
}

export function serializeBoundedMessage(
  msg: SignalingMessage | DataChannelMessage,
  maxBytes = MAX_MESSAGE_BYTES
): string {
  const json = JSON.stringify(msg);
  if (utf8ByteLength(json) > maxBytes) {
    throw new Error(`Message exceeds maximum size of ${maxBytes} bytes`);
  }
  return json;
}

export function isNonEmptyString(val: unknown, maxLen: number): val is string {
  return typeof val === "string" && val.length > 0 && val.length <= maxLen;
}

export function isBoundedString(val: unknown, maxLen: number): val is string {
  return typeof val === "string" && val.length <= maxLen;
}

export function isFiniteNumber(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val);
}

export function isNonNegativeInt(val: unknown): val is number {
  return typeof val === "number" && Number.isInteger(val) && val >= 0;
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidRoomCode(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length !== ROOM_CODE_LENGTH) {
    return false;
  }
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (!ch || !ROOM_CODE_SET.has(ch)) {
      return false;
    }
  }
  return true;
}

export function generateRoomCode(): string {
  const alphabetLen = ROOM_CODE_ALPHABET.length;
  const maxUnbiased = Math.floor(256 / alphabetLen) * alphabetLen;
  const buf = new Uint8Array(16);
  let code = "";
  while (code.length < ROOM_CODE_LENGTH) {
    crypto.getRandomValues(buf);
    for (let i = 0; i < buf.length && code.length < ROOM_CODE_LENGTH; i++) {
      const byte = buf[i];
      if (byte !== undefined && byte < maxUnbiased) {
        const ch = ROOM_CODE_ALPHABET[byte % alphabetLen];
        if (ch) {
          code += ch;
        }
      }
    }
  }
  return code;
}

export function generateSecureToken(byteLength = 16): string {
  const size = Math.max(16, byteLength);
  const bytes = new Uint8Array(size);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (const b of bytes) {
    hex += b.toString(16).padStart(2, "0");
  }
  return hex;
}

/**
 * Constant-time string comparison for fixed-format secret tokens.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i++) {
    const codeA = i < a.length ? a.charCodeAt(i) : 0;
    const codeB = i < b.length ? b.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
}

/**
 * Normalizes a nickname using Unicode NFC, strips ASCII control characters,
 * trims outer whitespace, and enforces length 1..20.
 */
export function sanitizeNickname(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const nfc = raw.normalize("NFC");
  let cleaned = "";
  for (let i = 0; i < nfc.length; i++) {
    const code = nfc.charCodeAt(i);
    if ((code >= 0x00 && code <= 0x1f) || code === 0x7f) {
      continue;
    }
    cleaned += nfc[i];
  }
  const trimmed = cleaned.trim();
  if (trimmed.length < 1 || trimmed.length > 20) {
    return null;
  }
  return trimmed;
}

export function isValidHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) {
    return false;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function validateAssetRef(input: unknown): AssetRef | null {
  if (!isPlainObject(input)) {
    return null;
  }
  if ("url" in input && input.url !== undefined) {
    if ("assetId" in input && input.assetId !== undefined) {
      return null;
    }
    if (!isValidHttpsUrl(input.url)) {
      return null;
    }
    return { url: input.url };
  }
  if ("assetId" in input && isNonEmptyString(input.assetId, MAX_ID_LEN)) {
    return { assetId: input.assetId };
  }
  return null;
}

export function validateAnswerPayload(input: unknown): AnswerPayload | null {
  if (!isPlainObject(input) || !isNonEmptyString(input.kind, 40)) {
    return null;
  }
  switch (input.kind) {
    case "MULTIPLE_CHOICE":
    case "IMAGE_BASED": {
      if (!isNonEmptyString(input.optionId, MAX_ID_LEN)) {
        return null;
      }
      return { kind: input.kind, optionId: input.optionId };
    }
    case "TRUE_FALSE": {
      if (typeof input.value !== "boolean") {
        return null;
      }
      return { kind: "TRUE_FALSE", value: input.value };
    }
    case "FILL_IN_THE_BLANK": {
      if (!isBoundedString(input.text, MAX_TEXT_ANSWER_LEN)) {
        return null;
      }
      return { kind: "FILL_IN_THE_BLANK", text: input.text };
    }
    case "ORDERING": {
      if (!Array.isArray(input.orderedIds) || input.orderedIds.length < 2 || input.orderedIds.length > 6) {
        return null;
      }
      const out: string[] = [];
      for (const id of input.orderedIds) {
        if (!isNonEmptyString(id, MAX_ID_LEN)) {
          return null;
        }
        out.push(id);
      }
      return { kind: "ORDERING", orderedIds: out };
    }
    case "NUMERIC": {
      if (!isFiniteNumber(input.value)) {
        return null;
      }
      return { kind: "NUMERIC", value: input.value };
    }
    default:
      return null;
  }
}

function validateIceCandidate(input: unknown): IceCandidatePayload | null | undefined {
  if (input === null) {
    return null;
  }
  if (!isPlainObject(input)) {
    return undefined;
  }
  if (!isBoundedString(input.candidate, MAX_ICE_LEN)) {
    return undefined;
  }
  if (input.sdpMid !== undefined && input.sdpMid !== null && !isBoundedString(input.sdpMid, 128)) {
    return undefined;
  }
  if (
    input.sdpMLineIndex !== undefined &&
    input.sdpMLineIndex !== null &&
    !isNonNegativeInt(input.sdpMLineIndex)
  ) {
    return undefined;
  }
  if (
    input.usernameFragment !== undefined &&
    input.usernameFragment !== null &&
    !isBoundedString(input.usernameFragment, 256)
  ) {
    return undefined;
  }
  return {
    candidate: input.candidate,
    sdpMid: input.sdpMid,
    sdpMLineIndex: input.sdpMLineIndex,
    usernameFragment: input.usernameFragment,
  };
}

export function validateSignalingMessage(input: unknown): SignalingMessage | null {
  if (!isPlainObject(input) || !isNonEmptyString(input.type, 40) || hasDangerousKeys(input)) {
    return null;
  }
  switch (input.type) {
    case "CREATE_ROOM": {
      if (!isNonEmptyString(input.hostToken, MAX_TOKEN_LEN) || input.hostToken.length < 16) {
        return null;
      }
      if (input.preferredRoomCode !== undefined) {
        if (!isValidRoomCode(input.preferredRoomCode)) {
          return null;
        }
        return {
          type: "CREATE_ROOM",
          hostToken: input.hostToken,
          preferredRoomCode: input.preferredRoomCode,
        };
      }
      return { type: "CREATE_ROOM", hostToken: input.hostToken };
    }
    case "ROOM_CREATED": {
      if (
        !isValidRoomCode(input.roomCode) ||
        !isNonEmptyString(input.hostToken, MAX_TOKEN_LEN) ||
        !isFiniteNumber(input.expiresAtMs)
      ) {
        return null;
      }
      return {
        type: "ROOM_CREATED",
        roomCode: input.roomCode,
        hostToken: input.hostToken,
        expiresAtMs: input.expiresAtMs,
      };
    }
    case "RECLAIM_ROOM": {
      if (
        !isValidRoomCode(input.roomCode) ||
        !isNonEmptyString(input.hostToken, MAX_TOKEN_LEN) ||
        input.hostToken.length < 16
      ) {
        return null;
      }
      return { type: "RECLAIM_ROOM", roomCode: input.roomCode, hostToken: input.hostToken };
    }
    case "ROOM_RECLAIMED": {
      if (
        !isValidRoomCode(input.roomCode) ||
        !Array.isArray(input.activePlayerIds) ||
        input.activePlayerIds.length > MAX_PLAYERS ||
        !isFiniteNumber(input.graceExpiresAtMs)
      ) {
        return null;
      }
      const activePlayerIds: string[] = [];
      for (const id of input.activePlayerIds) {
        if (!isNonEmptyString(id, MAX_ID_LEN)) {
          return null;
        }
        activePlayerIds.push(id);
      }
      return {
        type: "ROOM_RECLAIMED",
        roomCode: input.roomCode,
        activePlayerIds,
        graceExpiresAtMs: input.graceExpiresAtMs,
      };
    }
    case "JOIN_ROOM": {
      if (
        !isValidRoomCode(input.roomCode) ||
        !isNonEmptyString(input.playerId, MAX_ID_LEN) ||
        !isNonEmptyString(input.resumeToken, MAX_TOKEN_LEN) ||
        input.resumeToken.length < 16
      ) {
        return null;
      }
      const nickname = sanitizeNickname(input.nickname);
      if (!nickname) {
        return null;
      }
      return {
        type: "JOIN_ROOM",
        roomCode: input.roomCode,
        playerId: input.playerId,
        resumeToken: input.resumeToken,
        nickname,
      };
    }
    case "JOIN_ACCEPTED": {
      if (!isValidRoomCode(input.roomCode) || !isNonEmptyString(input.playerId, MAX_ID_LEN)) {
        return null;
      }
      return { type: "JOIN_ACCEPTED", roomCode: input.roomCode, playerId: input.playerId };
    }
    case "PEER_JOINED": {
      if (
        !isValidRoomCode(input.roomCode) ||
        !isNonEmptyString(input.playerId, MAX_ID_LEN) ||
        !isNonEmptyString(input.resumeToken, MAX_TOKEN_LEN)
      ) {
        return null;
      }
      const nickname = sanitizeNickname(input.nickname);
      if (!nickname) {
        return null;
      }
      return {
        type: "PEER_JOINED",
        roomCode: input.roomCode,
        playerId: input.playerId,
        resumeToken: input.resumeToken,
        nickname,
      };
    }
    case "HOST_DISCONNECTED": {
      if (!isValidRoomCode(input.roomCode) || !isFiniteNumber(input.graceExpiresAtMs)) {
        return null;
      }
      return {
        type: "HOST_DISCONNECTED",
        roomCode: input.roomCode,
        graceExpiresAtMs: input.graceExpiresAtMs,
      };
    }
    case "HOST_RECONNECTED": {
      if (!isValidRoomCode(input.roomCode)) {
        return null;
      }
      return { type: "HOST_RECONNECTED", roomCode: input.roomCode };
    }
    case "SDP_OFFER": {
      if (
        !isValidRoomCode(input.roomCode) ||
        !isNonEmptyString(input.targetPlayerId, MAX_ID_LEN) ||
        !isNonEmptyString(input.sdp, MAX_SDP_LEN)
      ) {
        return null;
      }
      return {
        type: "SDP_OFFER",
        roomCode: input.roomCode,
        targetPlayerId: input.targetPlayerId,
        sdp: input.sdp,
      };
    }
    case "SDP_ANSWER": {
      if (
        !isValidRoomCode(input.roomCode) ||
        !isNonEmptyString(input.playerId, MAX_ID_LEN) ||
        !isNonEmptyString(input.sdp, MAX_SDP_LEN)
      ) {
        return null;
      }
      return {
        type: "SDP_ANSWER",
        roomCode: input.roomCode,
        playerId: input.playerId,
        sdp: input.sdp,
      };
    }
    case "ICE_CANDIDATE": {
      if (
        !isValidRoomCode(input.roomCode) ||
        (input.senderRole !== "host" && input.senderRole !== "player") ||
        !isNonEmptyString(input.playerId, MAX_ID_LEN)
      ) {
        return null;
      }
      const candidate = validateIceCandidate(input.candidate);
      if (candidate === undefined) {
        return null;
      }
      return {
        type: "ICE_CANDIDATE",
        roomCode: input.roomCode,
        senderRole: input.senderRole,
        playerId: input.playerId,
        candidate,
      };
    }
    case "ROOM_ERROR": {
      if (
        typeof input.code !== "string" ||
        !SIGNALING_ERROR_CODE_SET.has(input.code) ||
        !isBoundedString(input.message, 500)
      ) {
        return null;
      }
      return {
        type: "ROOM_ERROR",
        code: input.code as SignalingErrorCode,
        message: input.message,
      };
    }
    default:
      return null;
  }
}

export function parseSignalingMessage(raw: string): SignalingMessage | null {
  const parsed = safeJsonParse(raw, MAX_MESSAGE_BYTES);
  if (parsed === null) {
    return null;
  }
  return validateSignalingMessage(parsed);
}

function validatePublicQuestion(input: unknown): PublicQuestion | null {
  if (!isPlainObject(input)) {
    return null;
  }
  if (
    !isNonEmptyString(input.id, MAX_ID_LEN) ||
    typeof input.type !== "string" ||
    !QUESTION_TYPE_SET.has(input.type) ||
    !isNonEmptyString(input.prompt, MAX_PROMPT_LEN)
  ) {
    return null;
  }
  let image: AssetRef | undefined;
  if (input.image !== undefined) {
    const validatedImage = validateAssetRef(input.image);
    if (!validatedImage) {
      return null;
    }
    image = validatedImage;
  }
  let imageAlt: string | undefined;
  if (input.imageAlt !== undefined) {
    if (!isBoundedString(input.imageAlt, 300)) {
      return null;
    }
    imageAlt = input.imageAlt;
  }
  switch (input.type) {
    case "MULTIPLE_CHOICE":
    case "IMAGE_BASED": {
      if (input.type === "IMAGE_BASED" && !image) {
        return null;
      }
      if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 6) {
        return null;
      }
      const options: { id: string; text: string }[] = [];
      for (const opt of input.options) {
        if (!isPlainObject(opt) || !isNonEmptyString(opt.id, MAX_ID_LEN) || !isNonEmptyString(opt.text, MAX_TEXT_ANSWER_LEN)) {
          return null;
        }
        options.push({ id: opt.id, text: opt.text });
      }
      return input.type === "IMAGE_BASED"
        ? { id: input.id, type: "IMAGE_BASED", prompt: input.prompt, image: image!, imageAlt, options }
        : { id: input.id, type: "MULTIPLE_CHOICE", prompt: input.prompt, image, imageAlt, options };
    }
    case "TRUE_FALSE": {
      if (!isNonEmptyString(input.trueLabel, 100) || !isNonEmptyString(input.falseLabel, 100)) {
        return null;
      }
      return {
        id: input.id,
        type: "TRUE_FALSE",
        prompt: input.prompt,
        image,
        imageAlt,
        trueLabel: input.trueLabel,
        falseLabel: input.falseLabel,
      };
    }
    case "FILL_IN_THE_BLANK": {
      if (input.placeholder !== undefined && !isBoundedString(input.placeholder, 100)) {
        return null;
      }
      return {
        id: input.id,
        type: "FILL_IN_THE_BLANK",
        prompt: input.prompt,
        image,
        imageAlt,
        placeholder: input.placeholder,
      };
    }
    case "ORDERING": {
      if (!Array.isArray(input.items) || input.items.length < 2 || input.items.length > 6) {
        return null;
      }
      const items: { id: string; label: string }[] = [];
      for (const item of input.items) {
        if (!isPlainObject(item) || !isNonEmptyString(item.id, MAX_ID_LEN) || !isNonEmptyString(item.label, MAX_TEXT_ANSWER_LEN)) {
          return null;
        }
        items.push({ id: item.id, label: item.label });
      }
      return { id: input.id, type: "ORDERING", prompt: input.prompt, image, imageAlt, items };
    }
    case "NUMERIC": {
      if (input.unit !== undefined && !isBoundedString(input.unit, 50)) {
        return null;
      }
      return {
        id: input.id,
        type: "NUMERIC",
        prompt: input.prompt,
        image,
        imageAlt,
        unit: input.unit,
      };
    }
    default:
      return null;
  }
}

function validateLeaderboardEntry(input: unknown): LeaderboardEntry | null {
  if (!isPlainObject(input)) {
    return null;
  }
  if (
    !isNonNegativeInt(input.rank) ||
    !isNonEmptyString(input.playerId, MAX_ID_LEN) ||
    !isNonEmptyString(input.nickname, 20) ||
    !isFiniteNumber(input.score) ||
    !isNonNegativeInt(input.correctCount) ||
    !isNonNegativeInt(input.fffWins) ||
    !isFiniteNumber(input.totalCorrectTimeMs) ||
    typeof input.connected !== "boolean"
  ) {
    return null;
  }
  return {
    rank: input.rank,
    playerId: input.playerId,
    nickname: input.nickname,
    score: input.score,
    correctCount: input.correctCount,
    fffWins: input.fffWins,
    totalCorrectTimeMs: input.totalCorrectTimeMs,
    connected: input.connected,
  };
}

function validateLeaderboardArray(input: unknown): LeaderboardEntry[] | null {
  if (!Array.isArray(input) || input.length > 20) {
    return null;
  }
  const out: LeaderboardEntry[] = [];
  for (const item of input) {
    const entry = validateLeaderboardEntry(item);
    if (!entry) {
      return null;
    }
    out.push(entry);
  }
  return out;
}

function validateGradedOutcome(input: unknown): GradedQuestionOutcome | null {
  if (!isPlainObject(input)) {
    return null;
  }
  if (
    !isNonEmptyString(input.questionId, MAX_ID_LEN) ||
    (input.status !== "ANSWERED" && input.status !== "UNANSWERED" && input.status !== "NOT_JOINED") ||
    typeof input.correct !== "boolean" ||
    !isFiniteNumber(input.basePoints) ||
    !isFiniteNumber(input.timePoints) ||
    !isFiniteNumber(input.multiplier) ||
    !isFiniteNumber(input.bonus) ||
    !isFiniteNumber(input.pointsAwarded) ||
    !isFiniteNumber(input.scoreAfter)
  ) {
    return null;
  }
  let payload: AnswerPayload | null = null;
  if (input.payload !== null) {
    payload = validateAnswerPayload(input.payload);
    if (!payload) {
      return null;
    }
  }
  if (input.elapsedMs !== null && !isFiniteNumber(input.elapsedMs)) {
    return null;
  }
  if (input.rank !== null && !isNonNegativeInt(input.rank)) {
    return null;
  }
  return {
    questionId: input.questionId,
    status: input.status,
    payload,
    correct: input.correct,
    elapsedMs: input.elapsedMs,
    rank: input.rank,
    basePoints: input.basePoints,
    timePoints: input.timePoints,
    multiplier: input.multiplier,
    bonus: input.bonus,
    pointsAwarded: input.pointsAwarded,
    scoreAfter: input.scoreAfter,
  };
}

function validateQuestionReveal(input: unknown): QuestionReveal | null {
  if (!isPlainObject(input)) {
    return null;
  }
  if (
    !isNonEmptyString(input.questionId, MAX_ID_LEN) ||
    typeof input.type !== "string" ||
    !QUESTION_TYPE_SET.has(input.type) ||
    !isNonNegativeInt(input.totalResponses) ||
    !isNonNegativeInt(input.correctCount) ||
    !isPlainObject(input.distribution)
  ) {
    return null;
  }
  const distribution: Record<string, number> = {};
  for (const [k, v] of Object.entries(input.distribution)) {
    if (!isNonEmptyString(k, MAX_TEXT_ANSWER_LEN) || !isNonNegativeInt(v)) {
      return null;
    }
    distribution[k] = v;
  }
  if (input.explanation !== undefined && !isBoundedString(input.explanation, MAX_EXPLANATION_LEN)) {
    return null;
  }
  if (input.correctOptionId !== undefined && !isNonEmptyString(input.correctOptionId, MAX_ID_LEN)) {
    return null;
  }
  if (input.correctValue !== undefined && typeof input.correctValue !== "boolean") {
    return null;
  }
  if (input.acceptedAnswers !== undefined) {
    if (!Array.isArray(input.acceptedAnswers) || input.acceptedAnswers.length > 50) {
      return null;
    }
    for (const ans of input.acceptedAnswers) {
      if (!isNonEmptyString(ans, MAX_TEXT_ANSWER_LEN)) {
        return null;
      }
    }
  }
  if (input.correctOrderIds !== undefined) {
    if (!Array.isArray(input.correctOrderIds) || input.correctOrderIds.length > 6) {
      return null;
    }
    for (const id of input.correctOrderIds) {
      if (!isNonEmptyString(id, MAX_ID_LEN)) {
        return null;
      }
    }
  }
  if (input.targetValue !== undefined && !isFiniteNumber(input.targetValue)) {
    return null;
  }
  if (input.tolerance !== undefined && !isFiniteNumber(input.tolerance)) {
    return null;
  }
  return {
    questionId: input.questionId,
    type: input.type as QuestionType,
    explanation: input.explanation,
    correctOptionId: input.correctOptionId,
    correctValue: input.correctValue,
    acceptedAnswers: input.acceptedAnswers as string[] | undefined,
    correctOrderIds: input.correctOrderIds as string[] | undefined,
    targetValue: input.targetValue,
    tolerance: input.tolerance,
    totalResponses: input.totalResponses,
    correctCount: input.correctCount,
    distribution,
  };
}

export function sanitizeTeamName(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const normalized = raw.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  const collapsed = normalized.replace(/\s+/g, " ");
  if (collapsed.length < 1 || collapsed.length > 24) {
    return null;
  }
  return collapsed;
}

function validateTeamConfig(input: unknown): TeamConfig | null {
  if (!isPlainObject(input) || hasDangerousKeys(input)) {
    return null;
  }
  if (
    typeof input.enabled !== "boolean" ||
    !isNonNegativeInt(input.maxTeamSize) ||
    input.maxTeamSize < 2 ||
    input.maxTeamSize > 20 ||
    typeof input.allowSolo !== "boolean"
  ) {
    return null;
  }
  return {
    enabled: input.enabled,
    maxTeamSize: input.maxTeamSize,
    allowSolo: input.allowSolo,
  };
}

function validateTeamRecord(input: unknown): TeamRecord | null {
  if (!isPlainObject(input) || hasDangerousKeys(input)) {
    return null;
  }
  if (
    !isNonEmptyString(input.teamId, MAX_ID_LEN) ||
    !isNonEmptyString(input.name, 40) ||
    !Array.isArray(input.memberIds) ||
    input.memberIds.length > 20
  ) {
    return null;
  }
  const memberIds: string[] = [];
  for (const id of input.memberIds) {
    if (!isNonEmptyString(id, MAX_ID_LEN)) {
      return null;
    }
    memberIds.push(id);
  }
  return {
    teamId: input.teamId,
    name: input.name,
    memberIds,
  };
}

export function validateDataChannelMessage(input: unknown): DataChannelMessage | null {
  if (!isPlainObject(input) || !isNonEmptyString(input.type, 40) || hasDangerousKeys(input)) {
    return null;
  }
  switch (input.type) {
    case "PLAYER_HELLO": {
      if (!isFiniteNumber(input.clientSentAtMs)) {
        return null;
      }
      return { type: "PLAYER_HELLO", clientSentAtMs: input.clientSentAtMs };
    }
    case "WELCOME_SYNC": {
      if (
        !isFiniteNumber(input.hostNowMs) ||
        !isNonEmptyString(input.sessionId, MAX_ID_LEN) ||
        !isNonEmptyString(input.modeId, 64) ||
        typeof input.phase !== "string" ||
        !GAME_PHASE_SET.has(input.phase) ||
        !isNonNegativeInt(input.questionIndex) ||
        !isNonNegativeInt(input.totalQuestions) ||
        typeof input.alreadyAnswered !== "boolean" ||
        !isFiniteNumber(input.score)
      ) {
        return null;
      }
      if (input.questionStartedAtMs !== null && !isFiniteNumber(input.questionStartedAtMs)) {
        return null;
      }
      if (input.questionEndsAtMs !== null && !isFiniteNumber(input.questionEndsAtMs)) {
        return null;
      }
      const publicQuestion =
        input.publicQuestion === null ? null : validatePublicQuestion(input.publicQuestion);
      if (input.publicQuestion !== null && !publicQuestion) {
        return null;
      }
      const lastOutcome =
        input.lastOutcome === null ? null : validateGradedOutcome(input.lastOutcome);
      if (input.lastOutcome !== null && !lastOutcome) {
        return null;
      }
      const reveal = input.reveal === null ? null : validateQuestionReveal(input.reveal);
      if (input.reveal !== null && !reveal) {
        return null;
      }
      let leaderboard: LeaderboardSyncPayload | null = null;
      if (input.leaderboard !== null) {
        if (!isPlainObject(input.leaderboard)) {
          return null;
        }
        const top = validateLeaderboardArray(input.leaderboard.top);
        const self =
          input.leaderboard.self === null ? null : validateLeaderboardEntry(input.leaderboard.self);
        if (!top || (input.leaderboard.self !== null && !self)) {
          return null;
        }
        leaderboard = { top, self };
      }
      if (input.raceFinished !== undefined && typeof input.raceFinished !== "boolean") {
        return null;
      }
      return {
        type: "WELCOME_SYNC",
        hostNowMs: input.hostNowMs,
        sessionId: input.sessionId,
        modeId: input.modeId,
        phase: input.phase as GamePhase,
        questionIndex: input.questionIndex,
        totalQuestions: input.totalQuestions,
        questionStartedAtMs: input.questionStartedAtMs,
        questionEndsAtMs: input.questionEndsAtMs,
        publicQuestion,
        alreadyAnswered: input.alreadyAnswered,
        score: input.score,
        lastOutcome,
        reveal,
        leaderboard,
        ...(input.raceFinished !== undefined ? { raceFinished: input.raceFinished } : {}),
      };
    }
    case "QUESTION_INTRO_MSG": {
      if (
        !isFiniteNumber(input.hostNowMs) ||
        !isNonNegativeInt(input.questionIndex) ||
        !isNonNegativeInt(input.totalQuestions) ||
        !isNonEmptyString(input.prompt, MAX_PROMPT_LEN) ||
        typeof input.questionType !== "string" ||
        !QUESTION_TYPE_SET.has(input.questionType) ||
        !isFiniteNumber(input.basePoints) ||
        !isFiniteNumber(input.multiplier) ||
        !isFiniteNumber(input.timeLimitSec)
      ) {
        return null;
      }
      let image: AssetRef | undefined;
      if (input.image !== undefined) {
        const validated = validateAssetRef(input.image);
        if (!validated) {
          return null;
        }
        image = validated;
      }
      if (input.imageAlt !== undefined && !isBoundedString(input.imageAlt, 300)) {
        return null;
      }
      return {
        type: "QUESTION_INTRO_MSG",
        hostNowMs: input.hostNowMs,
        questionIndex: input.questionIndex,
        totalQuestions: input.totalQuestions,
        prompt: input.prompt,
        questionType: input.questionType as QuestionType,
        basePoints: input.basePoints,
        multiplier: input.multiplier,
        timeLimitSec: input.timeLimitSec,
        image,
        imageAlt: input.imageAlt,
      };
    }
    case "QUESTION_START": {
      if (
        !isFiniteNumber(input.hostNowMs) ||
        !isNonEmptyString(input.modeId, 64) ||
        !isNonNegativeInt(input.questionIndex) ||
        !isNonNegativeInt(input.totalQuestions) ||
        !isFiniteNumber(input.questionStartedAtMs) ||
        !isFiniteNumber(input.questionEndsAtMs)
      ) {
        return null;
      }
      const publicQuestion = validatePublicQuestion(input.publicQuestion);
      if (!publicQuestion) {
        return null;
      }
      return {
        type: "QUESTION_START",
        hostNowMs: input.hostNowMs,
        modeId: input.modeId,
        questionIndex: input.questionIndex,
        totalQuestions: input.totalQuestions,
        questionStartedAtMs: input.questionStartedAtMs,
        questionEndsAtMs: input.questionEndsAtMs,
        publicQuestion,
      };
    }
    case "SUBMIT_ANSWER": {
      // Security: reject identity-spoof fields if present on a player-originated frame
      if ("playerId" in input || "hostToken" in input || "resumeToken" in input) {
        return null;
      }
      if (!isNonEmptyString(input.questionId, MAX_ID_LEN) || !isFiniteNumber(input.clientSentAtMs)) {
        return null;
      }
      const payload = validateAnswerPayload(input.payload);
      if (!payload) {
        return null;
      }
      return {
        type: "SUBMIT_ANSWER",
        questionId: input.questionId,
        payload,
        clientSentAtMs: input.clientSentAtMs,
      };
    }
    case "ANSWER_ACK": {
      if (
        !isNonEmptyString(input.questionId, MAX_ID_LEN) ||
        typeof input.accepted !== "boolean" ||
        typeof input.code !== "string" ||
        !ANSWER_ACK_CODE_SET.has(input.code)
      ) {
        return null;
      }
      if (input.nextQuestionIndex !== undefined && !isNonNegativeInt(input.nextQuestionIndex)) {
        return null;
      }
      let nextPublicQuestion: PublicQuestion | null | undefined;
      if (input.nextPublicQuestion !== undefined) {
        if (input.nextPublicQuestion === null) {
          nextPublicQuestion = null;
        } else {
          const validated = validatePublicQuestion(input.nextPublicQuestion);
          if (!validated) {
            return null;
          }
          nextPublicQuestion = validated;
        }
      }
      if (input.raceFinished !== undefined && typeof input.raceFinished !== "boolean") {
        return null;
      }
      return {
        type: "ANSWER_ACK",
        questionId: input.questionId,
        accepted: input.accepted,
        code: input.code as AnswerAckCode,
        ...(input.nextQuestionIndex !== undefined ? { nextQuestionIndex: input.nextQuestionIndex } : {}),
        ...(nextPublicQuestion !== undefined ? { nextPublicQuestion } : {}),
        ...(input.raceFinished !== undefined ? { raceFinished: input.raceFinished } : {}),
      };
    }
    case "QUESTION_END": {
      if (!isFiniteNumber(input.hostNowMs) || !isNonEmptyString(input.questionId, MAX_ID_LEN)) {
        return null;
      }
      const reveal = validateQuestionReveal(input.reveal);
      if (!reveal) {
        return null;
      }
      const outcome = input.outcome === null ? null : validateGradedOutcome(input.outcome);
      if (input.outcome !== null && !outcome) {
        return null;
      }
      return {
        type: "QUESTION_END",
        hostNowMs: input.hostNowMs,
        questionId: input.questionId,
        reveal,
        outcome,
      };
    }
    case "LEADERBOARD_SYNC": {
      if (!isFiniteNumber(input.hostNowMs) || typeof input.isFinal !== "boolean") {
        return null;
      }
      const top = validateLeaderboardArray(input.top);
      const self = input.self === null ? null : validateLeaderboardEntry(input.self);
      if (!top || (input.self !== null && !self)) {
        return null;
      }
      return {
        type: "LEADERBOARD_SYNC",
        hostNowMs: input.hostNowMs,
        top,
        self,
        isFinal: input.isFinal,
      };
    }
    case "CREATE_TEAM": {
      if ("playerId" in input || "hostToken" in input || "resumeToken" in input) {
        return null;
      }
      const name = sanitizeTeamName(input.name);
      if (!name) {
        return null;
      }
      return { type: "CREATE_TEAM", name };
    }
    case "JOIN_TEAM": {
      if ("playerId" in input || "hostToken" in input || "resumeToken" in input) {
        return null;
      }
      if (!isNonEmptyString(input.teamId, MAX_ID_LEN)) {
        return null;
      }
      return { type: "JOIN_TEAM", teamId: input.teamId };
    }
    case "LEAVE_TEAM": {
      if ("playerId" in input || "hostToken" in input || "resumeToken" in input) {
        return null;
      }
      return { type: "LEAVE_TEAM" };
    }
    case "TEAM_SYNC": {
      const teamConfig = validateTeamConfig(input.teamConfig);
      if (!teamConfig || !Array.isArray(input.teams) || input.teams.length > MAX_PLAYERS) {
        return null;
      }
      const teams: TeamRecord[] = [];
      for (const t of input.teams) {
        const validated = validateTeamRecord(t);
        if (!validated) return null;
        teams.push(validated);
      }
      if (input.selfTeamId !== null && !isNonEmptyString(input.selfTeamId, MAX_ID_LEN)) {
        return null;
      }
      return {
        type: "TEAM_SYNC",
        teamConfig,
        teams,
        selfTeamId: input.selfTeamId,
      };
    }
    case "TEAM_ERROR": {
      if (!isNonEmptyString(input.message, 200)) {
        return null;
      }
      return { type: "TEAM_ERROR", message: input.message };
    }
    case "GAME_OVER": {
      if (!isFiniteNumber(input.hostNowMs)) {
        return null;
      }
      const top = validateLeaderboardArray(input.top);
      const self = input.self === null ? null : validateLeaderboardEntry(input.self);
      if (!top || (input.self !== null && !self)) {
        return null;
      }
      return {
        type: "GAME_OVER",
        hostNowMs: input.hostNowMs,
        top,
        self,
      };
    }
    case "ASSET_CHUNK": {
      if (
        !isNonEmptyString(input.assetId, MAX_ID_LEN) ||
        typeof input.mimeType !== "string" ||
        !ALLOWED_IMAGE_MIME_SET.has(input.mimeType) ||
        !isNonNegativeInt(input.index) ||
        !isNonNegativeInt(input.total) ||
        input.total < 1 ||
        input.total > 64 ||
        input.index >= input.total ||
        !isNonEmptyString(input.data, MAX_BASE64_CHUNK_LEN)
      ) {
        return null;
      }
      return {
        type: "ASSET_CHUNK",
        assetId: input.assetId,
        mimeType: input.mimeType as AllowedImageMimeType,
        index: input.index,
        total: input.total,
        data: input.data,
      };
    }
    case "ASSET_READY": {
      if ("playerId" in input || !isNonEmptyString(input.assetId, MAX_ID_LEN)) {
        return null;
      }
      return { type: "ASSET_READY", assetId: input.assetId };
    }
    case "REPORT_CHUNK": {
      if (
        !isNonEmptyString(input.sessionId, MAX_ID_LEN) ||
        !isNonNegativeInt(input.index) ||
        !isNonNegativeInt(input.total) ||
        input.total < 1 ||
        input.total > 256 ||
        input.index >= input.total ||
        !isNonEmptyString(input.data, MAX_BASE64_CHUNK_LEN)
      ) {
        return null;
      }
      return {
        type: "REPORT_CHUNK",
        sessionId: input.sessionId,
        index: input.index,
        total: input.total,
        data: input.data,
      };
    }
    case "PING": {
      if ("playerId" in input || !isFiniteNumber(input.clientSentAtMs)) {
        return null;
      }
      return { type: "PING", clientSentAtMs: input.clientSentAtMs };
    }
    case "PONG": {
      if (!isFiniteNumber(input.clientSentAtMs) || !isFiniteNumber(input.hostNowMs)) {
        return null;
      }
      return {
        type: "PONG",
        clientSentAtMs: input.clientSentAtMs,
        hostNowMs: input.hostNowMs,
      };
    }
    default:
      return null;
  }
}

export function parseDataChannelMessage(raw: string): DataChannelMessage | null {
  const parsed = safeJsonParse(raw, MAX_MESSAGE_BYTES);
  if (parsed === null) {
    return null;
  }
  return validateDataChannelMessage(parsed);
}
