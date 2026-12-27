import { type ChangeEvent, useState } from "react";
import {
  type CsvParseResult,
  MAX_CSV_BYTES,
  SCHEMA_VERSION,
  buildQuestionBankFromCsv,
  exportQuestionBankToCsv,
  generateSecureToken,
  importQuestionBankFromJson,
  isValidHttpsUrl,
  parseQuestionBankCsv,
  safeJsonParse,
  validateQuestionBank,
  type AssetRef,
  type Question,
  type QuestionBank,
  type QuestionType,
} from "@quiz-platform/shared";
import { type QuizDb, processImageUpload } from "../../storage/quizDb.js";
import { EditorLayout, type EditorSidebarSection } from "./EditorSidebar.js";

export interface QuestionEditorProps {
  db: QuizDb;
  banks: QuestionBank[];
  selectedBankId: string | null;
  onSelectBank: (bankId: string) => void;
  onBanksChanged: (nextBanks: QuestionBank[], selectId?: string) => void;
}

function makeId(prefix: string): string {
  return `${prefix}_${generateSecureToken(16).slice(0, 10)}`;
}

export function createStarterQuestion(type: QuestionType = "MULTIPLE_CHOICE"): Question {
  const id = makeId("q");
  switch (type) {
    case "MULTIPLE_CHOICE": {
      const o1 = makeId("opt");
      const o2 = makeId("opt");
      return {
        id,
        type,
        prompt: "",
        options: [
          { id: o1, text: "" },
          { id: o2, text: "" },
        ],
        correctOptionId: o1,
      };
    }
    case "IMAGE_BASED": {
      const o1 = makeId("opt");
      const o2 = makeId("opt");
      return {
        id,
        type,
        prompt: "",
        image: { url: "https://example.com/image.jpg" },
        options: [
          { id: o1, text: "" },
          { id: o2, text: "" },
        ],
        correctOptionId: o1,
      };
    }
    case "TRUE_FALSE":
      return {
        id,
        type,
        prompt: "",
        trueLabel: "True",
        falseLabel: "False",
        correctValue: true,
      };
    case "FILL_IN_THE_BLANK":
      return {
        id,
        type,
        prompt: "",
        acceptedAnswers: [""],
        caseSensitive: false,
        trimWhitespace: true,
        collapseInternalWhitespace: true,
        placeholder: "",
      };
    case "ORDERING": {
      const i1 = makeId("item");
      const i2 = makeId("item");
      return {
        id,
        type,
        prompt: "",
        items: [
          { id: i1, label: "" },
          { id: i2, label: "" },
        ],
        correctOrderIds: [i1, i2],
      };
    }
    case "NUMERIC":
      return {
        id,
        type,
        prompt: "",
        targetValue: 0,
        tolerance: 0,
      };
  }
}

export function createEmptyBank(): QuestionBank {
  const now = Date.now();
  return {
    id: makeId("bank"),
    schemaVersion: SCHEMA_VERSION,
    title: "New Quiz Sheet",
    questions: [createStarterQuestion("MULTIPLE_CHOICE")],
    createdAtMs: now,
    updatedAtMs: now,
  };
}

function cloneBank(bank: QuestionBank): QuestionBank {
  return JSON.parse(JSON.stringify(bank)) as QuestionBank;
}

function serializeBankContent(bank: QuestionBank): string {
  return JSON.stringify({
    title: bank.title,
    questions: bank.questions,
  });
}

function isDefaultEmptyBank(bank: QuestionBank): boolean {
  if (bank.title !== "New Quiz Sheet" || bank.questions.length !== 1) {
    return false;
  }
  const q = bank.questions[0];
  if (!q || q.type !== "MULTIPLE_CHOICE") {
    return false;
  }
  if (q.prompt !== "" || q.image || q.imageAlt || q.explanation) {
    return false;
  }
  if (q.options.length !== 2) {
    return false;
  }
  const [opt1, opt2] = q.options;
  return Boolean(
    opt1 &&
      opt2 &&
      opt1.text === "" &&
      opt2.text === "" &&
      q.correctOptionId === opt1.id
  );
}

type PendingSheetAction =
  | { kind: "new-sheet" }
  | { kind: "switch-bank"; targetBankId: string };

