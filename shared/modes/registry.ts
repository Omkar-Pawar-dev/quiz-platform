import {
  MAX_ID_LEN,
  hasDangerousKeys,
  isFiniteNumber,
  isNonEmptyString,
  isPlainObject,
} from "../protocol.js";
import { SCHEMA_VERSION, type ClassicModeOptions, type ModeSettings, type RaceModeOptions } from "../types.js";
import { CLASSIC_MODE_PRESETS, classicMode } from "./classic.js";
import { RACE_TOTAL_TIME_DEFAULT_SEC, raceMode } from "./race.js";
import type { QuizMode } from "./types.js";

const MODE_REGISTRY: Record<string, QuizMode<unknown>> = {
  [classicMode.id]: classicMode as QuizMode<unknown>,
  [raceMode.id]: raceMode as QuizMode<unknown>,
};

export function getQuizMode(modeId: string): QuizMode<unknown> | null {
  if (!Object.prototype.hasOwnProperty.call(MODE_REGISTRY, modeId)) {
    return null;
  }
  return MODE_REGISTRY[modeId] ?? null;
}

export function listQuizModes(): QuizMode<unknown>[] {
  return Object.values(MODE_REGISTRY);
}

export function createDefaultModeSettings(
  id = "default-mode",
  nowMs = Date.now()
): ModeSettings<ClassicModeOptions> {
  return {
    id,
    schemaVersion: SCHEMA_VERSION,
    name: "Classic 30s",
    modeId: classicMode.id,
    timeLimitSec: 30,
    perQuestionTimeLimitSec: {},
    introMs: 3000,
    lateGraceMs: 500,
    options: { ...classicMode.defaultSettings },
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };
}

export function createDefaultRaceModeSettings(
  id = "race-3m",
  nowMs = Date.now()
): ModeSettings<RaceModeOptions> {
  return {
    id,
    schemaVersion: SCHEMA_VERSION,
    name: "Race 3 min",
    modeId: raceMode.id,
    timeLimitSec: RACE_TOTAL_TIME_DEFAULT_SEC,
    perQuestionTimeLimitSec: {},
    introMs: 0,
    lateGraceMs: 500,
    options: { totalTimeLimitSec: RACE_TOTAL_TIME_DEFAULT_SEC },
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };
}

export function createPresetModeSettings(
  nowMs = Date.now()
): ModeSettings<ClassicModeOptions>[] {
  return CLASSIC_MODE_PRESETS.map((preset) => ({
    ...createDefaultModeSettings(preset.id, nowMs),
    name: preset.label,
    timeLimitSec: preset.timeLimitSec,
    options: { ...classicMode.defaultSettings },
  }));
}

export function validateModeSettings(
  input: unknown
): { valid: true; settings: ModeSettings<unknown> } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(input) || hasDangerousKeys(input)) {
    return { valid: false, errors: ["ModeSettings must be a plain object."] };
  }
  if (input.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${SCHEMA_VERSION}.`);
  }
  if (!isNonEmptyString(input.id, MAX_ID_LEN)) {
    errors.push("Mode settings id is required.");
  }
  if (!isNonEmptyString(input.name, 100)) {
    errors.push("Mode settings name is required.");
  }
  const mode = typeof input.modeId === "string" ? getQuizMode(input.modeId) : null;
  if (!mode) {
    errors.push("Unknown modeId.");
  }
  const isRace = mode?.id === raceMode.id;
  if (isRace) {
    if (!isFiniteNumber(input.timeLimitSec) || input.timeLimitSec < 10 || input.timeLimitSec > 3600) {
      errors.push("timeLimitSec must be between 10 and 3600 for race mode.");
    }
  } else if (!isFiniteNumber(input.timeLimitSec) || input.timeLimitSec < 5 || input.timeLimitSec > 300) {
    errors.push("timeLimitSec must be between 5 and 300.");
  }
  const perQuestionTimeLimitSec: Record<string, number> = {};
  if (input.perQuestionTimeLimitSec !== undefined) {
    if (!isPlainObject(input.perQuestionTimeLimitSec)) {
      errors.push("perQuestionTimeLimitSec must be an object.");
    } else {
      for (const [qId, sec] of Object.entries(input.perQuestionTimeLimitSec)) {
        if (!isNonEmptyString(qId, MAX_ID_LEN) || !isFiniteNumber(sec) || sec < 5 || sec > 300) {
          errors.push(`Time override for ${qId} must be between 5 and 300 seconds.`);
        } else {
          perQuestionTimeLimitSec[qId] = sec;
        }
      }
    }
  }
  if (!isFiniteNumber(input.introMs) || input.introMs < 0 || input.introMs > 30_000) {
    errors.push("introMs must be between 0 and 30000.");
  }
  if (!isFiniteNumber(input.lateGraceMs) || input.lateGraceMs < 0 || input.lateGraceMs > 10_000) {
    errors.push("lateGraceMs must be between 0 and 10000.");
  }
  let validatedOptions: unknown = null;
  if (mode) {
    validatedOptions = mode.validateSettings(input.options ?? {});
    if (validatedOptions === null) {
      errors.push(`Invalid options for mode ${mode.id}.`);
    }
  }
  if (!isFiniteNumber(input.createdAtMs) || !isFiniteNumber(input.updatedAtMs)) {
    errors.push("createdAtMs and updatedAtMs must be finite numbers.");
  }
  let scopedBankId: string | undefined;
  if (input.scopedBankId !== undefined) {
    if (!isNonEmptyString(input.scopedBankId, MAX_ID_LEN)) {
      errors.push("scopedBankId must be a non-empty string.");
    } else {
      scopedBankId = input.scopedBankId;
    }
  }
  if (errors.length > 0 || !mode) {
    return { valid: false, errors };
  }
  return {
    valid: true,
    settings: {
      id: input.id as string,
      schemaVersion: SCHEMA_VERSION,
      name: input.name as string,
      modeId: mode.id,
      timeLimitSec: input.timeLimitSec as number,
      perQuestionTimeLimitSec,
      introMs: input.introMs as number,
      lateGraceMs: input.lateGraceMs as number,
      options: validatedOptions,
      ...(scopedBankId !== undefined ? { scopedBankId } : {}),
      createdAtMs: input.createdAtMs as number,
      updatedAtMs: input.updatedAtMs as number,
    },
  };
}

function serializeModeRuleSignature(settings: ModeSettings<unknown>): string {
  const mode = getQuizMode(settings.modeId);
  const validatedOptions = mode ? mode.validateSettings(settings.options ?? {}) : settings.options;
  return JSON.stringify({
    modeId: settings.modeId,
    timeLimitSec: settings.timeLimitSec,
    introMs: settings.introMs,
    lateGraceMs: settings.lateGraceMs,
    options: validatedOptions,
  });
}

export function findDuplicateGlobalModeSettings(
  candidate: ModeSettings<unknown>,
  settingsList: ModeSettings<unknown>[],
  excludeId?: string
): ModeSettings<unknown> | null {
  const sig = serializeModeRuleSignature(candidate);
  for (const item of settingsList) {
    if (item.scopedBankId) continue;
    if (excludeId && item.id === excludeId) continue;
    if (serializeModeRuleSignature(item) === sig) {
      return item;
    }
  }
  return null;
}
