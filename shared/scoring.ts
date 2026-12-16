import {
  MAX_EXPLANATION_LEN,
  MAX_ID_LEN,
  MAX_PROMPT_LEN,
  MAX_TEXT_ANSWER_LEN,
  generateSecureToken,
  hasDangerousKeys,
  isBoundedString,
  isFiniteNumber,
  isNonEmptyString,
  isPlainObject,
  validateAssetRef,
} from "./protocol.js";
import { clampElapsedMs } from "./timerSync.js";
import {
  SCHEMA_VERSION,
  type AnswerPayload,
  type AssetRef,
  type GradedQuestionOutcome,
  type LeaderboardEntry,
  type OrderingItem,
  type PlayerRecord,
  type PublicQuestion,
  type Question,
  type QuestionBank,
  type QuestionOption,
  type QuestionReveal,
  type RoundInput,
  type ScoringProfile,
  type SubmissionRecord,
} from "./types.js";

export function createDefaultScoringProfile(id = "default-scoring", nowMs = Date.now()): ScoringProfile {
  return {
    id,
    schemaVersion: SCHEMA_VERSION,
    name: "Standard Scoring",
    basePoints: 1000,
    multiplier: 1,
    baseWeight: 0.5,
    timeWeight: 0.5,
    fffBonusPoints: [250, 150, 100],
    overrides: {},
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };
}

export function normalizeAnswerText(
  raw: string,
  opts: {
    caseSensitive: boolean;
    trimWhitespace: boolean;
    collapseInternalWhitespace: boolean;
  }
): string {
  let text = raw.normalize("NFC");
  if (opts.trimWhitespace) {
    text = text.trim();
  }
  if (opts.collapseInternalWhitespace) {
    text = text.replace(/\s+/g, " ");
  }
  if (!opts.caseSensitive) {
    text = text.toLowerCase();
  }
  return text;
}

