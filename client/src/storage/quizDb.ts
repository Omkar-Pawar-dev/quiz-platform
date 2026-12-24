import {
  type AllowedImageMimeType,
  type BankScoringOverridesRecord,
  type HostSessionSnapshot,
  type ImageAssetRecord,
  type ModeSettings,
  type QuestionBank,
  type QuestionScoringOverride,
  type ScoringProfile,
  type SessionReport,
  type SubmissionRecord,
  hasDangerousKeys,
  isFiniteNumber,
  isNonEmptyString,
  isPlainObject,
  validateAnswerPayload,
  validateModeSettings,
  validateQuestionBank,
  validateScoringProfile,
} from "@quiz-platform/shared";

export const QUIZ_DB_NAME = "quiz-platform-host-db";
export const QUIZ_DB_VERSION = 2;
export const MAX_IMAGE_DIMENSION = 1280;
export const MAX_IMAGE_BYTES = 200 * 1024;

export interface StoredAnswerRecord extends SubmissionRecord {
  sessionId: string;
}

const STORES = {
  banks: "banks",
  scoringProfiles: "scoringProfiles",
  bankScoringOverrides: "bankScoringOverrides",
  modeSettings: "modeSettings",
  assets: "assets",
  snapshots: "snapshots",
  answers: "answers",
  reports: "reports",
} as const;

export function detectImageMimeFromBytes(bytes: Uint8Array): AllowedImageMimeType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function validateImageAssetRecord(input: unknown): ImageAssetRecord | null {
  if (!isPlainObject(input) || hasDangerousKeys(input)) {
    return null;
  }
  if (
    typeof input.assetId !== "string" ||
    input.assetId.length === 0 ||
    (input.mimeType !== "image/jpeg" &&
      input.mimeType !== "image/png" &&
      input.mimeType !== "image/webp") ||
    typeof input.dataBase64 !== "string" ||
    input.dataBase64.length === 0 ||
    typeof input.width !== "number" ||
    typeof input.height !== "number" ||
    typeof input.byteLength !== "number" ||
    typeof input.createdAtMs !== "number"
  ) {
    return null;
  }
  if (
    input.width <= 0 ||
    input.width > MAX_IMAGE_DIMENSION ||
    input.height <= 0 ||
    input.height > MAX_IMAGE_DIMENSION ||
    input.byteLength <= 0 ||
    input.byteLength > MAX_IMAGE_BYTES
  ) {
    return null;
  }
  try {
    const bytes = base64ToUint8(input.dataBase64);
    if (bytes.byteLength > MAX_IMAGE_BYTES) {
      return null;
    }
    const detected = detectImageMimeFromBytes(bytes);
    if (detected !== input.mimeType) {
      return null;
    }
  } catch {
    return null;
  }
  return {
    assetId: input.assetId,
    mimeType: input.mimeType,
    dataBase64: input.dataBase64,
    width: input.width,
    height: input.height,
    byteLength: input.byteLength,
    createdAtMs: input.createdAtMs,
  };
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted"));
  });
}

