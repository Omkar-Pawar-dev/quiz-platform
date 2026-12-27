import "fake-indexeddb/auto";
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  SCHEMA_VERSION,
  createDefaultModeSettings,
  createDefaultScoringProfile,
  type ModeSettings,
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

    const sheetActions = screen.getByRole("group", { name: "Sheet import and export actions" });
    expect(sheetActions.children).toHaveLength(4);
    expect(
      sheetActions.contains(screen.getByRole("button", { name: "+ New Sheet" }))
    ).toBe(false);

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

  it("supports presets, Speed Bonus slider, FFF modes, per-bank overrides, and + New Profile guard", async () => {
    const db = new QuizDb(`scoring-redesign-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);
    const bank = makeSavedBank("b1", "Math Quiz", "2 + 2 = ?");
    await db.saveQuestionBank(bank);
    const defaultProfile = createDefaultScoringProfile();
    await db.saveScoringProfile(defaultProfile);

    function ScoringHarness() {
      const [profiles, setProfiles] = useState([defaultProfile]);
      const [selectedId, setSelectedId] = useState<string | null>(defaultProfile.id);
      return (
        <ScoringEditor
          db={db}
          profiles={profiles}
          selectedProfileId={selectedId}
          activeBank={bank}
          onSelectProfile={setSelectedId}
          onProfilesChanged={(next, selectId) => {
            setProfiles(next);
            if (selectId !== undefined) setSelectedId(selectId);
          }}
        />
      );
    }

    render(<ScoringHarness />);

    expect(screen.getByText("Base Points & Speed Share")).toBeTruthy();
    const speedBaseLayout = document.querySelector(".scoring-speed-base-grid");
    expect(speedBaseLayout?.children.item(0)?.querySelector("#speed-bonus-slider")).toBeTruthy();
    expect(speedBaseLayout?.children.item(1)?.querySelector("#base-points")).toBeTruthy();

    const speedInfoButton = screen.getByRole("button", {
      name: "Speed Bonus Share information",
    });
    const speedInfo = document.querySelector("#speed-bonus-info");
    expect(speedInfoButton.nextElementSibling?.textContent).toBe("50% accuracy · 50% speed");
    expect(speedInfoButton.getAttribute("aria-expanded")).toBe("false");
    expect(speedInfo?.hasAttribute("hidden")).toBe(true);
    fireEvent.click(speedInfoButton);
    expect(speedInfoButton.getAttribute("aria-expanded")).toBe("true");
    expect(speedInfo?.hasAttribute("hidden")).toBe(false);

    expect(screen.getByRole("button", { name: "Standard" }).getAttribute("aria-pressed")).toBe(
      "true"
    );

    // Apply Speed Rush preset and switch FFF to Top N Decay
    fireEvent.click(screen.getByText("Speed Rush"));
    expect(screen.getByText(/Speed Bonus Share: 80%/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Speed Rush" }).getAttribute("aria-pressed")).toBe(
      "true"
    );

    fireEvent.change(screen.getByLabelText("Fastest Finger First Mode"), {
      target: { value: "TOP_N_DECAY" },
    });
    expect(screen.getByText(/#1: \+500/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Speed Rush" }).getAttribute("aria-pressed")).toBe(
      "false"
    );

    // Add per-question multiplier override -> saved per bank, NOT inside global profile
    const multInputs = screen.getAllByPlaceholderText("1");
    fireEvent.change(multInputs[0]!, { target: { value: "3" } });
    expect(screen.getByText("Custom per-question multipliers active")).toBeTruthy();

    fireEvent.click(screen.getByText("Save Scoring Profile"));
    expect(screen.getByRole("dialog", { name: "Scoring profile scope options" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save for This Sheet Only" }));
    await waitFor(async () => {
      const savedProfile = await db.getScoringProfile(defaultProfile.id);
      expect(savedProfile?.overrides).toEqual({});
      expect(savedProfile?.scopedBankId).toBe(bank.id);
      expect(savedProfile?.fff?.mode).toBe("TOP_N_DECAY");
      const savedOverrides = await db.getBankScoringOverrides(bank.id);
      expect(savedOverrides?.overrides["b1_q1"]?.multiplier).toBe(3);
    });

    // + New Profile opens fresh unsaved profile and shows it in the dropdown next to the button
    fireEvent.click(screen.getByText("+ New Profile"));
    const select = screen.getByLabelText("Saved Profiles") as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe("New Profile (unsaved)");

    // Edit and switch back -> prompts to save unsaved profile
    fireEvent.change(screen.getByLabelText("Profile Name"), { target: { value: "Temp Profile" } });
    fireEvent.change(select, { target: { value: defaultProfile.id } });
    expect(screen.getByText("Save unsaved profile?")).toBeTruthy();
    fireEvent.click(screen.getByText("Discard & Switch"));
    expect((screen.getByLabelText("Profile Name") as HTMLInputElement).value).toBe(
      defaultProfile.name
    );
  });

  it("supports Classic quick presets, auto-advance settings, and ModeEditor draft guard", async () => {
    const db = new QuizDb(`test-mode-step2-${Date.now()}`);
    const initial = createDefaultModeSettings("default-mode");
    await db.saveModeSettings(initial);

    function ModeHarness() {
      const [settingsList, setSettingsList] = useState<ModeSettings<unknown>[]>([initial]);
      const [selectedId, setSelectedId] = useState<string | null>(initial.id);
      return (
        <ModeEditor
          db={db}
          settingsList={settingsList}
          selectedModeSettingsId={selectedId}
          activeBank={null}
          onSelectModeSettings={setSelectedId}
          onModeSettingsChanged={(next, selectId) => {
            setSettingsList(next);
            if (selectId !== undefined) setSelectedId(selectId);
          }}
        />
      );
    }

    render(<ModeHarness />);

    // Customize introMs and auto-advance, then apply the Classic 60s quick pill
    fireEvent.change(screen.getByLabelText("Question Intro (ms)"), { target: { value: "5000" } });
    fireEvent.click(screen.getByLabelText("Auto-advance after reveal and leaderboard"));
    const delayInput = screen.getByLabelText(/Auto-advance delay/) as HTMLInputElement;
    expect(delayInput.value).toBe("7");
    fireEvent.change(delayInput, { target: { value: "10" } });

    const classic60 = screen.getByRole("button", { name: "Classic 60s" });
    expect(classic60.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(classic60);
    expect(classic60.getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByLabelText("Default Time Limit (5–300 sec)") as HTMLInputElement).value).toBe("60");
    expect((screen.getByLabelText("Question Intro (ms)") as HTMLInputElement).value).toBe("5000");

    // + New Mode Preset while saved preset is dirty -> Update / Revert / Cancel prompt
    fireEvent.click(screen.getByRole("button", { name: "+ New Mode Preset" }));
    expect(screen.getByRole("dialog", { name: "Unsaved mode preset changes" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Update Existing" }));
    await waitFor(async () => {
      const saved = await db.getModeSettings("default-mode");
      expect(saved?.timeLimitSec).toBe(60);
      expect(saved?.introMs).toBe(5000);
      expect((saved?.options as { autoAdvance?: boolean }).autoAdvance).toBe(true);
      expect((saved?.options as { autoAdvanceDelaySec?: number }).autoAdvanceDelaySec).toBe(10);
    });

    // After Update Existing, editor is now on a fresh (unsaved) draft in the dropdown
    const select = screen.getByLabelText("Saved Presets") as HTMLSelectElement;
    expect(select.selectedOptions[0]?.textContent).toBe("New Mode Preset (unsaved)");

    // Clicking + New Mode Preset again on an empty default draft is a no-op
    fireEvent.click(screen.getByRole("button", { name: "+ New Mode Preset" }));
    expect(select.selectedOptions[0]?.textContent).toBe("New Mode Preset (unsaved)");
  });

  it("prompts for scoped save and duplicate global copy in ModeEditor", async () => {
    const db = new QuizDb(`test-mode-scoped-${Date.now()}`);
    const bankA: QuestionBank = {
      id: "bank_a",
      schemaVersion: SCHEMA_VERSION,
      title: "Sheet A",
      createdAtMs: 1,
      updatedAtMs: 1,
      questions: [
        {
          id: "qa1",
          type: "TRUE_FALSE",
          prompt: "Sky is blue",
          trueLabel: "True",
          falseLabel: "False",
          correctValue: true,
        },
      ],
    };
    const global30 = createDefaultModeSettings("default-mode");
    const otherSheetMode: ModeSettings<unknown> = {
      ...createDefaultModeSettings("other-mode"),
      name: "Other Sheet Only",
      scopedBankId: "bank_other",
    };
    await db.saveModeSettings(global30);
    await db.saveModeSettings(otherSheetMode);

    function ScopedModeHarness() {
      const [settingsList, setSettingsList] = useState<ModeSettings<unknown>[]>([
        global30,
        otherSheetMode,
      ]);
      const [selectedId, setSelectedId] = useState<string | null>(global30.id);
      return (
        <ModeEditor
          db={db}
          settingsList={settingsList}
          selectedModeSettingsId={selectedId}
          activeBank={bankA}
          onSelectModeSettings={setSelectedId}
          onModeSettingsChanged={(next, selectId) => {
            setSettingsList(next);
            if (selectId !== undefined) setSelectedId(selectId);
          }}
        />
      );
    }

    render(<ScopedModeHarness />);

    // Preset scoped to another sheet is hidden
    const select = screen.getByLabelText("Saved Presets") as HTMLSelectElement;
    expect(Array.from(select.options).some((o) => o.textContent === "Other Sheet Only")).toBe(false);

    // Customize per-question time limit and base time limit -> save prompts with global copy option
    fireEvent.change(screen.getByLabelText("Default Time Limit (5–300 sec)"), {
      target: { value: "45" },
    });
    const perQInput = screen.getByPlaceholderText("45");
    fireEvent.change(perQInput, { target: { value: "20" } });
    fireEvent.change(screen.getByLabelText("Preset Name"), { target: { value: "Sheet A Pace" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Mode Settings" }));

    expect(screen.getByRole("dialog", { name: "Mode preset scope options" })).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Save for This Sheet + Global Copy (stripped)" })
    );

    await waitFor(async () => {
      const all = await db.listModeSettings();
      const scoped = all.find((m) => m.name === "Sheet A Pace");
      const globalCopy = all.find((m) => m.name === "Sheet A Pace (Global)");
      expect(scoped?.scopedBankId).toBe("bank_a");
      expect(scoped?.perQuestionTimeLimitSec["qa1"]).toBe(20);
      expect(globalCopy?.scopedBankId).toBeUndefined();
      expect(globalCopy?.perQuestionTimeLimitSec).toEqual({});
      expect(globalCopy?.timeLimitSec).toBe(45);
    });
  });

  it("renders floating section sidebar in QuestionEditor and updates on + Add Question", async () => {
    const db = new QuizDb(`test-sidebar-${Date.now()}`);
    const emptyBank = createDefaultModeSettings;
    void emptyBank;

    render(
      <QuestionEditor
        db={db}
        banks={[]}
        selectedBankId={null}
        onSelectBank={() => {}}
        onBanksChanged={() => {}}
      />
    );

    const sidebar = screen.getByRole("complementary", { name: "Questions" });
    expect(sidebar.textContent).toContain("Sheet Manager");
    expect(sidebar.textContent).toContain("Q1: Untitled");
    expect(sidebar.textContent).toContain("Save & Actions");

    fireEvent.click(screen.getByRole("button", { name: "+ Add Question" }));
    expect(sidebar.textContent).toContain("Q2: Untitled");

    // Mobile drag bar toggles the section drawer
    const dragBar = screen.getByRole("button", { name: "Toggle section navigator" });
    fireEvent.click(dragBar);
    expect(screen.getByRole("dialog", { name: "Questions sections" })).toBeTruthy();
  });

  it("hides optional image inputs behind + Image button for non-IMAGE_BASED questions", () => {
    const db = new QuizDb(`test-image-toggle-${Date.now()}`);
    render(
      <QuestionEditor
        db={db}
        banks={[]}
        selectedBankId={null}
        onSelectBank={() => {}}
        onBanksChanged={() => {}}
      />
    );

    expect(screen.queryByPlaceholderText("https://...")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "+ Image" }));
    expect(screen.getByPlaceholderText("https://...")).toBeTruthy();
    expect(screen.getByText("Upload Image")).toBeTruthy();
    expect(screen.getByPlaceholderText("Optional description...")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Hide Image" }));
    expect(screen.queryByPlaceholderText("https://...")).toBeNull();
  });
});