export function validateQuestion(
  input: unknown
): { valid: true; question: Question } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(input) || hasDangerousKeys(input)) {
    return { valid: false, errors: ["Question must be a plain object without restricted keys."] };
  }
  if (!isNonEmptyString(input.id, MAX_ID_LEN)) {
    errors.push("Question id is required.");
  }
  if (!isNonEmptyString(input.prompt, MAX_PROMPT_LEN)) {
    errors.push("Question prompt is required (1–1000 characters).");
  }
  let image: AssetRef | undefined;
  if (input.image !== undefined) {
    const validated = validateAssetRef(input.image);
    if (!validated) {
      errors.push("Question image must be an https:// URL or a valid assetId.");
    } else {
      image = validated;
    }
  }
  let imageAlt: string | undefined;
  if (input.imageAlt !== undefined) {
    if (!isBoundedString(input.imageAlt, 300)) {
      errors.push("imageAlt must be at most 300 characters.");
    } else {
      imageAlt = input.imageAlt;
    }
  }
  let explanation: string | undefined;
  if (input.explanation !== undefined) {
    if (!isBoundedString(input.explanation, MAX_EXPLANATION_LEN)) {
      errors.push("explanation must be at most 2000 characters.");
    } else {
      explanation = input.explanation;
    }
  }

  switch (input.type) {
    case "MULTIPLE_CHOICE":
    case "IMAGE_BASED": {
      if (input.type === "IMAGE_BASED" && !image) {
        errors.push("IMAGE_BASED question requires an image.");
      }
      if (!Array.isArray(input.options) || input.options.length < 2 || input.options.length > 6) {
        errors.push("Options must contain 2 to 6 entries.");
      } else {
        const optionIds = new Set<string>();
        const options: QuestionOption[] = [];
        for (let i = 0; i < input.options.length; i++) {
          const opt = input.options[i];
          if (
            !isPlainObject(opt) ||
            !isNonEmptyString(opt.id, MAX_ID_LEN) ||
            !isNonEmptyString(opt.text, MAX_TEXT_ANSWER_LEN)
          ) {
            errors.push(`Option ${i + 1} must have non-empty id and text.`);
          } else if (optionIds.has(opt.id)) {
            errors.push(`Duplicate option id: ${opt.id}`);
          } else {
            optionIds.add(opt.id);
            options.push({ id: opt.id, text: opt.text });
          }
        }
        if (!isNonEmptyString(input.correctOptionId, MAX_ID_LEN) || !optionIds.has(input.correctOptionId)) {
          errors.push("correctOptionId must match one of the options.");
        }
        if (errors.length === 0) {
          const id = input.id as string;
          const prompt = input.prompt as string;
          const correctOptionId = input.correctOptionId as string;
          return {
            valid: true,
            question:
              input.type === "IMAGE_BASED"
                ? {
                    id,
                    type: "IMAGE_BASED",
                    prompt,
                    image: image!,
                    imageAlt,
                    explanation,
                    options,
                    correctOptionId,
                  }
                : {
                    id,
                    type: "MULTIPLE_CHOICE",
                    prompt,
                    image,
                    imageAlt,
                    explanation,
                    options,
                    correctOptionId,
                  },
          };
        }
      }
      return { valid: false, errors };
    }
    case "TRUE_FALSE": {
      if (!isNonEmptyString(input.trueLabel, 100)) {
        errors.push("trueLabel is required.");
      }
      if (!isNonEmptyString(input.falseLabel, 100)) {
        errors.push("falseLabel is required.");
      }
      if (typeof input.correctValue !== "boolean") {
        errors.push("correctValue must be a boolean.");
      }
      if (errors.length === 0) {
        return {
          valid: true,
          question: {
            id: input.id as string,
            type: "TRUE_FALSE",
            prompt: input.prompt as string,
            image,
            imageAlt,
            explanation,
            trueLabel: input.trueLabel as string,
            falseLabel: input.falseLabel as string,
            correctValue: input.correctValue as boolean,
          },
        };
      }
      return { valid: false, errors };
    }
    case "FILL_IN_THE_BLANK": {
      if (typeof input.caseSensitive !== "boolean") {
        errors.push("caseSensitive must be boolean.");
      }
      if (typeof input.trimWhitespace !== "boolean") {
        errors.push("trimWhitespace must be boolean.");
      }
      if (typeof input.collapseInternalWhitespace !== "boolean") {
        errors.push("collapseInternalWhitespace must be boolean.");
      }
      if (input.placeholder !== undefined && !isBoundedString(input.placeholder, 100)) {
        errors.push("placeholder must be at most 100 characters.");
      }
      const normOpts = {
        caseSensitive: Boolean(input.caseSensitive),
        trimWhitespace: Boolean(input.trimWhitespace),
        collapseInternalWhitespace: Boolean(input.collapseInternalWhitespace),
      };
      const acceptedAnswers: string[] = [];
      if (!Array.isArray(input.acceptedAnswers) || input.acceptedAnswers.length === 0) {
        errors.push("At least one acceptedAnswer is required.");
      } else {
        for (let i = 0; i < input.acceptedAnswers.length; i++) {
          const ans = input.acceptedAnswers[i];
          if (!isNonEmptyString(ans, MAX_TEXT_ANSWER_LEN)) {
            errors.push(`acceptedAnswers[${i}] must be 1–200 characters.`);
          } else if (normalizeAnswerText(ans, normOpts).length === 0) {
            errors.push(`acceptedAnswers[${i}] cannot be blank after normalization.`);
          } else {
            acceptedAnswers.push(ans);
          }
        }
      }
      if (errors.length === 0) {
        return {
          valid: true,
          question: {
            id: input.id as string,
            type: "FILL_IN_THE_BLANK",
            prompt: input.prompt as string,
            image,
            imageAlt,
            explanation,
            acceptedAnswers,
            caseSensitive: input.caseSensitive as boolean,
            trimWhitespace: input.trimWhitespace as boolean,
            collapseInternalWhitespace: input.collapseInternalWhitespace as boolean,
            placeholder: input.placeholder as string | undefined,
          },
        };
      }
      return { valid: false, errors };
    }
    case "ORDERING": {
      if (!Array.isArray(input.items) || input.items.length < 2 || input.items.length > 6) {
        errors.push("Ordering items must contain 2 to 6 entries.");
        return { valid: false, errors };
      }
      const itemIds = new Set<string>();
      const items: OrderingItem[] = [];
      for (let i = 0; i < input.items.length; i++) {
        const item = input.items[i];
        if (
          !isPlainObject(item) ||
          !isNonEmptyString(item.id, MAX_ID_LEN) ||
          !isNonEmptyString(item.label, MAX_TEXT_ANSWER_LEN)
        ) {
          errors.push(`Item ${i + 1} must have non-empty id and label.`);
        } else if (itemIds.has(item.id)) {
          errors.push(`Duplicate item id: ${item.id}`);
        } else {
          itemIds.add(item.id);
          items.push({ id: item.id, label: item.label });
        }
      }
      const correctOrderIds: string[] = [];
      if (!Array.isArray(input.correctOrderIds) || input.correctOrderIds.length !== items.length) {
        errors.push("correctOrderIds must match the exact number of items.");
      } else {
        const seen = new Set<string>();
        for (const cid of input.correctOrderIds) {
          if (typeof cid !== "string" || !itemIds.has(cid) || seen.has(cid)) {
            errors.push("correctOrderIds must be a permutation of item ids.");
            break;
          }
          seen.add(cid);
          correctOrderIds.push(cid);
        }
      }
      if (errors.length === 0) {
        return {
          valid: true,
          question: {
            id: input.id as string,
            type: "ORDERING",
            prompt: input.prompt as string,
            image,
            imageAlt,
            explanation,
            items,
            correctOrderIds,
          },
        };
      }
      return { valid: false, errors };
    }
    case "NUMERIC": {
      if (input.unit !== undefined && !isBoundedString(input.unit, 50)) {
        errors.push("unit must be at most 50 characters.");
      }
      if (!isFiniteNumber(input.targetValue)) {
        errors.push("targetValue must be a finite number.");
      }
      const tolerance = input.tolerance === undefined ? 0 : input.tolerance;
      if (!isFiniteNumber(tolerance) || tolerance < 0) {
        errors.push("tolerance must be a finite number >= 0.");
      }
      if (errors.length === 0) {
        return {
          valid: true,
          question: {
            id: input.id as string,
            type: "NUMERIC",
            prompt: input.prompt as string,
            image,
            imageAlt,
            explanation,
            unit: input.unit as string | undefined,
            targetValue: input.targetValue as number,
            tolerance: tolerance as number,
          },
        };
      }
      return { valid: false, errors };
    }
    default:
      return { valid: false, errors: ["Unknown question type."] };
  }
}

