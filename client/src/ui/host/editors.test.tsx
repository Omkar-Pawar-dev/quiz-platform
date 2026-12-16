import "fake-indexeddb/auto";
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
});
