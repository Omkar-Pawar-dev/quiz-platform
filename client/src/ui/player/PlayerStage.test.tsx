import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PlayerStage } from "./PlayerStage.js";

describe("PlayerStage", () => {
  const origRtc = globalThis.RTCPeerConnection;

  afterEach(() => {
    cleanup();
    globalThis.RTCPeerConnection = origRtc;
  });

  it("shows WebRTC unsupported banner when RTCPeerConnection is missing", () => {
    // jsdom lacks RTCPeerConnection by default
    render(<PlayerStage />);
    expect(screen.getByText(/WebRTC is unavailable/i)).toBeTruthy();
  });

  it("validates room code & nickname on join form and keeps inputs XSS-safe", () => {
    (globalThis as unknown as { RTCPeerConnection: unknown }).RTCPeerConnection = function () {};
    render(<PlayerStage />);
    fireEvent.change(screen.getByLabelText("Room Code"), { target: { value: "0O1ILX" } });
    fireEvent.change(screen.getByLabelText("Nickname (1–20 chars)"), {
      target: { value: "<img src=x>" },
    });
    fireEvent.click(screen.getByText("Join Game"));

    expect(screen.getByRole("alert").textContent).toContain("valid 6-character room code");
    expect(document.querySelectorAll("img").length).toBe(0);
  });
});