export function validateQuestionBank(
  input: unknown,
  minQuestions = 1
): { valid: true; bank: QuestionBank } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(input) || hasDangerousKeys(input)) {
    return { valid: false, errors: ["QuestionBank must be a plain object."] };
  }
  if (input.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${SCHEMA_VERSION}.`);
  }
  if (!isNonEmptyString(input.id, MAX_ID_LEN)) {
    errors.push("Bank id is required.");
  }
  if (!isNonEmptyString(input.title, 200)) {
    errors.push("Bank title is required (1–200 characters).");
  }
  if (!isFiniteNumber(input.createdAtMs) || !isFiniteNumber(input.updatedAtMs)) {
    errors.push("createdAtMs and updatedAtMs must be finite numbers.");
  }
  if (!Array.isArray(input.questions)) {
    errors.push("questions must be an array.");
    return { valid: false, errors };
  }
  if (input.questions.length < minQuestions) {
    errors.push(`QuestionBank must contain at least ${minQuestions} question(s).`);
  }
  const questions: Question[] = [];
  const questionIds = new Set<string>();
  for (let i = 0; i < input.questions.length; i++) {
    const res = validateQuestion(input.questions[i]);
    if (!res.valid) {
      for (const err of res.errors) {
        errors.push(`Question ${i + 1}: ${err}`);
      }
    } else if (questionIds.has(res.question.id)) {
      errors.push(`Question ${i + 1}: Duplicate question id ${res.question.id}.`);
    } else {
      questionIds.add(res.question.id);
      questions.push(res.question);
    }
  }
  if (errors.length > 0) {
    return { valid: false, errors };
  }
  return {
    valid: true,
    bank: {
      id: input.id as string,
      schemaVersion: SCHEMA_VERSION,
      title: input.title as string,
      questions,
      createdAtMs: input.createdAtMs as number,
      updatedAtMs: input.updatedAtMs as number,
    },
  };
}

/**
 * Re-assigns fresh random option and item IDs on imported questions and remaps
 * secret answer references to match.
 */
export function reassignQuestionIds(question: Question): Question {
  const newId = `q_${generateSecureToken(16).slice(0, 12)}`;
  switch (question.type) {
    case "MULTIPLE_CHOICE":
    case "IMAGE_BASED": {
      const idMap = new Map<string, string>();
      const options = question.options.map((opt, idx) => {
        const mapped = `opt_${idx + 1}_${generateSecureToken(16).slice(0, 8)}`;
        idMap.set(opt.id, mapped);
        return { id: mapped, text: opt.text };
      });
      return {
        ...question,
        id: newId,
        options,
        correctOptionId: idMap.get(question.correctOptionId) ?? question.correctOptionId,
      };
    }
    case "ORDERING": {
      const idMap = new Map<string, string>();
      const items = question.items.map((item, idx) => {
        const mapped = `item_${idx + 1}_${generateSecureToken(16).slice(0, 8)}`;
        idMap.set(item.id, mapped);
        return { id: mapped, label: item.label };
      });
      return {
        ...question,
        id: newId,
        items,
        correctOrderIds: question.correctOrderIds.map((oldId) => idMap.get(oldId) ?? oldId),
      };
    }
    default:
      return { ...question, id: newId };
  }
}

export function importQuestionBankFromJson(
  input: unknown
): { valid: true; bank: QuestionBank } | { valid: false; errors: string[] } {
  const validated = validateQuestionBank(input, 1);
  if (!validated.valid) {
    return validated;
  }
  const now = Date.now();
  return {
    valid: true,
    bank: {
      ...validated.bank,
      id: `bank_${generateSecureToken(16).slice(0, 12)}`,
      questions: validated.bank.questions.map(reassignQuestionIds),
      createdAtMs: now,
      updatedAtMs: now,
    },
  };
}

export function validateScoringProfile(
  input: unknown
): { valid: true; profile: ScoringProfile } | { valid: false; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(input) || hasDangerousKeys(input)) {
    return { valid: false, errors: ["ScoringProfile must be a plain object."] };
  }
  if (input.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${SCHEMA_VERSION}.`);
  }
  if (!isNonEmptyString(input.id, MAX_ID_LEN)) {
    errors.push("Profile id is required.");
  }
  if (!isNonEmptyString(input.name, 100)) {
    errors.push("Profile name is required.");
  }
  if (!isFiniteNumber(input.basePoints) || input.basePoints < 100 || input.basePoints > 10000) {
    errors.push("basePoints must be between 100 and 10000.");
  }
  if (!isFiniteNumber(input.multiplier) || input.multiplier < 0.5 || input.multiplier > 10) {
    errors.push("multiplier must be between 0.5 and 10.");
  }
  if (!isFiniteNumber(input.baseWeight) || input.baseWeight < 0) {
    errors.push("baseWeight must be >= 0.");
  }
  if (!isFiniteNumber(input.timeWeight) || input.timeWeight < 0) {
    errors.push("timeWeight must be >= 0.");
  }
  if (
    isFiniteNumber(input.baseWeight) &&
    isFiniteNumber(input.timeWeight) &&
    input.baseWeight + input.timeWeight <= 0
  ) {
    errors.push("baseWeight + timeWeight must be greater than 0.");
  }
  if (
    !Array.isArray(input.fffBonusPoints) ||
    input.fffBonusPoints.length !== 3 ||
    !input.fffBonusPoints.every((v) => isFiniteNumber(v) && v >= 0)
  ) {
    errors.push("fffBonusPoints must be 3 numbers >= 0.");
  }
  const overrides: ScoringProfile["overrides"] = {};
  if (input.overrides !== undefined) {
    if (!isPlainObject(input.overrides)) {
      errors.push("overrides must be an object.");
    } else {
      for (const [qId, ov] of Object.entries(input.overrides)) {
        if (!isNonEmptyString(qId, MAX_ID_LEN) || !isPlainObject(ov)) {
          errors.push(`Invalid override for ${qId}.`);
          continue;
        }
        const cleaned: { basePoints?: number; multiplier?: number } = {};
        if (ov.basePoints !== undefined) {
          if (!isFiniteNumber(ov.basePoints) || ov.basePoints < 100 || ov.basePoints > 10000) {
            errors.push(`Override basePoints for ${qId} must be 100..10000.`);
          } else {
            cleaned.basePoints = ov.basePoints;
          }
        }
        if (ov.multiplier !== undefined) {
          if (!isFiniteNumber(ov.multiplier) || ov.multiplier < 0.5 || ov.multiplier > 10) {
            errors.push(`Override multiplier for ${qId} must be 0.5..10.`);
          } else {
            cleaned.multiplier = ov.multiplier;
          }
        }
        overrides[qId] = cleaned;
      }
    }
  }
  if (!isFiniteNumber(input.createdAtMs) || !isFiniteNumber(input.updatedAtMs)) {
    errors.push("createdAtMs and updatedAtMs must be finite numbers.");
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }
  const fff = input.fffBonusPoints as [number, number, number];
  return {
    valid: true,
    profile: {
      id: input.id as string,
      schemaVersion: SCHEMA_VERSION,
      name: input.name as string,
      basePoints: input.basePoints as number,
      multiplier: input.multiplier as number,
      baseWeight: input.baseWeight as number,
      timeWeight: input.timeWeight as number,
      fffBonusPoints: [fff[0], fff[1], fff[2]],
      overrides,
      createdAtMs: input.createdAtMs as number,
      updatedAtMs: input.updatedAtMs as number,
    },
  };
}

