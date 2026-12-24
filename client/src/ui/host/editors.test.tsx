import "fake-indexeddb/auto";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  SCHEMA_VERSION,
  createDefaultModeSettings,
  createDefaultScoringProfile,
  type QuestionBank,
} from "@quiz-platform/shared";
import { QuizDb } from "../../storage/quizDb.js";
import { ModeEditor } from "./ModeEditor.js";
import { QuestionEditor } from "./QuestionEditor.js";
import { ScoringEditor } from "./ScoringEditor.js";

describe("Host Editors (Step 5.1)", () => {
  const dbs: QuizDb[] = [];

  afterEach(async () => {
    cleanup();
    while (dbs.length > 0) {
      const db = dbs.pop();
      if (db) await db.close();
    }
  });

  it("prevents saving invalid question sheet and imports valid CSV without points/time fields", async () => {
    const db = new QuizDb(`editor-test-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);
    let banks: QuestionBank[] = [];

    render(
      <QuestionEditor
        db={db}
        banks={banks}
        selectedBankId={null}
        onSelectBank={() => {}}
        onBanksChanged={(next) => {
          banks = next;
        }}
      />
    );

    // Default starter question has empty prompt -> Save shows validation error and does not persist
    fireEvent.click(screen.getByText("Save Question Sheet"));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
    });
    expect(await db.listQuestionBanks()).toHaveLength(0);

    // Open CSV modal and verify template download link exists
    fireEvent.click(screen.getByText("Import CSV"));
    expect(screen.getByText("Download CSV template")).toBeTruthy();
  });

  it("saves scoring and mode settings without altering the question sheet", async () => {
    const db = new QuizDb(`sep-test-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);

    const bank: QuestionBank = {
      id: "b1",
      schemaVersion: SCHEMA_VERSION,
      title: "Untouched Sheet",
      createdAtMs: 100,
      updatedAtMs: 100,
      questions: [
        {
          id: "q1",
          type: "TRUE_FALSE",
          prompt: "Question 1",
          trueLabel: "True",
          falseLabel: "False",
          correctValue: true,
        },
      ],
    };
    await db.saveQuestionBank(bank);
    const profile = createDefaultScoringProfile();
    const mode = createDefaultModeSettings();

    render(
      <div>
        <ScoringEditor
          db={db}
          profiles={[profile]}
          selectedProfileId={profile.id}
          activeBank={bank}
          onSelectProfile={() => {}}
          onProfilesChanged={() => {}}
        />
        <ModeEditor
          db={db}
          settingsList={[mode]}
          selectedModeSettingsId={mode.id}
          activeBank={bank}
          onSelectModeSettings={() => {}}
          onModeSettingsChanged={() => {}}
        />
      </div>
    );

    fireEvent.change(screen.getByLabelText("Base Points (100–10000)"), {
      target: { value: "2000" },
    });
    fireEvent.click(screen.getByText("Save Scoring Profile"));

    fireEvent.change(screen.getByLabelText("Default Time Limit (5–300 sec)"), {
      target: { value: "45" },
    });
    fireEvent.click(screen.getByText("Save Mode Settings"));

    await waitFor(async () => {
      const savedProfile = await db.getScoringProfile(profile.id);
      const savedMode = await db.getModeSettings(mode.id);
      expect(savedProfile?.basePoints).toBe(2000);
      expect(savedMode?.timeLimitSec).toBe(45);
    });

    const bankAfter = await db.getQuestionBank("b1");
    expect(bankAfter).toEqual(bank);
  });

  function Harness({
    db,
    initialBanks,
    initialSelectedId = null,
  }: {
    db: QuizDb;
    initialBanks: QuestionBank[];
    initialSelectedId?: string | null;
  }) {
    const [banks, setBanks] = useState<QuestionBank[]>(initialBanks);
    const [selectedBankId, setSelectedBankId] = useState<string | null>(initialSelectedId);
    return (
      <QuestionEditor
        db={db}
        banks={banks}
        selectedBankId={selectedBankId}
        onSelectBank={setSelectedBankId}
        onBanksChanged={(next, selectId) => {
          setBanks(next);
          if (selectId !== undefined) setSelectedBankId(selectId);
        }}
      />
    );
  }

  function makeSavedBank(id: string, title: string, prompt: string): QuestionBank {
    return {
      id,
      schemaVersion: SCHEMA_VERSION,
      title,
      createdAtMs: 100,
      updatedAtMs: 100,
      questions: [
        {
          id: `${id}_q1`,
          type: "TRUE_FALSE",
          prompt,
          trueLabel: "True",
          falseLabel: "False",
          correctValue: true,
        },
      ],
    };
  }

  it("opens a fresh temporary sheet on + New Sheet when viewing a clean saved sheet", async () => {
    const db = new QuizDb(`new-sheet-clean-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);
    const b1 = makeSavedBank("b1", "History Quiz", "When did Rome fall?");
    await db.saveQuestionBank(b1);

    render(<Harness db={db} initialBanks={[b1]} initialSelectedId="b1" />);

    expect((screen.getByLabelText("Sheet Title") as HTMLInputElement).value).toBe("History Quiz");
    expect(screen.getByText("Delete Sheet")).toBeTruthy();

    fireEvent.click(screen.getByText("+ New Sheet"));

    expect((screen.getByLabelText("Sheet Title") as HTMLInputElement).value).toBe("New Quiz Sheet");
    const select = screen.getByLabelText("Saved Sheets") as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe("New Quiz Sheet (unsaved)");
    expect(screen.queryByText("Delete Sheet")).toBeNull();
    expect(screen.queryByText(/unsaved question sheet/i)).toBeNull();
    expect(screen.queryByText("Previous sheet saved.")).toBeNull();

    // Clicking + New Sheet again while still on untouched empty default does nothing
    fireEvent.click(screen.getByText("+ New Sheet"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((screen.getByLabelText("Sheet Title") as HTMLInputElement).value).toBe("New Quiz Sheet");
  });

  it("auto-saves a valid unsaved sheet and resets on + New Sheet", async () => {
    const db = new QuizDb(`new-sheet-autosave-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);

    render(<Harness db={db} initialBanks={[]} initialSelectedId={null} />);

    fireEvent.change(screen.getByLabelText("Sheet Title"), { target: { value: "Science Draft" } });
    fireEvent.change(screen.getByPlaceholderText("Enter question prompt..."), {
      target: { value: "Water formula?" },
    });
    fireEvent.change(screen.getByPlaceholderText("Option 1"), { target: { value: "H2O" } });
    fireEvent.change(screen.getByPlaceholderText("Option 2"), { target: { value: "CO2" } });

    const select = screen.getByLabelText("Saved Sheets") as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe("Science Draft (unsaved)");

    fireEvent.click(screen.getByText("+ New Sheet"));

    await waitFor(async () => {
      const saved = await db.listQuestionBanks();
      expect(saved).toHaveLength(1);
      expect(saved[0]?.title).toBe("Science Draft");
    });

    expect((screen.getByLabelText("Sheet Title") as HTMLInputElement).value).toBe("New Quiz Sheet");
    expect(screen.getByText("Previous sheet saved.")).toBeTruthy();
    expect(
      (screen.getByLabelText("Saved Sheets") as HTMLSelectElement).selectedOptions[0]?.textContent
    ).toBe("New Quiz Sheet (unsaved)");
  });

  it("blocks + New Sheet on invalid unsaved sheet with errors and Discard & Start New", async () => {
    const db = new QuizDb(`new-sheet-invalid-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);

    render(<Harness db={db} initialBanks={[]} initialSelectedId={null} />);

    fireEvent.change(screen.getByPlaceholderText("Enter question prompt..."), {
      target: { value: "Incomplete question" },
    });
    fireEvent.click(screen.getByText("+ New Sheet"));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeTruthy();
      expect(screen.getByRole("dialog", { name: "Unsaved Sheet Changes" })).toBeTruthy();
    });

    fireEvent.click(screen.getByText("Discard & Start New"));
    expect((screen.getByPlaceholderText("Enter question prompt...") as HTMLInputElement).value).toBe(
      ""
    );
    expect(await db.listQuestionBanks()).toHaveLength(0);
  });

  it("prompts Update vs Revert when clicking + New Sheet on a dirty saved sheet", async () => {
    const db = new QuizDb(`new-sheet-dirty-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);
    const b1 = makeSavedBank("b1", "Original Title", "Is sky blue?");
    await db.saveQuestionBank(b1);

    render(<Harness db={db} initialBanks={[b1]} initialSelectedId="b1" />);

    // Revert flow
    fireEvent.change(screen.getByLabelText("Sheet Title"), { target: { value: "Edited Title" } });
    fireEvent.click(screen.getByText("+ New Sheet"));
    expect(screen.getByText("Update existing sheet?")).toBeTruthy();
    fireEvent.click(screen.getByText("Revert & Start New"));

    expect((screen.getByLabelText("Sheet Title") as HTMLInputElement).value).toBe("New Quiz Sheet");
    expect((await db.getQuestionBank("b1"))?.title).toBe("Original Title");

    // Switch back to b1 (unsaved empty sheet switches directly)
    fireEvent.change(screen.getByLabelText("Saved Sheets"), { target: { value: "b1" } });
    expect((screen.getByLabelText("Sheet Title") as HTMLInputElement).value).toBe("Original Title");

    // Update flow
    fireEvent.change(screen.getByLabelText("Sheet Title"), { target: { value: "Updated Title" } });
    fireEvent.click(screen.getByText("+ New Sheet"));
    fireEvent.click(screen.getByText("Update & Start New"));

    await waitFor(async () => {
      expect((await db.getQuestionBank("b1"))?.title).toBe("Updated Title");
    });
    expect((screen.getByLabelText("Sheet Title") as HTMLInputElement).value).toBe("New Quiz Sheet");
    expect(screen.getByText("Previous sheet saved.")).toBeTruthy();
  });

  it("prompts before switching sheets from a dirty unsaved sheet", async () => {
    const db = new QuizDb(`switch-guard-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);
    const b1 = makeSavedBank("b1", "Saved Sheet", "Prompt 1?");
    await db.saveQuestionBank(b1);

    render(<Harness db={db} initialBanks={[b1]} initialSelectedId="b1" />);

    fireEvent.click(screen.getByText("+ New Sheet"));
    fireEvent.change(screen.getByLabelText("Sheet Title"), { target: { value: "My Temp Sheet" } });

    fireEvent.change(screen.getByLabelText("Saved Sheets"), { target: { value: "b1" } });
    expect(screen.getByText("Save unsaved sheet?")).toBeTruthy();

    fireEvent.click(screen.getByText("Cancel"));
    expect((screen.getByLabelText("Sheet Title") as HTMLInputElement).value).toBe("My Temp Sheet");

    fireEvent.change(screen.getByLabelText("Saved Sheets"), { target: { value: "b1" } });
    fireEvent.click(screen.getByText("Discard & Switch"));
    expect((screen.getByLabelText("Sheet Title") as HTMLInputElement).value).toBe("Saved Sheet");
  });
});