interface PendingPromptState {
  action: PendingSheetAction;
  mode: "unsaved-invalid" | "unsaved-switch" | "saved-dirty";
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function QuestionEditor({
  db,
  banks,
  selectedBankId,
  onSelectBank,
  onBanksChanged,
}: QuestionEditorProps) {
  const activeBank = banks.find((b) => b.id === selectedBankId) ?? banks[0] ?? null;
  const [draft, setDraft] = useState<QuestionBank>(() =>
    activeBank ? cloneBank(activeBank) : createEmptyBank()
  );
  const [draftSourceId, setDraftSourceId] = useState<string | null>(activeBank?.id ?? null);
  const [syncedPropBankId, setSyncedPropBankId] = useState<string | null>(activeBank?.id ?? null);
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<PendingPromptState | null>(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvTitle, setCsvTitle] = useState("Imported CSV Quiz");
  const [csvResult, setCsvResult] = useState<CsvParseResult | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);
  const [expandedImageIds, setExpandedImageIds] = useState<Record<string, boolean>>({});

  if (activeBank && activeBank.id !== syncedPropBankId) {
    setDraft(cloneBank(activeBank));
    setDraftSourceId(activeBank.id);
    setSyncedPropBankId(activeBank.id);
    setErrors([]);
    setNotice(null);
    setPendingPrompt(null);
  }

  const sourceBank = draftSourceId ? banks.find((b) => b.id === draftSourceId) ?? null : null;
  const isUnsavedDraft = sourceBank === null;
  const isSavedDirty =
    sourceBank !== null && serializeBankContent(draft) !== serializeBankContent(sourceBank);

  const templateHref = `${import.meta.env.BASE_URL || "/"}question-bank.template.csv`;

  const executeSheetAction = (
    action: PendingSheetAction,
    nextNotice: string | null = null,
    bankList: QuestionBank[] = banks
  ) => {
    if (action.kind === "new-sheet") {
      const fresh = createEmptyBank();
      setDraft(fresh);
      setDraftSourceId(null);
      setErrors([]);
      setNotice(nextNotice);
      return;
    }
    const found = bankList.find((b) => b.id === action.targetBankId);
    if (!found) return;
    onSelectBank(found.id);
    setSyncedPropBankId(found.id);
    setDraft(cloneBank(found));
    setDraftSourceId(found.id);
    setErrors([]);
    setNotice(nextNotice);
  };

  const handleCreateNewBank = async () => {
    if (isUnsavedDraft && isDefaultEmptyBank(draft)) {
      return;
    }
    if (isUnsavedDraft) {
      const candidate: QuestionBank = {
        ...draft,
        updatedAtMs: Date.now(),
      };
      const res = validateQuestionBank(candidate, 1);
      if (!res.valid) {
        setErrors(res.errors);
        setNotice(null);
        setPendingPrompt({ action: { kind: "new-sheet" }, mode: "unsaved-invalid" });
        return;
      }
      await db.saveQuestionBank(res.bank);
      const next = await db.listQuestionBanks();
      setSyncedPropBankId(res.bank.id);
      onBanksChanged(next, res.bank.id);
      executeSheetAction({ kind: "new-sheet" }, "Previous sheet saved.", next);
      return;
    }
    if (isSavedDirty) {
      setPendingPrompt({ action: { kind: "new-sheet" }, mode: "saved-dirty" });
      return;
    }
    executeSheetAction({ kind: "new-sheet" }, null);
  };

  const handleSelectBankChange = (targetValue: string) => {
    const currentValue = isUnsavedDraft ? draft.id : (draftSourceId ?? "");
    if (targetValue === currentValue) {
      return;
    }
    const action: PendingSheetAction = { kind: "switch-bank", targetBankId: targetValue };
    if (isUnsavedDraft && isDefaultEmptyBank(draft)) {
      executeSheetAction(action, null);
      return;
    }
    if (isUnsavedDraft) {
      setPendingPrompt({ action, mode: "unsaved-switch" });
      return;
    }
    if (isSavedDirty) {
      setPendingPrompt({ action, mode: "saved-dirty" });
      return;
    }
    executeSheetAction(action, null);
  };