export function shuffleOrderingItems(
  items: OrderingItem[],
  correctOrderIds: string[],
  rng: () => number = Math.random
): OrderingItem[] {
  const copy = items.map((item) => ({ ...item }));
  if (copy.length < 2) {
    return copy;
  }
  const matchesCorrect = (arr: OrderingItem[]): boolean =>
    arr.length === correctOrderIds.length && arr.every((item, idx) => item.id === correctOrderIds[idx]);

  for (let attempt = 0; attempt < 16; attempt++) {
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const a = copy[i];
      const b = copy[j];
      if (a && b) {
        copy[i] = b;
        copy[j] = a;
      }
    }
    if (!matchesCorrect(copy)) {
      return copy;
    }
  }
  const first = copy[0];
  const second = copy[1];
  if (first && second) {
    copy[0] = second;
    copy[1] = first;
  }
  return copy;
}

export function toPublicQuestion(
  question: Question,
  shuffledOrderingItems?: OrderingItem[]
): PublicQuestion {
  switch (question.type) {
    case "MULTIPLE_CHOICE":
      return {
        id: question.id,
        type: "MULTIPLE_CHOICE",
        prompt: question.prompt,
        image: question.image,
        imageAlt: question.imageAlt,
        options: question.options.map((o) => ({ ...o })),
      };
    case "IMAGE_BASED":
      return {
        id: question.id,
        type: "IMAGE_BASED",
        prompt: question.prompt,
        image: question.image,
        imageAlt: question.imageAlt,
        options: question.options.map((o) => ({ ...o })),
      };
    case "TRUE_FALSE":
      return {
        id: question.id,
        type: "TRUE_FALSE",
        prompt: question.prompt,
        image: question.image,
        imageAlt: question.imageAlt,
        trueLabel: question.trueLabel,
        falseLabel: question.falseLabel,
      };
    case "FILL_IN_THE_BLANK":
      return {
        id: question.id,
        type: "FILL_IN_THE_BLANK",
        prompt: question.prompt,
        image: question.image,
        imageAlt: question.imageAlt,
        placeholder: question.placeholder,
      };
    case "ORDERING":
      return {
        id: question.id,
        type: "ORDERING",
        prompt: question.prompt,
        image: question.image,
        imageAlt: question.imageAlt,
        items: shuffledOrderingItems
          ? shuffledOrderingItems.map((i) => ({ ...i }))
          : shuffleOrderingItems(question.items, question.correctOrderIds),
      };
    case "NUMERIC":
      return {
        id: question.id,
        type: "NUMERIC",
        prompt: question.prompt,
        image: question.image,
        imageAlt: question.imageAlt,
        unit: question.unit,
      };
  }
}

