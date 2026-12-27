import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SHARED_WORKSPACE_READY } from "@quiz-platform/shared";
import { App } from "./App.js";
import { QuizDb } from "./storage/quizDb.js";

describe("App routing and stages", () => {
  const dbs: QuizDb[] = [];

  afterEach(async () => {
    cleanup();
    window.history.replaceState({}, "", "/");
    while (dbs.length > 0) {
      const db = dbs.pop();
      if (db) await db.close();
    }
  });

  it("resolves @quiz-platform/shared and routes between landing, host studio, and player join", async () => {
    expect(SHARED_WORKSPACE_READY).toBe(true);
    const db = new QuizDb(`app-test-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);

    render(<App dbOverride={db} />);
    expect(screen.getByRole("heading", { name: "Bring the room together." })).toBeTruthy();
    expect(
      screen.getByRole("img", { name: "Sample quiz question with four answer choices" }),
    ).toBeTruthy();
    const guideLink = screen.getByRole("link", { name: "How to host a quiz" });
    expect(guideLink.getAttribute("href")).toBe(
      `${import.meta.env.BASE_URL}guides/how-to-host-a-quiz/index.html`,
    );
    expect(guideLink.parentElement?.className).toBe("landing-actions");
    const landingCode = screen.getByLabelText("Room code") as HTMLInputElement;
    expect(landingCode.required).toBe(true);
    expect(landingCode.minLength).toBe(6);

    // Navigate to Host Studio
    fireEvent.click(screen.getByText("Host a quiz"));
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Start with a question sheet" })).toBeTruthy();
      expect(screen.queryByLabelText("Quiz Mode")).toBeNull();
      expect(screen.getByText("Question Editor")).toBeTruthy();
      expect(screen.getByText("History")).toBeTruthy();
    });

    // The first-time host action opens the question editor; explore its three sub-tabs.
    fireEvent.click(screen.getByRole("button", { name: "Create question sheet" }));
    expect(screen.getByText("Questions (0)")).toBeTruthy();
    fireEvent.click(screen.getByText("Scoring"));
    expect(screen.getByText("Points & Scoring Editor")).toBeTruthy();
    fireEvent.click(screen.getByText("Mode & Time"));
    expect(screen.getByText("Mode & Timing Editor")).toBeTruthy();
    expect(screen.getByLabelText("Quiz Mode")).toBeTruthy();

    // Switch into History tab
    fireEvent.click(screen.getByText("History"));
    await waitFor(() => {
      expect(screen.getByText("Previous Sessions")).toBeTruthy();
      expect(screen.getByText("Download All (JSON)")).toBeTruthy();
      expect(screen.getByText("Download All (CSV)")).toBeTruthy();
    });

    // Navigate to Player Join
    fireEvent.click(screen.getByText("Join with Code"));
    expect(screen.getByText("Join a Live Quiz")).toBeTruthy();
    expect(screen.queryByText(/Force TURN relay/i)).toBeNull();

    // Force TURN toggle lives inside the subtle footer Network menu
    fireEvent.click(screen.getByText("Network ▾"));
    const relayCheckbox = screen.getByLabelText("Force TURN relay") as HTMLInputElement;
    expect(relayCheckbox.checked).toBe(false);
    fireEvent.click(relayCheckbox);
    expect(relayCheckbox.checked).toBe(true);
    expect(document.title).toBe("Join a Live Quiz — Quiz Platform");
  });

  it("loads player join screen directly from ?room=ABCDEF query param", () => {
    window.history.replaceState({}, "", "/?room=ABCDEF");
    const db = new QuizDb(`app-room-test-${Math.random().toString(36).slice(2)}`);
    dbs.push(db);

    render(<App dbOverride={db} />);
    const roomInput = screen.getByLabelText("Room code") as HTMLInputElement;
    expect(roomInput.value).toBe("ABCDEF");
  });
});
