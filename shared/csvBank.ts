import {
  MAX_EXPLANATION_LEN,
  MAX_PROMPT_LEN,
  MAX_TEXT_ANSWER_LEN,
  generateSecureToken,
  isValidHttpsUrl,
} from "./protocol.js";
import { escapeCsvCell } from "./report.js";
import { normalizeAnswerText } from "./scoring.js";
import {
  SCHEMA_VERSION,
  type OrderingItem,
  type Question,
  type QuestionBank,
  type QuestionOption,
  type QuestionType,
} from "./types.js";

export const MAX_CSV_BYTES = 1024 * 1024;
export const MAX_CSV_QUESTIONS = 200;

export const CSV_BANK_HEADERS = [
  "type",
  "prompt",
  "imageUrl",
  "imageAlt",
  "explanation",
  "option1",
  "option2",
  "option3",
  "option4",
  "option5",
  "option6",
  "correctOption",
  "trueLabel",
  "falseLabel",
  "correctValue",
  "acceptedAnswers",
  "caseSensitive",
  "trimWhitespace",
  "collapseInternalWhitespace",
  "placeholder",
  "item1",
  "item2",
  "item3",
  "item4",
  "item5",
  "item6",
  "correctOrder",
  "unit",
  "targetValue",
  "tolerance",
] as const;

export interface CsvRowError {
  row: number;
  field: string;
  message: string;
}

export interface CsvParseResult {
  questions: Question[];
  errors: CsvRowError[];
  totalDataRows: number;
}

const TYPE_ALIASES: Record<string, QuestionType> = {
  MULTIPLE_CHOICE: "MULTIPLE_CHOICE",
  MC: "MULTIPLE_CHOICE",
  "MULTIPLE-CHOICE": "MULTIPLE_CHOICE",
  IMAGE_BASED: "IMAGE_BASED",
  IMAGE: "IMAGE_BASED",
  IMG: "IMAGE_BASED",
  TRUE_FALSE: "TRUE_FALSE",
  TF: "TRUE_FALSE",
  "TRUE-FALSE": "TRUE_FALSE",
  BOOLEAN: "TRUE_FALSE",
  FILL_IN_THE_BLANK: "FILL_IN_THE_BLANK",
  FILL: "FILL_IN_THE_BLANK",
  FITB: "FILL_IN_THE_BLANK",
  BLANK: "FILL_IN_THE_BLANK",
  TEXT: "FILL_IN_THE_BLANK",
  ORDERING: "ORDERING",
  ORDER: "ORDERING",
  SORT: "ORDERING",
  NUMERIC: "NUMERIC",
  NUM: "NUMERIC",
  NUMBER: "NUMERIC",
};

/**
 * Strips one leading apostrophe added by spreadsheet formula-injection escaping
 * if a user round-trips an exported CSV, while never evaluating formulas.
 */
function parseRawCsvRows(csvText: string): string[][] {
  const clean = csvText.startsWith("\uFEFF") ? csvText.slice(1) : csvText;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]!;
    if (inQuotes) {
      if (ch === '"') {
        const next = clean[i + 1];
        if (next === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\r") {
      if (clean[i + 1] === "\n") {
        i += 1;
      }
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  if (inQuotes) {
    throw new Error("Unterminated quoted field in CSV.");
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0]?.trim() === ""));
}

function parseBooleanCell(raw: string, defaultValue: boolean): boolean | null {
  const trimmed = raw.trim().toUpperCase();
  if (trimmed === "") {
    return defaultValue;
  }
  if (trimmed === "TRUE" || trimmed === "1" || trimmed === "YES") {
    return true;
  }
  if (trimmed === "FALSE" || trimmed === "0" || trimmed === "NO") {
    return false;
  }
  return null;
}

function newId(prefix: string): string {
  return `${prefix}_${generateSecureToken(16).slice(0, 10)}`;
}