export function isAnswerCorrect(question: Question, payload: AnswerPayload): boolean {
  if (payload.kind !== question.type) {
    return false;
  }
  switch (question.type) {
    case "MULTIPLE_CHOICE":
    case "IMAGE_BASED": {
      if (payload.kind !== question.type) {
        return false;
      }
      return (
        payload.optionId === question.correctOptionId &&
        question.options.some((o) => o.id === payload.optionId)
      );
    }
    case "TRUE_FALSE": {
      if (payload.kind !== "TRUE_FALSE") {
        return false;
      }
      return payload.value === question.correctValue;
    }
    case "FILL_IN_THE_BLANK": {
      if (payload.kind !== "FILL_IN_THE_BLANK") {
        return false;
      }
      const opts = {
        caseSensitive: question.caseSensitive,
        trimWhitespace: question.trimWhitespace,
        collapseInternalWhitespace: question.collapseInternalWhitespace,
      };
      const normalized = normalizeAnswerText(payload.text, opts);
      if (normalized.length === 0) {
        return false;
      }
      return question.acceptedAnswers.some(
        (ans) => normalizeAnswerText(ans, opts) === normalized
      );
    }
    case "ORDERING": {
      if (payload.kind !== "ORDERING") {
        return false;
      }
      if (payload.orderedIds.length !== question.correctOrderIds.length) {
        return false;
      }
      const seen = new Set<string>();
      for (let i = 0; i < payload.orderedIds.length; i++) {
        const id = payload.orderedIds[i];
        if (!id || seen.has(id) || id !== question.correctOrderIds[i]) {
          return false;
        }
        seen.add(id);
      }
      return true;
    }
    case "NUMERIC": {
      if (payload.kind !== "NUMERIC" || !Number.isFinite(payload.value)) {
        return false;
      }
      return Math.abs(payload.value - question.targetValue) <= question.tolerance + 1e-9;
    }
  }
}