export class QuizDb {
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  public constructor(dbName = QUIZ_DB_NAME) {
    this.dbName = dbName;
  }

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) {
      return this.dbPromise;
    }
    if (typeof indexedDB === "undefined") {
      return Promise.reject(new Error("IndexedDB is not available in this environment."));
    }
    this.dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(this.dbName, QUIZ_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORES.banks)) {
          db.createObjectStore(STORES.banks, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.scoringProfiles)) {
          db.createObjectStore(STORES.scoringProfiles, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.bankScoringOverrides)) {
          db.createObjectStore(STORES.bankScoringOverrides, { keyPath: "bankId" });
        }
        if (!db.objectStoreNames.contains(STORES.modeSettings)) {
          db.createObjectStore(STORES.modeSettings, { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains(STORES.assets)) {
          db.createObjectStore(STORES.assets, { keyPath: "assetId" });
        }
        if (!db.objectStoreNames.contains(STORES.snapshots)) {
          db.createObjectStore(STORES.snapshots, { keyPath: "sessionId" });
        }
        if (!db.objectStoreNames.contains(STORES.answers)) {
          const answersStore = db.createObjectStore(STORES.answers, {
            keyPath: ["sessionId", "questionId", "playerId"],
          });
          answersStore.createIndex("bySession", "sessionId", { unique: false });
          answersStore.createIndex("bySessionQuestion", ["sessionId", "questionId"], {
            unique: false,
          });
        }
        if (!db.objectStoreNames.contains(STORES.reports)) {
          db.createObjectStore(STORES.reports, { keyPath: "sessionId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error("Failed to open IndexedDB"));
    });
    return this.dbPromise;
  }

  public async close(): Promise<void> {
    if (!this.dbPromise) {
      return;
    }
    const db = await this.dbPromise;
    db.close();
    this.dbPromise = null;
  }

  public async saveQuestionBank(bank: QuestionBank): Promise<void> {
    const validated = validateQuestionBank(bank, 1);
    if (!validated.valid) {
      throw new Error(`Invalid QuestionBank: ${validated.errors.join("; ")}`);
    }
    const db = await this.open();
    const tx = db.transaction(STORES.banks, "readwrite");
    tx.objectStore(STORES.banks).put(validated.bank);
    await txDone(tx);
  }

  public async getQuestionBank(id: string): Promise<QuestionBank | null> {
    const db = await this.open();
    const tx = db.transaction(STORES.banks, "readonly");
    const raw = await reqToPromise<unknown>(tx.objectStore(STORES.banks).get(id));
    if (!raw) return null;
    const validated = validateQuestionBank(raw, 1);
    return validated.valid ? validated.bank : null;
  }

  public async listQuestionBanks(): Promise<QuestionBank[]> {
    const db = await this.open();
    const tx = db.transaction(STORES.banks, "readonly");
    const all = await reqToPromise<unknown[]>(tx.objectStore(STORES.banks).getAll());
    const valid: QuestionBank[] = [];
    for (const item of all) {
      const res = validateQuestionBank(item, 1);
      if (res.valid) {
        valid.push(res.bank);
      }
    }
    return valid.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  public async deleteQuestionBank(id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORES.banks, "readwrite");
    tx.objectStore(STORES.banks).delete(id);
    await txDone(tx);
  }

  public async saveScoringProfile(profile: ScoringProfile): Promise<void> {
    const validated = validateScoringProfile(profile);
    if (!validated.valid) {
      throw new Error(`Invalid ScoringProfile: ${validated.errors.join("; ")}`);
    }
    const db = await this.open();
    const tx = db.transaction(STORES.scoringProfiles, "readwrite");
    tx.objectStore(STORES.scoringProfiles).put(validated.profile);
    await txDone(tx);
  }

  public async getScoringProfile(id: string): Promise<ScoringProfile | null> {
    const db = await this.open();
    const tx = db.transaction(STORES.scoringProfiles, "readonly");
    const raw = await reqToPromise<unknown>(tx.objectStore(STORES.scoringProfiles).get(id));
    if (!raw) return null;
    const validated = validateScoringProfile(raw);
    return validated.valid ? validated.profile : null;
  }

  public async listScoringProfiles(): Promise<ScoringProfile[]> {
    const db = await this.open();
    const tx = db.transaction(STORES.scoringProfiles, "readonly");
    const all = await reqToPromise<unknown[]>(tx.objectStore(STORES.scoringProfiles).getAll());
    const valid: ScoringProfile[] = [];
    for (const item of all) {
      const res = validateScoringProfile(item);
      if (res.valid) {
        valid.push(res.profile);
      }
    }
    return valid.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  public async deleteScoringProfile(id: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORES.scoringProfiles, "readwrite");
    tx.objectStore(STORES.scoringProfiles).delete(id);
    await txDone(tx);
  }

  public async saveBankScoringOverrides(
    bankId: string,
    overrides: Record<string, QuestionScoringOverride>
  ): Promise<void> {
    if (!isNonEmptyString(bankId, 128) || !isPlainObject(overrides) || hasDangerousKeys(overrides)) {
      throw new Error("Invalid bank scoring overrides.");
    }
    const cleaned: Record<string, QuestionScoringOverride> = {};
    for (const [qId, ov] of Object.entries(overrides)) {
      if (!isNonEmptyString(qId, 128) || !isPlainObject(ov) || hasDangerousKeys(ov)) continue;
      const entry: QuestionScoringOverride = {};
      if (ov.basePoints !== undefined) {
        if (!isFiniteNumber(ov.basePoints) || ov.basePoints < 100 || ov.basePoints > 10000) {
          throw new Error(`Override basePoints for ${qId} must be 100..10000.`);
        }
        entry.basePoints = ov.basePoints;
      }
      if (ov.multiplier !== undefined) {
        if (!isFiniteNumber(ov.multiplier) || ov.multiplier < 0.5 || ov.multiplier > 10) {
          throw new Error(`Override multiplier for ${qId} must be 0.5..10.`);
        }
        entry.multiplier = ov.multiplier;
      }
      if (entry.basePoints !== undefined || entry.multiplier !== undefined) {
        cleaned[qId] = entry;
      }
    }
    const record: BankScoringOverridesRecord = {
      bankId,
      overrides: cleaned,
      updatedAtMs: Date.now(),
    };
    const db = await this.open();
    const tx = db.transaction(STORES.bankScoringOverrides, "readwrite");
    tx.objectStore(STORES.bankScoringOverrides).put(record);
    await txDone(tx);
  }

  public async getBankScoringOverrides(bankId: string): Promise<BankScoringOverridesRecord | null> {
    const db = await this.open();
    const tx = db.transaction(STORES.bankScoringOverrides, "readonly");
    const raw = await reqToPromise<unknown>(tx.objectStore(STORES.bankScoringOverrides).get(bankId));
    if (!raw || !isPlainObject(raw) || hasDangerousKeys(raw)) return null;
    if (typeof raw.bankId !== "string" || !isPlainObject(raw.overrides)) return null;
    return raw as unknown as BankScoringOverridesRecord;
  }

  public async saveModeSettings(settings: ModeSettings<unknown>): Promise<void> {
    const validated = validateModeSettings(settings);
    if (!validated.valid) {
      throw new Error(`Invalid ModeSettings: ${validated.errors.join("; ")}`);
    }
    const db = await this.open();
    const tx = db.transaction(STORES.modeSettings, "readwrite");
    tx.objectStore(STORES.modeSettings).put(validated.settings);
    await txDone(tx);
  }

  public async getModeSettings(id: string): Promise<ModeSettings<unknown> | null> {
    const db = await this.open();
    const tx = db.transaction(STORES.modeSettings, "readonly");
    const raw = await reqToPromise<unknown>(tx.objectStore(STORES.modeSettings).get(id));
    if (!raw) return null;
    const validated = validateModeSettings(raw);
    return validated.valid ? validated.settings : null;
  }

  public async listModeSettings(): Promise<ModeSettings<unknown>[]> {
    const db = await this.open();
    const tx = db.transaction(STORES.modeSettings, "readonly");
    const all = await reqToPromise<unknown[]>(tx.objectStore(STORES.modeSettings).getAll());
    const valid: ModeSettings<unknown>[] = [];
    for (const item of all) {
      const res = validateModeSettings(item);
      if (res.valid) {
        valid.push(res.settings);
      }
    }
    return valid.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  public async saveAsset(asset: ImageAssetRecord): Promise<void> {
    const validated = validateImageAssetRecord(asset);
    if (!validated) {
      throw new Error("Invalid image asset: must be JPEG, PNG, or WebP <= 1280px and <= 200 KB.");
    }
    const db = await this.open();
    const tx = db.transaction(STORES.assets, "readwrite");
    tx.objectStore(STORES.assets).put(validated);
    await txDone(tx);
  }

  public async getAsset(assetId: string): Promise<ImageAssetRecord | null> {
    const db = await this.open();
    const tx = db.transaction(STORES.assets, "readonly");
    const raw = await reqToPromise<unknown>(tx.objectStore(STORES.assets).get(assetId));
    return raw ? validateImageAssetRecord(raw) : null;
  }

  public async saveSnapshot(snapshot: HostSessionSnapshot): Promise<void> {
    if (!isPlainObject(snapshot) || hasDangerousKeys(snapshot)) {
      throw new Error("Invalid HostSessionSnapshot.");
    }
    const db = await this.open();
    const tx = db.transaction(STORES.snapshots, "readwrite");
    // Store snapshot without re-serializing per-answer map on every answer write
    const stripped: HostSessionSnapshot = {
      ...snapshot,
      answersByQuestionId: {},
    };
    tx.objectStore(STORES.snapshots).put(stripped);
    await txDone(tx);
  }

  public async saveAnswer(sessionId: string, submission: SubmissionRecord): Promise<void> {
    const payload = validateAnswerPayload(submission.payload);
    if (!payload) {
      throw new Error("Invalid answer payload.");
    }
    const record: StoredAnswerRecord = {
      sessionId,
      playerId: submission.playerId,
      questionId: submission.questionId,
      payload,
      receivedAtMs: submission.receivedAtMs,
    };
    const db = await this.open();
    const tx = db.transaction(STORES.answers, "readwrite");
    tx.objectStore(STORES.answers).put(record);
    await txDone(tx);
  }

  public async listAnswersForSession(sessionId: string): Promise<StoredAnswerRecord[]> {
    const db = await this.open();
    const tx = db.transaction(STORES.answers, "readonly");
    const idx = tx.objectStore(STORES.answers).index("bySession");
    const rows = await reqToPromise<unknown[]>(idx.getAll(sessionId));
    const valid: StoredAnswerRecord[] = [];
    for (const row of rows) {
      if (!isPlainObject(row) || hasDangerousKeys(row)) continue;
      const payload = validateAnswerPayload(row.payload);
      if (
        payload &&
        typeof row.sessionId === "string" &&
        typeof row.playerId === "string" &&
        typeof row.questionId === "string" &&
        typeof row.receivedAtMs === "number"
      ) {
        valid.push({
          sessionId: row.sessionId,
          playerId: row.playerId,
          questionId: row.questionId,
          payload,
          receivedAtMs: row.receivedAtMs,
        });
      }
    }
    return valid;
  }

  public async clearAnswersForSession(sessionId: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORES.answers, "readwrite");
    const store = tx.objectStore(STORES.answers);
    const idx = store.index("bySession");
    const keys = await reqToPromise<IDBValidKey[]>(idx.getAllKeys(sessionId));
    for (const key of keys) {
      store.delete(key);
    }
    await txDone(tx);
  }

  public async getLatestSnapshot(): Promise<HostSessionSnapshot | null> {
    const db = await this.open();
    const tx = db.transaction(STORES.snapshots, "readonly");
    const all = await reqToPromise<unknown[]>(tx.objectStore(STORES.snapshots).getAll());
    if (all.length === 0) return null;
    const validSnapshots: HostSessionSnapshot[] = [];
    for (const item of all) {
      if (
        isPlainObject(item) &&
        !hasDangerousKeys(item) &&
        typeof item.sessionId === "string" &&
        typeof item.roomCode === "string" &&
        typeof item.hostToken === "string" &&
        typeof item.updatedAtMs === "number"
      ) {
        validSnapshots.push(item as unknown as HostSessionSnapshot);
      }
    }
    if (validSnapshots.length === 0) return null;
    validSnapshots.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    const latest = validSnapshots[0]!;
    const answers = await this.listAnswersForSession(latest.sessionId);
    const answersByQuestionId: Record<string, Record<string, SubmissionRecord>> = {};
    for (const ans of answers) {
      let byPlayer = answersByQuestionId[ans.questionId];
      if (!byPlayer) {
        byPlayer = {};
        answersByQuestionId[ans.questionId] = byPlayer;
      }
      byPlayer[ans.playerId] = {
        playerId: ans.playerId,
        questionId: ans.questionId,
        payload: ans.payload,
        receivedAtMs: ans.receivedAtMs,
      };
    }
    return {
      ...latest,
      answersByQuestionId,
    };
  }

  public async deleteSnapshot(sessionId: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(STORES.snapshots, "readwrite");
    tx.objectStore(STORES.snapshots).delete(sessionId);
    await txDone(tx);
  }

  public async saveReport(report: SessionReport): Promise<void> {
    if (!isPlainObject(report) || hasDangerousKeys(report) || typeof report.sessionId !== "string") {
      throw new Error("Invalid SessionReport.");
    }
    const db = await this.open();
    const tx = db.transaction(STORES.reports, "readwrite");
    tx.objectStore(STORES.reports).put(report);
    await txDone(tx);
  }

  public async listReports(): Promise<SessionReport[]> {
    const db = await this.open();
    const tx = db.transaction(STORES.reports, "readonly");
    const all = await reqToPromise<unknown[]>(tx.objectStore(STORES.reports).getAll());
    const valid = all.filter(
      (r): r is SessionReport =>
        isPlainObject(r) && !hasDangerousKeys(r) && typeof r.sessionId === "string"
    );
    return valid.sort((a, b) => b.finishedAtMs - a.finishedAtMs);
  }
}

export async function processImageUpload(file: File): Promise<ImageAssetRecord> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const detectedMime = detectImageMimeFromBytes(buf);
  if (!detectedMime) {
    throw new Error("Unsupported image format. Upload JPEG, PNG, or WebP only (SVG is rejected).");
  }

  const blob = new Blob([buf], { type: detectedMime });
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Failed to decode image."));
      el.src = objectUrl;
    });

    let targetW = img.naturalWidth || img.width;
    let targetH = img.naturalHeight || img.height;
    if (targetW <= 0 || targetH <= 0) {
      throw new Error("Invalid image dimensions.");
    }

    if (targetW <= MAX_IMAGE_DIMENSION && targetH <= MAX_IMAGE_DIMENSION && buf.byteLength <= MAX_IMAGE_BYTES) {
      return {
        assetId: `asset_${crypto.randomUUID()}`,
        mimeType: detectedMime,
        dataBase64: uint8ToBase64(buf),
        width: targetW,
        height: targetH,
        byteLength: buf.byteLength,
        createdAtMs: Date.now(),
      };
    }

    const scale = Math.min(1, MAX_IMAGE_DIMENSION / targetW, MAX_IMAGE_DIMENSION / targetH);
    targetW = Math.max(1, Math.round(targetW * scale));
    targetH = Math.max(1, Math.round(targetH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable.");
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    let outMime: AllowedImageMimeType = detectedMime === "image/png" ? "image/png" : "image/jpeg";
    let outBytes: Uint8Array | null = null;
    for (const quality of [0.85, 0.7, 0.55, 0.4]) {
      const candidateMime: AllowedImageMimeType = quality < 0.85 ? "image/jpeg" : outMime;
      const outBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, candidateMime, quality)
      );
      if (!outBlob) continue;
      const arr = new Uint8Array(await outBlob.arrayBuffer());
      if (arr.byteLength <= MAX_IMAGE_BYTES) {
        outMime = candidateMime;
        outBytes = arr;
        break;
      }
    }

    if (!outBytes) {
      throw new Error("Image exceeds 200 KB even after resizing.");
    }

    return {
      assetId: `asset_${crypto.randomUUID()}`,
      mimeType: outMime,
      dataBase64: uint8ToBase64(outBytes),
      width: targetW,
      height: targetH,
      byteLength: outBytes.byteLength,
      createdAtMs: Date.now(),
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