export function parseQuestionBankCsv(csvText: string): CsvParseResult {
  const byteLen = new TextEncoder().encode(csvText).byteLength;
  if (byteLen > MAX_CSV_BYTES) {
    return {
      questions: [],
      errors: [{ row: 1, field: "file", message: "CSV exceeds 1 MB maximum size." }],
      totalDataRows: 0,
    };
  }

  let rawRows: string[][];
  try {
    rawRows = parseRawCsvRows(csvText);
  } catch (err) {
    return {
      questions: [],
      errors: [
        {
          row: 1,
          field: "file",
          message: err instanceof Error ? err.message : "Invalid CSV syntax.",
        },
      ],
      totalDataRows: 0,
    };
  }

  if (rawRows.length === 0) {
    return {
      questions: [],
      errors: [{ row: 1, field: "header", message: "CSV is empty." }],
      totalDataRows: 0,
    };
  }

  const headerRow = rawRows[0]!.map((h) => h.trim());
  const headerIndex = new Map<string, number>();
  headerRow.forEach((name, idx) => {
    if (name.length > 0 && !headerIndex.has(name)) {
      headerIndex.set(name, idx);
    }
  });

  if (!headerIndex.has("type") || !headerIndex.has("prompt")) {
    return {
      questions: [],
      errors: [{ row: 1, field: "header", message: "Header row must include 'type' and 'prompt'." }],
      totalDataRows: 0,
    };
  }

  const dataRows = rawRows.slice(1);
  if (dataRows.length === 0) {
    return {
      questions: [],
      errors: [{ row: 1, field: "file", message: "CSV contains no question rows." }],
      totalDataRows: 0,
    };
  }
  if (dataRows.length > MAX_CSV_QUESTIONS) {
    return {
      questions: [],
      errors: [
        {
          row: 1,
          field: "file",
          message: `CSV has ${dataRows.length} rows; maximum is ${MAX_CSV_QUESTIONS}.`,
        },
      ],
      totalDataRows: dataRows.length,
    };
  }

  const questions: Question[] = [];
  const errors: CsvRowError[] = [];

  for (let i = 0; i < dataRows.length; i++) {
    const rowNumber = i + 2;
    const cells = dataRows[i]!;
    const get = (col: string): string => {
      const idx = headerIndex.get(col);
      if (idx === undefined) {
        return "";
      }
      return (cells[idx] ?? "").trim();
    };

    const rawType = get("type").toUpperCase();
    const qType = TYPE_ALIASES[rawType];
    const rowErrors: CsvRowError[] = [];

    if (!qType) {
      rowErrors.push({
        row: rowNumber,
        field: "type",
        message: `Unsupported question type '${get("type")}'.`,
      });
    }

    const prompt = get("prompt");
    if (prompt.length === 0 || prompt.length > MAX_PROMPT_LEN) {
      rowErrors.push({
        row: rowNumber,
        field: "prompt",
        message: "Prompt is required (1–1000 characters).",
      });
    }

    const imageUrl = get("imageUrl");
    let image: { url: string } | undefined;
    if (imageUrl.length > 0) {
      if (!isValidHttpsUrl(imageUrl)) {
        rowErrors.push({
          row: rowNumber,
          field: "imageUrl",
          message: "imageUrl must be a valid https:// URL.",
        });
      } else {
        image = { url: imageUrl };
      }
    }

    const imageAlt = get("imageAlt");
    if (imageAlt.length > 300) {
      rowErrors.push({
        row: rowNumber,
        field: "imageAlt",
        message: "imageAlt must be at most 300 characters.",
      });
    }

    const explanation = get("explanation");
    if (explanation.length > MAX_EXPLANATION_LEN) {
      rowErrors.push({
        row: rowNumber,
        field: "explanation",
        message: "explanation must be at most 2000 characters.",
      });
    }

    if (!qType) {
      errors.push(...rowErrors);
      continue;
    }

    const base = {
      id: newId("q"),
      prompt,
      ...(image ? { image } : {}),
      ...(imageAlt ? { imageAlt } : {}),
      ...(explanation ? { explanation } : {}),
    };

    switch (qType) {
      case "MULTIPLE_CHOICE":
      case "IMAGE_BASED": {
        if (qType === "IMAGE_BASED" && !image) {
          rowErrors.push({
            row: rowNumber,
            field: "imageUrl",
            message: "IMAGE_BASED questions require an https:// imageUrl.",
          });
        }
        const options: QuestionOption[] = [];
        const slotToId = new Map<number, string>();
        for (let slot = 1; slot <= 6; slot++) {
          const text = get(`option${slot}`);
          if (text.length > MAX_TEXT_ANSWER_LEN) {
            rowErrors.push({
              row: rowNumber,
              field: `option${slot}`,
              message: `option${slot} exceeds 200 characters.`,
            });
          } else if (text.length > 0) {
            const optId = newId("opt");
            options.push({ id: optId, text });
            slotToId.set(slot, optId);
          }
        }
        if (options.length < 2) {
          rowErrors.push({
            row: rowNumber,
            field: "option1",
            message: "Provide at least 2 options.",
          });
        }
        const correctSlotNum = Number(get("correctOption"));
        const correctOptionId = Number.isInteger(correctSlotNum)
          ? slotToId.get(correctSlotNum)
          : undefined;
        if (!correctOptionId) {
          rowErrors.push({
            row: rowNumber,
            field: "correctOption",
            message: "correctOption must be 1–6 matching a populated option column.",
          });
        }
        if (rowErrors.length === 0 && correctOptionId) {
          questions.push(
            qType === "IMAGE_BASED"
              ? { ...base, type: "IMAGE_BASED", image: image!, options, correctOptionId }
              : { ...base, type: "MULTIPLE_CHOICE", options, correctOptionId }
          );
        }
        break;
      }
      case "TRUE_FALSE": {
        const trueLabel = get("trueLabel") || "True";
        const falseLabel = get("falseLabel") || "False";
        const correctVal = parseBooleanCell(get("correctValue"), false);
        if (get("correctValue") === "" || correctVal === null) {
          rowErrors.push({
            row: rowNumber,
            field: "correctValue",
            message: "correctValue must be TRUE or FALSE.",
          });
        }
        if (trueLabel.length > 100 || falseLabel.length > 100) {
          rowErrors.push({
            row: rowNumber,
            field: "trueLabel",
            message: "trueLabel and falseLabel must be at most 100 characters.",
          });
        }
        if (rowErrors.length === 0 && correctVal !== null) {
          questions.push({
            ...base,
            type: "TRUE_FALSE",
            trueLabel,
            falseLabel,
            correctValue: correctVal,
          });
        }
        break;
      }
      case "FILL_IN_THE_BLANK": {
        const caseSensitive = parseBooleanCell(get("caseSensitive"), false);
        const trimWhitespace = parseBooleanCell(get("trimWhitespace"), true);
        const collapseInternalWhitespace = parseBooleanCell(
          get("collapseInternalWhitespace"),
          true
        );
        if (caseSensitive === null || trimWhitespace === null || collapseInternalWhitespace === null) {
          rowErrors.push({
            row: rowNumber,
            field: "caseSensitive",
            message: "caseSensitive, trimWhitespace, and collapseInternalWhitespace must be TRUE/FALSE or blank.",
          });
        }
        const rawAccepted = get("acceptedAnswers")
          .split("|")
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        if (rawAccepted.length === 0) {
          rowErrors.push({
            row: rowNumber,
            field: "acceptedAnswers",
            message: "acceptedAnswers requires at least one non-empty value (|-separated).",
          });
        } else if (
          rawAccepted.some(
            (ans) =>
              ans.length > MAX_TEXT_ANSWER_LEN ||
              normalizeAnswerText(ans, {
                caseSensitive: caseSensitive ?? false,
                trimWhitespace: trimWhitespace ?? true,
                collapseInternalWhitespace: collapseInternalWhitespace ?? true,
              }).length === 0
          )
        ) {
          rowErrors.push({
            row: rowNumber,
            field: "acceptedAnswers",
            message: "Each accepted answer must be 1–200 characters.",
          });
        }
        const placeholder = get("placeholder");
        if (placeholder.length > 100) {
          rowErrors.push({
            row: rowNumber,
            field: "placeholder",
            message: "placeholder must be at most 100 characters.",
          });
        }
        if (
          rowErrors.length === 0 &&
          caseSensitive !== null &&
          trimWhitespace !== null &&
          collapseInternalWhitespace !== null
        ) {
          questions.push({
            ...base,
            type: "FILL_IN_THE_BLANK",
            acceptedAnswers: rawAccepted,
            caseSensitive,
            trimWhitespace,
            collapseInternalWhitespace,
            ...(placeholder ? { placeholder } : {}),
          });
        }
        break;
      }
      case "ORDERING": {
        const items: OrderingItem[] = [];
        const slotToId = new Map<number, string>();
        for (let slot = 1; slot <= 6; slot++) {
          const label = get(`item${slot}`);
          if (label.length > MAX_TEXT_ANSWER_LEN) {
            rowErrors.push({
              row: rowNumber,
              field: `item${slot}`,
              message: `item${slot} exceeds 200 characters.`,
            });
          } else if (label.length > 0) {
            const itemId = newId("item");
            items.push({ id: itemId, label });
            slotToId.set(slot, itemId);
          }
        }
        if (items.length < 2) {
          rowErrors.push({
            row: rowNumber,
            field: "item1",
            message: "Provide at least 2 ordering items.",
          });
        }
        const orderTokens = get("correctOrder")
          .split("|")
          .map((s) => s.trim())
          .filter((s) => s.length > 0);
        const correctOrderIds: string[] = [];
        const seenSlots = new Set<number>();
        for (const tok of orderTokens) {
          const slot = Number(tok);
          const id = Number.isInteger(slot) ? slotToId.get(slot) : undefined;
          if (!id || seenSlots.has(slot)) {
            rowErrors.push({
              row: rowNumber,
              field: "correctOrder",
              message: "correctOrder must be |-separated 1-based item slots covering each item once.",
            });
            break;
          }
          seenSlots.add(slot);
          correctOrderIds.push(id);
        }
        if (rowErrors.length === 0 && correctOrderIds.length !== items.length) {
          rowErrors.push({
            row: rowNumber,
            field: "correctOrder",
            message: "correctOrder must include every populated item.",
          });
        }
        if (rowErrors.length === 0) {
          questions.push({
            ...base,
            type: "ORDERING",
            items,
            correctOrderIds,
          });
        }
        break;
      }
      case "NUMERIC": {
        const targetRaw = get("targetValue");
        const targetValue = targetRaw === "" ? NaN : Number(targetRaw);
        if (!Number.isFinite(targetValue)) {
          rowErrors.push({
            row: rowNumber,
            field: "targetValue",
            message: "targetValue must be a finite number.",
          });
        }
        const tolRaw = get("tolerance");
        const tolerance = tolRaw === "" ? 0 : Number(tolRaw);
        if (!Number.isFinite(tolerance) || tolerance < 0) {
          rowErrors.push({
            row: rowNumber,
            field: "tolerance",
            message: "tolerance must be a number >= 0 (or blank for 0).",
          });
        }
        const unit = get("unit");
        if (unit.length > 50) {
          rowErrors.push({
            row: rowNumber,
            field: "unit",
            message: "unit must be at most 50 characters.",
          });
        }
        if (rowErrors.length === 0) {
          questions.push({
            ...base,
            type: "NUMERIC",
            ...(unit ? { unit } : {}),
            targetValue,
            tolerance,
          });
        }
        break;
      }
    }

    errors.push(...rowErrors);
  }

  return {
    questions,
    errors,
    totalDataRows: dataRows.length,
  };
}