export function resolveQuestionScoring(
  questionId: string,
  scoring: ScoringProfile
): { basePoints: number; multiplier: number } {
  const ov = scoring.overrides[questionId];
  return {
    basePoints: ov?.basePoints ?? scoring.basePoints,
    multiplier: ov?.multiplier ?? scoring.multiplier,
  };
}

export function computeScorePoints(params: {
  basePoints: number;
  multiplier: number;
  baseWeight: number;
  timeWeight: number;
  elapsedMs: number;
  durationMs: number;
  bonus: number;
}): { timePoints: number; pointsAwarded: number } {
  const ratio =
    params.durationMs > 0
      ? Math.min(1, Math.max(0, 1 - params.elapsedMs / params.durationMs))
      : 0;
  const timePoints = Math.round(
    params.basePoints * (params.baseWeight + params.timeWeight * ratio)
  );
  const pointsAwarded = Math.round(timePoints * params.multiplier) + params.bonus;
  return { timePoints, pointsAwarded };
}

export function gradeRoundAnswers(
  input: RoundInput,
  scoring: ScoringProfile
): GradedQuestionOutcome[] {
  const { basePoints, multiplier } = resolveQuestionScoring(input.question.id, scoring);
  const hardDeadlineMs = input.startedAtMs + input.durationMs + input.lateGraceMs;

  interface CandidateRank {
    playerId: string;
    elapsedMs: number;
    receivedAtMs: number;
  }

  const correctCandidates: CandidateRank[] = [];
  for (const player of input.players) {
    if (player.joinQuestionIndex > input.questionIndex) {
      continue;
    }
    const sub = input.submissionsByPlayerId[player.playerId];
    if (!sub) {
      continue;
    }
    if (sub.receivedAtMs > hardDeadlineMs) {
      continue;
    }
    if (!isAnswerCorrect(input.question, sub.payload)) {
      continue;
    }
    const elapsedMs = clampElapsedMs(sub.receivedAtMs - input.startedAtMs, input.durationMs);
    correctCandidates.push({
      playerId: player.playerId,
      elapsedMs,
      receivedAtMs: sub.receivedAtMs,
    });
  }

  correctCandidates.sort((a, b) => {
    if (a.elapsedMs !== b.elapsedMs) {
      return a.elapsedMs - b.elapsedMs;
    }
    if (a.receivedAtMs !== b.receivedAtMs) {
      return a.receivedAtMs - b.receivedAtMs;
    }
    return a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0;
  });

  const rankByPlayerId = new Map<string, { rank: number; elapsedMs: number }>();
  correctCandidates.forEach((cand, idx) => {
    rankByPlayerId.set(cand.playerId, { rank: idx + 1, elapsedMs: cand.elapsedMs });
  });

  return input.players.map((player): GradedQuestionOutcome => {
    if (player.joinQuestionIndex > input.questionIndex) {
      return {
        questionId: input.question.id,
        status: "NOT_JOINED",
        payload: null,
        correct: false,
        elapsedMs: null,
        rank: null,
        basePoints,
        timePoints: 0,
        multiplier,
        bonus: 0,
        pointsAwarded: 0,
        scoreAfter: player.score,
      };
    }
    const sub = input.submissionsByPlayerId[player.playerId];
    if (!sub) {
      return {
        questionId: input.question.id,
        status: "UNANSWERED",
        payload: null,
        correct: false,
        elapsedMs: null,
        rank: null,
        basePoints,
        timePoints: 0,
        multiplier,
        bonus: 0,
        pointsAwarded: 0,
        scoreAfter: player.score,
      };
    }

    const elapsedMs = clampElapsedMs(sub.receivedAtMs - input.startedAtMs, input.durationMs);
    const ranked = rankByPlayerId.get(player.playerId);
    if (!ranked) {
      return {
        questionId: input.question.id,
        status: "ANSWERED",
        payload: sub.payload,
        correct: false,
        elapsedMs,
        rank: null,
        basePoints,
        timePoints: 0,
        multiplier,
        bonus: 0,
        pointsAwarded: 0,
        scoreAfter: player.score,
      };
    }

    const bonus = ranked.rank >= 1 && ranked.rank <= 3 ? (scoring.fffBonusPoints[ranked.rank - 1] ?? 0) : 0;
    const { timePoints, pointsAwarded } = computeScorePoints({
      basePoints,
      multiplier,
      baseWeight: scoring.baseWeight,
      timeWeight: scoring.timeWeight,
      elapsedMs: ranked.elapsedMs,
      durationMs: input.durationMs,
      bonus,
    });
    return {
      questionId: input.question.id,
      status: "ANSWERED",
      payload: sub.payload,
      correct: true,
      elapsedMs: ranked.elapsedMs,
      rank: ranked.rank,
      basePoints,
      timePoints,
      multiplier,
      bonus,
      pointsAwarded,
      scoreAfter: player.score + pointsAwarded,
    };
  });
}

