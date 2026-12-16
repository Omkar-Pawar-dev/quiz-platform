import { describe, expect, it } from "vitest";
import {
  QUESTION_BANK_CSV_TEMPLATE,
  buildQuestionBankFromCsv,
  exportQuestionBankToCsv,
  parseQuestionBankCsv,
} from "./csvBank.js";

describe("csvBank", () => {
  it("parses the shipped 6-type CSV template without errors and round-trips", () => {
    const parsed = parseQuestionBankCsv(QUESTION_BANK_CSV_TEMPLATE);
    expect(parsed.errors).toEqual([]);
    expect(parsed.questions).toHaveLength(6);
    expect(parsed.questions.map((q) => q.type)).toEqual([
      "MULTIPLE_CHOICE",
      "IMAGE_BASED",
      "TRUE_FALSE",
      "FILL_IN_THE_BLANK",
      "ORDERING",
      "NUMERIC",
    ]);

    const bank = buildQuestionBankFromCsv("Template Quiz", parsed.questions, 1000);
    const exported = exportQuestionBankToCsv(bank);
    const reparsed = parseQuestionBankCsv(exported);
    expect(reparsed.errors).toEqual([]);
    expect(reparsed.questions).toHaveLength(6);
  });

  it("rejects javascript: image URLs and reports row/field errors clearly", () => {
    const badCsv = [
      "type,prompt,imageUrl,option1,option2,correctOption",
      "IMAGE_BASED,Bad img,javascript:alert(1),A,B,1",
      "NUMERIC,,https://example.com/ok.png,,,",
    ].join("\n");

    const parsed = parseQuestionBankCsv(badCsv);
    expect(parsed.errors.some((e) => e.row === 2 && e.field === "imageUrl")).toBe(true);
    expect(parsed.errors.some((e) => e.row === 3 && e.field === "prompt")).toBe(true);
    expect(parsed.errors.some((e) => e.row === 3 && e.field === "targetValue")).toBe(true);
  });

  it("treats leading formula characters as plain text and escapes on export", () => {
    const formulaCsv = [
      "type,prompt,option1,option2,correctOption",
      'MULTIPLE_CHOICE,"=1+1","=cmd|calc","+hello",1',
    ].join("\n");

    const parsed = parseQuestionBankCsv(formulaCsv);
    expect(parsed.errors).toEqual([]);
    expect(parsed.questions[0]?.prompt).toBe("=1+1");

    const bank = buildQuestionBankFromCsv("Formula", parsed.questions, 1000);
    const exported = exportQuestionBankToCsv(bank);
    expect(exported).toContain("'=1+1");
    expect(exported).toContain("'=cmd|calc");
    expect(exported).toContain("'+hello");
  });
});