export function buildQuestionBankFromCsv(
  title: string,
  questions: Question[],
  nowMs = Date.now()
): QuestionBank {
  return {
    id: newId("bank"),
    schemaVersion: SCHEMA_VERSION,
    title: title.trim() || "Imported CSV Quiz",
    questions,
    createdAtMs: nowMs,
    updatedAtMs: nowMs,
  };
}

export function exportQuestionBankToCsv(bank: QuestionBank): string {
  const lines: string[] = [CSV_BANK_HEADERS.map((h) => escapeCsvCell(h)).join(",")];

  for (const q of bank.questions) {
    const row = new Array<string>(CSV_BANK_HEADERS.length).fill("");
    const set = (col: (typeof CSV_BANK_HEADERS)[number], val: string | number | boolean | undefined) => {
      const idx = CSV_BANK_HEADERS.indexOf(col);
      if (idx >= 0 && val !== undefined) {
        row[idx] = escapeCsvCell(val);
      }
    };

    set("type", q.type);
    set("prompt", q.prompt);
    if (q.image && "url" in q.image && q.image.url) {
      set("imageUrl", q.image.url);
    }
    set("imageAlt", q.imageAlt);
    set("explanation", q.explanation);

    switch (q.type) {
      case "MULTIPLE_CHOICE":
      case "IMAGE_BASED": {
        let correctIdx = 0;
        q.options.slice(0, 6).forEach((opt, idx) => {
          const col = `option${idx + 1}` as (typeof CSV_BANK_HEADERS)[number];
          set(col, opt.text);
          if (opt.id === q.correctOptionId) {
            correctIdx = idx + 1;
          }
        });
        if (correctIdx > 0) {
          set("correctOption", correctIdx);
        }
        break;
      }
      case "TRUE_FALSE":
        set("trueLabel", q.trueLabel);
        set("falseLabel", q.falseLabel);
        set("correctValue", q.correctValue);
        break;
      case "FILL_IN_THE_BLANK":
        set("acceptedAnswers", q.acceptedAnswers.join("|"));
        set("caseSensitive", q.caseSensitive);
        set("trimWhitespace", q.trimWhitespace);
        set("collapseInternalWhitespace", q.collapseInternalWhitespace);
        set("placeholder", q.placeholder);
        break;
      case "ORDERING": {
        const idToSlot = new Map<string, number>();
        q.items.slice(0, 6).forEach((item, idx) => {
          const col = `item${idx + 1}` as (typeof CSV_BANK_HEADERS)[number];
          set(col, item.label);
          idToSlot.set(item.id, idx + 1);
        });
        set(
          "correctOrder",
          q.correctOrderIds.map((id) => idToSlot.get(id) ?? "").filter(Boolean).join("|")
        );
        break;
      }
      case "NUMERIC":
        set("unit", q.unit);
        set("targetValue", q.targetValue);
        set("tolerance", q.tolerance);
        break;
    }

    lines.push(row.join(","));
  }

  return lines.join("\r\n");
}