export function buildQuestionReveal(
  question: Question,
  outcomes: GradedQuestionOutcome[]
): QuestionReveal {
  const distribution: Record<string, number> = {};
  if (question.type === "MULTIPLE_CHOICE" || question.type === "IMAGE_BASED") {
    for (const opt of question.options) {
      distribution[opt.id] = 0;
    }
  } else if (question.type === "TRUE_FALSE") {
    distribution["true"] = 0;
    distribution["false"] = 0;
  }

  let totalResponses = 0;
  let correctCount = 0;
  for (const outcome of outcomes) {
    if (outcome.status !== "ANSWERED" || !outcome.payload) {
      continue;
    }
    totalResponses += 1;
    if (outcome.correct) {
      correctCount += 1;
    }
    const p = outcome.payload;
    let key = "";
    switch (p.kind) {
      case "MULTIPLE_CHOICE":
      case "IMAGE_BASED":
        key = p.optionId;
        break;
      case "TRUE_FALSE":
        key = String(p.value);
        break;
      case "FILL_IN_THE_BLANK":
        if (question.type === "FILL_IN_THE_BLANK") {
          key =
            normalizeAnswerText(p.text, {
              caseSensitive: question.caseSensitive,
              trimWhitespace: question.trimWhitespace,
              collapseInternalWhitespace: question.collapseInternalWhitespace,
            }) || "(blank)";
        } else {
          key = p.text || "(blank)";
        }
        break;
      case "ORDERING":
        key = p.orderedIds.join("|");
        break;
      case "NUMERIC":
        key = String(p.value);
        break;
    }
    distribution[key] = (distribution[key] ?? 0) + 1;
  }

  const base: QuestionReveal = {
    questionId: question.id,
    type: question.type,
    explanation: question.explanation,
    totalResponses,
    correctCount,
    distribution,
  };

  switch (question.type) {
    case "MULTIPLE_CHOICE":
    case "IMAGE_BASED":
      return { ...base, correctOptionId: question.correctOptionId };
    case "TRUE_FALSE":
      return { ...base, correctValue: question.correctValue };
    case "FILL_IN_THE_BLANK":
      return { ...base, acceptedAnswers: [...question.acceptedAnswers] };
    case "ORDERING":
      return { ...base, correctOrderIds: [...question.correctOrderIds] };
    case "NUMERIC":
      return { ...base, targetValue: question.targetValue, tolerance: question.tolerance };
  }
}