  const handlePromptSaveAndContinue = async () => {
    if (!pendingPrompt) return;
    const { action } = pendingPrompt;
    setErrors([]);
    setNotice(null);
    const candidate: QuestionBank = {
      ...draft,
      updatedAtMs: Date.now(),
    };
    const res = validateQuestionBank(candidate, 1);
    if (!res.valid) {
      setPendingPrompt(null);
      setErrors(res.errors);
      return;
    }
    await db.saveQuestionBank(res.bank);
    const next = await db.listQuestionBanks();
    setPendingPrompt(null);
    if (action.kind === "new-sheet") {
      setSyncedPropBankId(res.bank.id);
      onBanksChanged(next, res.bank.id);
      executeSheetAction(action, "Previous sheet saved.", next);
      return;
    }
    const found = next.find((b) => b.id === action.targetBankId);
    onBanksChanged(next, found?.id ?? res.bank.id);
    if (found) {
      setSyncedPropBankId(found.id);
      setDraft(cloneBank(found));
      setDraftSourceId(found.id);
      setErrors([]);
      setNotice("Previous sheet saved.");
    }
  };

  const handlePromptDiscardAndContinue = () => {
    if (!pendingPrompt) return;
    const { action } = pendingPrompt;
    setPendingPrompt(null);
    executeSheetAction(action, null);
  };

  const handleSave = async () => {
    setErrors([]);
    setNotice(null);
    const candidate: QuestionBank = {
      ...draft,
      updatedAtMs: Date.now(),
    };
    const res = validateQuestionBank(candidate, 1);
    if (!res.valid) {
      setErrors(res.errors);
      return;
    }
    await db.saveQuestionBank(res.bank);
    const next = await db.listQuestionBanks();
    setDraft(res.bank);
    setDraftSourceId(res.bank.id);
    setSyncedPropBankId(res.bank.id);
    onBanksChanged(next, res.bank.id);
    setNotice("Question sheet saved to this browser (IndexedDB).");
  };

  const handleDeleteBank = async () => {
    if (!sourceBank) return;
    await db.deleteQuestionBank(sourceBank.id);
    const next = await db.listQuestionBanks();
    onBanksChanged(next, next[0]?.id);
    if (next[0]) {
      setDraft(cloneBank(next[0]));
      setDraftSourceId(next[0].id);
      setSyncedPropBankId(next[0].id);
    } else {
      const fresh = createEmptyBank();
      setDraft(fresh);
      setDraftSourceId(null);
      setSyncedPropBankId(null);
    }
    setNotice("Deleted question sheet.");
  };

  const updateQuestion = (index: number, nextQ: Question) => {
    const nextQuestions = [...draft.questions];
    nextQuestions[index] = nextQ;
    setDraft({ ...draft, questions: nextQuestions });
  };

  const changeQuestionType = (index: number, nextType: QuestionType) => {
    const prev = draft.questions[index];
    const fresh = createStarterQuestion(nextType);
    if (prev) {
      fresh.id = prev.id;
      fresh.prompt = prev.prompt;
      fresh.explanation = prev.explanation;
      fresh.imageAlt = prev.imageAlt;
      if (prev.image && nextType !== "IMAGE_BASED") {
        fresh.image = prev.image;
      } else if (prev.image && nextType === "IMAGE_BASED") {
        fresh.image = prev.image;
      }
    }
    updateQuestion(index, fresh);
  };