export const QUESTION_BANK_CSV_TEMPLATE = [
  CSV_BANK_HEADERS.join(","),
  'MULTIPLE_CHOICE,"What is the capital of France?",,,"Paris has been the capital since the 10th century.",London,Paris,Berlin,Madrid,,,2,,,,,,,,,,,,,,,,,,',
  'IMAGE_BASED,"Which iconic landmark is shown?",https://images.unsplash.com/photo-1511739001486-6bfe10ce785f?w=800,"Eiffel Tower in Paris","Built in 1889 for the World\'s Fair.",Eiffel Tower,Big Ben,Colosseum,,,,1,,,,,,,,,,,,,,,,,,',
  'TRUE_FALSE,"Water boils at 100°C at standard atmospheric pressure.",,,"Standard sea-level boiling point is 100°C.",,,,,,,,True,False,TRUE,,,,,,,,,,,,,,,',
  'FILL_IN_THE_BLANK,"What is the chemical symbol for water?",,,"H2O represents two hydrogen atoms and one oxygen atom.",,,,,,,,,,,H2O|water,FALSE,TRUE,TRUE,"Type chemical formula",,,,,,,,,,',
  'ORDERING,"Order these planets from closest to the Sun to farthest.",,,"Mercury, Venus, Earth, Mars.",,,,,,,,,,,,,,,,Earth,Mars,Mercury,Venus,,,3|4|1|2,,,',
  'NUMERIC,"What is the approximate value of Pi to two decimal places?",,,"Pi is approximately 3.14159.",,,,,,,,,,,,,,,,,,,,,,,rad,3.14,0.01',
].join("\r\n");