export function rankLeaderboard(players: PlayerRecord[]): LeaderboardEntry[] {
  const sorted = [...players].sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (b.fffWins !== a.fffWins) {
      return b.fffWins - a.fffWins;
    }
    if (b.correctCount !== a.correctCount) {
      return b.correctCount - a.correctCount;
    }
    if (a.totalCorrectTimeMs !== b.totalCorrectTimeMs) {
      return a.totalCorrectTimeMs - b.totalCorrectTimeMs;
    }
    if (a.nickname !== b.nickname) {
      return a.nickname < b.nickname ? -1 : 1;
    }
    return a.playerId < b.playerId ? -1 : a.playerId > b.playerId ? 1 : 0;
  });

  return sorted.map((p, idx) => ({
    rank: idx + 1,
    playerId: p.playerId,
    nickname: p.nickname,
    score: p.score,
    correctCount: p.correctCount,
    fffWins: p.fffWins,
    totalCorrectTimeMs: p.totalCorrectTimeMs,
    connected: p.connected,
  }));
}

export function buildLeaderboardSync(
  players: PlayerRecord[],
  targetPlayerId: string,
  topN = 10
): { top: LeaderboardEntry[]; self: LeaderboardEntry | null } {
  const ranked = rankLeaderboard(players);
  return {
    top: ranked.slice(0, topN),
    self: ranked.find((entry) => entry.playerId === targetPlayerId) ?? null,
  };
}
