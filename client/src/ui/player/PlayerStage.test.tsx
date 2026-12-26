import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PlayerStage } from "./PlayerStage.js";

describe("PlayerStage", () => {
  const origRtc = globalThis.RTCPeerConnection;
  const origStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");

  afterEach(() => {
    cleanup();
    globalThis.RTCPeerConnection = origRtc;
    if (origStorageDescriptor) {
      Object.defineProperty(globalThis, "localStorage", origStorageDescriptor);
    }
  });

  it("shows WebRTC unsupported banner when RTCPeerConnection is missing", () => {
    // jsdom lacks RTCPeerConnection by default
    render(<PlayerStage />);
    expect(screen.getByText(/WebRTC is unavailable/i)).toBeTruthy();
  });

  it("validates room code & nickname on join form and keeps inputs XSS-safe", () => {
    (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = function () {};
    render(<PlayerStage />);
    const roomCode = screen.getByLabelText("Room code") as HTMLInputElement;
    const nickname = screen.getByLabelText("Nickname") as HTMLInputElement;
    fireEvent.change(roomCode, { target: { value: "0O1ILX" } });
    fireEvent.change(nickname, {
      target: { value: "<img src=x>" },
    });
    fireEvent.click(screen.getByText("Join Game"));

    expect(roomCode.validity.patternMismatch).toBe(true);
    expect(nickname.value).toBe("<img src=x>");
    expect(document.querySelectorAll("img").length).toBe(0);
  });

  it("shows temporary Rejoin Room prompt after refresh within grace period", () => {
    (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = function () {};
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
    });
    localStorage.setItem(
      "quiz-platform-last-active-room",
      JSON.stringify({
        roomCode: "ABCDEF",
        nickname: "Alice",
        expiresAtMs: Date.now() + 60_000,
      })
    );
    render(<PlayerStage />);
    expect(screen.getByText("Rejoin Room ABCDEF?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText("Rejoin Room ABCDEF?")).toBeNull();
  });
});