  const handleImageUpload = async (index: number, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const asset = await processImageUpload(file);
      await db.saveAsset(asset);
      const q = draft.questions[index];
      if (!q) return;
      updateQuestion(index, { ...q, image: { assetId: asset.assetId } });
      setNotice(`Uploaded ${asset.mimeType} (${Math.round(asset.byteLength / 1024)} KB).`);
      setErrors([]);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : "Failed to process image upload."]);
    }
  };

  const handleExportJson = () => {
    const res = validateQuestionBank(draft, 1);
    if (!res.valid) {
      setErrors(res.errors);
      return;
    }
    downloadTextFile(
      `${res.bank.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "quiz-bank"}.json`,
      JSON.stringify(res.bank, null, 2),
      "application/json"
    );
  };

  const handleImportJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = safeJsonParse(text, 2 * 1024 * 1024);
      if (parsed === null) {
        setErrors(["Invalid or oversized JSON file."]);
        return;
      }
      const imported = importQuestionBankFromJson(parsed);
      if (!imported.valid) {
        setErrors(imported.errors);
        return;
      }
      await db.saveQuestionBank(imported.bank);
      const next = await db.listQuestionBanks();
      setDraft(imported.bank);
      setDraftSourceId(imported.bank.id);
      setSyncedPropBankId(imported.bank.id);
      onBanksChanged(next, imported.bank.id);
      setErrors([]);
      setNotice(`Imported "${imported.bank.title}" with fresh option/item IDs.`);
    } catch (err) {
      setErrors([err instanceof Error ? err.message : "Failed to import JSON."]);
    }
  };

  const handleExportCsv = () => {
    const res = validateQuestionBank(draft, 1);
    if (!res.valid) {
      setErrors(res.errors);
      return;
    }
    const csv = exportQuestionBankToCsv(res.bank);
    downloadTextFile(
      `${res.bank.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "quiz-bank"}.csv`,
      csv,
      "text/csv;charset=utf-8"
    );
  };

  const handleCsvFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setCsvError(null);
    setCsvResult(null);
    if (!file) return;
    if (file.size > MAX_CSV_BYTES) {
      setCsvError("CSV file exceeds 1 MB limit.");
      return;
    }
    const text = await file.text();
    const parsed = parseQuestionBankCsv(text);
    setCsvResult(parsed);
    const stem = file.name.replace(/\.csv$/i, "").trim();
    if (stem) setCsvTitle(stem);
  };

  const handleCommitCsvImport = async (allowPartial: boolean) => {
    if (!csvResult || csvResult.questions.length === 0) return;
    if (!allowPartial && csvResult.errors.length > 0) return;
    const bank = buildQuestionBankFromCsv(csvTitle, csvResult.questions);
    const check = validateQuestionBank(bank, 1);
    if (!check.valid) {
      setCsvError(check.errors.join("; "));
      return;
    }
    await db.saveQuestionBank(check.bank);
    const next = await db.listQuestionBanks();
    setDraft(check.bank);
    setDraftSourceId(check.bank.id);
    setSyncedPropBankId(check.bank.id);
    onBanksChanged(next, check.bank.id);
    setCsvModalOpen(false);
    setCsvResult(null);
    setErrors([]);
    setNotice(`Imported ${check.bank.questions.length} question(s) from CSV.`);
  };

  const sidebarSections: EditorSidebarSection[] = [
    { id: "qe-sheet-manager", label: "Sheet Manager" },
    ...draft.questions.map((q, idx) => ({
      id: `qe-question-${q.id}`,
      label: `Q${idx + 1}: ${q.prompt.trim() || "Untitled"}`,
    })),
    { id: "qe-actions", label: "Save & Actions" },
  ];

  return (
    <EditorLayout title="Questions" sections={sidebarSections}>
    <div className="card">
      <div className="editor-header">
        <div>
          <h2>Question Sheet Editor</h2>
          <p className="editor-subtitle">
            Questions and answers only — points, time limits, and mode rules live in their own tabs.
          </p>
        </div>
      </div>

      {errors.length > 0 && (
        <div className="banner-error" role="alert">
          <strong>Cannot save invalid sheet:</strong>
          <ul style={{ margin: "6px 0 0 18px" }}>
            {errors.map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {notice && <div className="banner-info">{notice}</div>}

      <section id="qe-sheet-manager" className="card-subtle" style={{ marginBottom: 14 }}>
        <div className="sheet-manager-header">
          <strong>Sheet Manager</strong>
          <div
            className="quick-action-pills"
            role="group"
            aria-label="Sheet import and export actions"
          >
            <button
              type="button"
              className="quick-action-pill"
              onClick={() => setCsvModalOpen(true)}
            >
              Import CSV
            </button>
            <button type="button" className="quick-action-pill" onClick={handleExportCsv}>
              Export CSV
            </button>
            <label className="quick-action-pill">
              Import JSON
              <input type="file" accept=".json,application/json" onChange={handleImportJson} hidden />
            </label>
            <button type="button" className="quick-action-pill" onClick={handleExportJson}>
              Export JSON
            </button>
          </div>
        </div>

        <div className="sheet-manager-fields">
          <div className="field">
            <label htmlFor="saved-bank-select">Saved Sheets</label>
            <select
              id="saved-bank-select"
              value={isUnsavedDraft ? draft.id : (draftSourceId ?? "")}
              onChange={(e) => handleSelectBankChange(e.target.value)}
            >
              {isUnsavedDraft && (
                <option value={draft.id}>
                  {draft.title.trim() || "New Quiz Sheet"} (unsaved)
                </option>
              )}
              {banks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title} ({b.questions.length} Qs)
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="bank-title-input">Sheet Title</label>
            <input
              id="bank-title-input"
              type="text"
              value={draft.title}
              maxLength={200}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </div>
          <div className="sheet-manager-new">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void handleCreateNewBank()}
            >
              + New Sheet
            </button>
          </div>
        </div>

        <span className="field-hint">
          Quizzes are saved on this device only (IndexedDB). Clearing <strong>site data</strong> removes them; use Export JSON or CSV for backups.
        </span>
      </section>

      {draft.questions.map((q, idx) => (
        <div key={q.id} id={`qe-question-${q.id}`} className="question-card">
          <div className="question-card-header">
            <span className="question-badge">Question {idx + 1}</span>
            <div className="question-header-controls">
              <select
                aria-label={`Question ${idx + 1} type`}
                value={q.type}
                onChange={(e) => changeQuestionType(idx, e.target.value as QuestionType)}
              >
                <option value="MULTIPLE_CHOICE">Multiple Choice</option>
                <option value="IMAGE_BASED">Image Based</option>
                <option value="TRUE_FALSE">True / False</option>
                <option value="FILL_IN_THE_BLANK">Fill in the Blank</option>
                <option value="ORDERING">Ordering</option>
                <option value="NUMERIC">Numeric</option>
              </select>
              {draft.questions.length > 1 && (
                <button
                  type="button"
                  className="btn btn-danger btn-sm btn-icon-remove"
                  aria-label={`Remove question ${idx + 1}`}
                  title={`Remove question ${idx + 1}`}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      questions: draft.questions.filter((_, i) => i !== idx),
                    })
                  }
                >
                  ×
                </button>
              )}
            </div>
          </div>

          {q.type === "IMAGE_BASED" ? (
            <div className="field">
              <label>Prompt</label>
              <input
                type="text"
                value={q.prompt}
                maxLength={1000}
                placeholder="Enter question prompt..."
                onChange={(e) => updateQuestion(idx, { ...q, prompt: e.target.value })}
              />
            </div>
          ) : (
            <div className="prompt-with-image-row">
              <div className="field">
                <label>Prompt</label>
                <input
                  type="text"
                  value={q.prompt}
                  maxLength={1000}
                  placeholder="Enter question prompt..."
                  onChange={(e) => updateQuestion(idx, { ...q, prompt: e.target.value })}
                />
              </div>
              <button
                type="button"
                className={`btn btn-sm ${q.image ? "btn-primary" : "btn-secondary"}`}
                aria-expanded={Boolean(expandedImageIds[q.id])}
                onClick={() =>
                  setExpandedImageIds((prev) => ({
                    ...prev,
                    [q.id]: !prev[q.id],
                  }))
                }
              >
                {expandedImageIds[q.id]
                  ? "Hide Image"
                  : q.image
                    ? "Image ✓"
                    : "+ Image"}
              </button>
            </div>
          )}

          {(q.type === "IMAGE_BASED" || Boolean(expandedImageIds[q.id])) && (
            <>
              <div className="image-fields-row">
                <div className="field">
                  <label>Image URL (https://{q.type === "IMAGE_BASED" ? ", req." : ", opt."})</label>
                  <input
                    type="url"
                    value={q.image && "url" in q.image ? q.image.url ?? "" : ""}
                    placeholder="https://..."
                    onChange={(e) => {
                      const val = e.target.value.trim();
                      if (!val) {
                        if (q.type !== "IMAGE_BASED") {
                          const next = { ...q };
                          delete next.image;
                          updateQuestion(idx, next);
                        }
                        return;
                      }
                      const imageRef: AssetRef = { url: val };
                      if (!isValidHttpsUrl(val)) {
                        setErrors(["Image URL must start with https://"]);
                      } else {
                        setErrors([]);
                      }
                      updateQuestion(idx, { ...q, image: imageRef });
                    }}
                  />
                </div>
                <div className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer", whiteSpace: "nowrap" }}>
                    Upload Image
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => handleImageUpload(idx, e)}
                      hidden
                    />
                  </label>
                  {q.image && q.type !== "IMAGE_BASED" && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const next = { ...q };
                        delete next.image;
                        updateQuestion(idx, next);
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="field">
                  <label>Image Alt Text</label>
                  <input
                    type="text"
                    value={q.imageAlt ?? ""}
                    maxLength={300}
                    placeholder="Optional description..."
                    onChange={(e) => updateQuestion(idx, { ...q, imageAlt: e.target.value || undefined })}
                  />
                </div>
              </div>
              {q.image && "assetId" in q.image && (
                <div style={{ marginBottom: 8 }}>
                  <span className="pill ok">Uploaded image attached</span>
                </div>
              )}
            </>
          )}

          <div className="field">
            <label>Explanation (shown on reveal)</label>
            <input
              type="text"
              value={q.explanation ?? ""}
              maxLength={2000}
              placeholder="Optional explanation..."
              onChange={(e) => updateQuestion(idx, { ...q, explanation: e.target.value || undefined })}
            />
          </div>

          {(q.type === "MULTIPLE_CHOICE" || q.type === "IMAGE_BASED") && (
            <div>
              <strong style={{ display: "block", marginBottom: 8, fontSize: "0.9rem" }}>
                Options (2–6) — select the correct answer
              </strong>
              {q.options.map((opt, optIdx) => (
                <div key={opt.id} className="option-row">
                  <input
                    type="radio"
                    name={`correct-${q.id}`}
                    checked={q.correctOptionId === opt.id}
                    onChange={() => updateQuestion(idx, { ...q, correctOptionId: opt.id })}
                    aria-label={`Mark option ${optIdx + 1} correct`}
                  />
                  <input
                    type="text"
                    className="option-input"
                    value={opt.text}
                    maxLength={200}
                    placeholder={`Option ${optIdx + 1}`}
                    onChange={(e) => {
                      const opts = [...q.options];
                      opts[optIdx] = { ...opt, text: e.target.value };
                      updateQuestion(idx, { ...q, options: opts });
                    }}
                  />
                  {q.options.length > 2 && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const opts = q.options.filter((_, i) => i !== optIdx);
                        const correctOptionId =
                          q.correctOptionId === opt.id ? opts[0]!.id : q.correctOptionId;
                        updateQuestion(idx, { ...q, options: opts, correctOptionId });
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {q.options.length < 6 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    updateQuestion(idx, {
                      ...q,
                      options: [...q.options, { id: makeId("opt"), text: "" }],
                    })
                  }
                >
                  + Add Option
                </button>
              )}
            </div>
          )}

          {q.type === "TRUE_FALSE" && (
            <div className="three-col-fields">
              <div className="field">
                <label>True Label</label>
                <input
                  type="text"
                  value={q.trueLabel}
                  onChange={(e) => updateQuestion(idx, { ...q, trueLabel: e.target.value })}
                />
              </div>
              <div className="field">
                <label>False Label</label>
                <input
                  type="text"
                  value={q.falseLabel}
                  onChange={(e) => updateQuestion(idx, { ...q, falseLabel: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Correct Answer</label>
                <select
                  value={String(q.correctValue)}
                  onChange={(e) =>
                    updateQuestion(idx, { ...q, correctValue: e.target.value === "true" })
                  }
                >
                  <option value="true">{q.trueLabel || "True"}</option>
                  <option value="false">{q.falseLabel || "False"}</option>
                </select>
              </div>
            </div>
          )}

          {q.type === "FILL_IN_THE_BLANK" && (
            <div>
              <div className="field">
                <label>Accepted Answers (separated by |)</label>
                <input
                  type="text"
                  value={q.acceptedAnswers.join("|")}
                  placeholder="Paris|paris"
                  onChange={(e) =>
                    updateQuestion(idx, {
                      ...q,
                      acceptedAnswers: e.target.value.split("|"),
                    })
                  }
                />
              </div>
              <div className="row">
                <label className="row">
                  <input
                    type="checkbox"
                    checked={q.caseSensitive}
                    onChange={(e) =>
                      updateQuestion(idx, { ...q, caseSensitive: e.target.checked })
                    }
                  />
                  Case sensitive
                </label>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={q.trimWhitespace}
                    onChange={(e) =>
                      updateQuestion(idx, { ...q, trimWhitespace: e.target.checked })
                    }
                  />
                  Trim whitespace
                </label>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={q.collapseInternalWhitespace}
                    onChange={(e) =>
                      updateQuestion(idx, {
                        ...q,
                        collapseInternalWhitespace: e.target.checked,
                      })
                    }
                  />
                  Collapse spaces
                </label>
              </div>
            </div>
          )}

          {q.type === "ORDERING" && (
            <div>
              <strong style={{ display: "block", marginBottom: 6 }}>
                Items in Correct Order (top to bottom; shuffled when shown to players)
              </strong>
              {q.items.map((item, itemIdx) => (
                <div key={item.id} className="row" style={{ marginBottom: 6 }}>
                  <span className="pill">{itemIdx + 1}</span>
                  <input
                    type="text"
                    style={{ flex: 1, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--border)" }}
                    value={item.label}
                    maxLength={200}
                    onChange={(e) => {
                      const items = [...q.items];
                      items[itemIdx] = { ...item, label: e.target.value };
                      updateQuestion(idx, {
                        ...q,
                        items,
                        correctOrderIds: items.map((x) => x.id),
                      });
                    }}
                  />
                  {q.items.length > 2 && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        const items = q.items.filter((_, i) => i !== itemIdx);
                        updateQuestion(idx, {
                          ...q,
                          items,
                          correctOrderIds: items.map((x) => x.id),
                        });
                      }}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {q.items.length < 6 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    const nextItems = [...q.items, { id: makeId("item"), label: "" }];
                    updateQuestion(idx, {
                      ...q,
                      items: nextItems,
                      correctOrderIds: nextItems.map((x) => x.id),
                    });
                  }}
                >
                  + Add Item
                </button>
              )}
            </div>
          )}

          {q.type === "NUMERIC" && (
            <div className="row">
              <div className="field" style={{ flex: 1 }}>
                <label>Target Value</label>
                <input
                  type="number"
                  step="any"
                  value={q.targetValue}
                  onChange={(e) =>
                    updateQuestion(idx, { ...q, targetValue: Number(e.target.value) })
                  }
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>Tolerance (±)</label>
                <input
                  type="number"
                  step="any"
                  min={0}
                  value={q.tolerance}
                  onChange={(e) =>
                    updateQuestion(idx, { ...q, tolerance: Number(e.target.value) })
                  }
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label>Unit (optional)</label>
                <input
                  type="text"
                  value={q.unit ?? ""}
                  maxLength={50}
                  onChange={(e) =>
                    updateQuestion(idx, { ...q, unit: e.target.value || undefined })
                  }
                />
              </div>
            </div>
          )}
        </div>
      ))}

      <div id="qe-actions" className="editor-footer-bar">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() =>
            setDraft({
              ...draft,
              questions: [...draft.questions, createStarterQuestion("MULTIPLE_CHOICE")],
            })
          }
        >
          + Add Question
        </button>
        <div className="row">
          {sourceBank && (
            <button type="button" className="btn btn-danger" onClick={handleDeleteBank}>
              Delete Sheet
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={handleSave}>
            Save Question Sheet
          </button>
        </div>
      </div>

      {pendingPrompt && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Unsaved Sheet Changes"
        >
          <div className="modal-panel">
            {pendingPrompt.mode === "unsaved-invalid" && (
              <>
                <h3 style={{ marginTop: 0 }}>Sheet is incomplete</h3>
                <p style={{ color: "var(--text-muted)" }}>
                  Your current unsaved sheet has changes that cannot be saved yet. Keep editing to
                  fix the validation errors, or discard it and start a new sheet.
                </p>
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPendingPrompt(null)}
                  >
                    Keep Editing
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handlePromptDiscardAndContinue}
                  >
                    Discard &amp; Start New
                  </button>
                </div>
              </>
            )}

            {pendingPrompt.mode === "unsaved-switch" && (
              <>
                <h3 style={{ marginTop: 0 }}>Save unsaved sheet?</h3>
                <p style={{ color: "var(--text-muted)" }}>
                  You have unsaved changes on &ldquo;{draft.title.trim() || "New Quiz Sheet"}
                  &rdquo;. Save it before switching, or discard it.
                </p>
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPendingPrompt(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handlePromptDiscardAndContinue}
                  >
                    Discard &amp; Switch
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handlePromptSaveAndContinue()}
                  >
                    Save &amp; Switch
                  </button>
                </div>
              </>
            )}

            {pendingPrompt.mode === "saved-dirty" && (
              <>
                <h3 style={{ marginTop: 0 }}>Update existing sheet?</h3>
                <p style={{ color: "var(--text-muted)" }}>
                  You have unsaved changes to &ldquo;{sourceBank?.title ?? draft.title}&rdquo;. Do
                  you want to update the existing sheet or revert your changes?
                </p>
                <div className="row" style={{ justifyContent: "flex-end" }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setPendingPrompt(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={handlePromptDiscardAndContinue}
                  >
                    {pendingPrompt.action.kind === "new-sheet"
                      ? "Revert & Start New"
                      : "Revert & Switch"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handlePromptSaveAndContinue()}
                  >
                    {pendingPrompt.action.kind === "new-sheet"
                      ? "Update & Start New"
                      : "Update & Switch"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {csvModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Import Question CSV">
          <div className="modal-panel">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Import Question Bank CSV</h3>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCsvModalOpen(false)}
              >
                Close
              </button>
            </div>
            <p style={{ color: "var(--text-muted)", marginTop: 0 }}>
              Upload a UTF-8 <code>.csv</code> file (max 1 MB, 200 questions). Need the column format?{" "}
              <a href={templateHref} download="question-bank.template.csv">
                Download CSV template
              </a>
            </p>
            <div className="row" style={{ marginBottom: 12 }}>
              <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                <label htmlFor="csv-title-input">Imported Sheet Title</label>
                <input
                  id="csv-title-input"
                  type="text"
                  value={csvTitle}
                  onChange={(e) => setCsvTitle(e.target.value)}
                />
              </div>
              <div className="field" style={{ flex: 1, marginBottom: 0 }}>
                <label htmlFor="csv-file-input">Choose .csv File</label>
                <input id="csv-file-input" type="file" accept=".csv,text/csv" onChange={handleCsvFileSelected} />
              </div>
            </div>

            {csvError && <div className="banner-error">{csvError}</div>}

            {csvResult && (
              <div>
                <p>
                  Parsed <strong>{csvResult.questions.length}</strong> valid row(s) out of{" "}
                  <strong>{csvResult.totalDataRows}</strong> data row(s).
                </p>

                {csvResult.errors.length > 0 && (
                  <div className="banner-error">
                    <strong>Validation Errors ({csvResult.errors.length}):</strong>
                    <ul style={{ margin: "6px 0 0 18px", maxHeight: 160, overflowY: "auto" }}>
                      {csvResult.errors.map((err, idx) => (
                        <li key={idx}>
                          Row {err.row} ({err.field}): {err.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {csvResult.questions.length > 0 && (
                  <div className="table-scroll" style={{ maxHeight: 220, marginBottom: 12 }}>
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Type</th>
                          <th>Prompt</th>
                        </tr>
                      </thead>
                      <tbody>
                        {csvResult.questions.map((q, idx) => (
                          <tr key={q.id}>
                            <td>{idx + 1}</td>
                            <td>{q.type}</td>
                            <td>{q.prompt}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="row" style={{ justifyContent: "flex-end" }}>
                  {csvResult.errors.length === 0 ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleCommitCsvImport(false)}
                    >
                      Import {csvResult.questions.length} Questions
                    </button>
                  ) : (
                    csvResult.questions.length > 0 && (
                      <button
                        type="button"
                        className="btn btn-danger"
                        onClick={() => void handleCommitCsvImport(true)}
                      >
                        Import {csvResult.questions.length} Valid Rows and Skip Errors
                      </button>
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
    </EditorLayout>
  );
}
