import { describe, expect, it } from "vitest";
import {
  MAX_MESSAGE_BYTES,
  MAX_PLAYERS,
  ROOM_CODE_ALPHABET,
  generateRoomCode,
  generateSecureToken,
  isValidHttpsUrl,
  isValidRoomCode,
  parseDataChannelMessage,
  parseSignalingMessage,
  sanitizeNickname,
  serializeBoundedMessage,
  timingSafeEqualStrings,
} from "./protocol.js";

describe("protocol", () => {
  it("enforces MAX_PLAYERS and generates valid 6-char room codes", () => {
    expect(MAX_PLAYERS).toBe(500);
    for (let i = 0; i < 50; i++) {
      const code = generateRoomCode();
      expect(code).toHaveLength(6);
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[0O1IL]/);
      for (const ch of code) {
        expect(ROOM_CODE_ALPHABET).toContain(ch);
      }
    }
    expect(isValidRoomCode("ABC01L")).toBe(false);
    expect(isValidRoomCode("SHORT")).toBe(false);
  });

  it("generates >=128-bit tokens and compares in constant time", () => {
    const t1 = generateSecureToken();
    const t2 = generateSecureToken();
    expect(t1.length).toBeGreaterThanOrEqual(32);
    expect(t1).not.toBe(t2);
    expect(timingSafeEqualStrings(t1, t1)).toBe(true);
    expect(timingSafeEqualStrings(t1, t2)).toBe(false);
    expect(timingSafeEqualStrings("abc", "abcd")).toBe(false);
  });

  it("sanitizes nicknames and validates https-only URLs", () => {
    expect(sanitizeNickname("  Alice\u0007\n ")).toBe("Alice");
    expect(sanitizeNickname("\u0000\u001f")).toBeNull();
    expect(sanitizeNickname("A".repeat(21))).toBeNull();
    expect(sanitizeNickname("Player_20_chars_max!")).toBe("Player_20_chars_max!");

    expect(isValidHttpsUrl("https://example.com/q.png")).toBe(true);
    expect(isValidHttpsUrl("http://example.com/q.png")).toBe(false);
    expect(isValidHttpsUrl("javascript:alert(1)")).toBe(false);
    expect(isValidHttpsUrl("data:image/png;base64,AAA")).toBe(false);
  });

  it("rejects malformed, oversized, and prototype-polluted JSON", () => {
    expect(parseSignalingMessage("{bad")).toBeNull();
    const polluted = '{"type":"CREATE_ROOM","hostToken":"' + "a".repeat(32) + '","__proto__":{"admin":true}}';
    expect(parseSignalingMessage(polluted)).toBeNull();

    const oversized = JSON.stringify({
      type: "CREATE_ROOM",
      hostToken: "a".repeat(MAX_MESSAGE_BYTES),
    });
    expect(parseSignalingMessage(oversized)).toBeNull();

    expect(() =>
      serializeBoundedMessage({
        type: "SDP_OFFER",
        roomCode: "ABCDEF",
        targetPlayerId: "p1",
        sdp: "x".repeat(MAX_MESSAGE_BYTES + 10),
      })
    ).toThrow();
  });

  it("rejects identity spoof fields and oversized fill-in text on DataChannel", () => {
    const spoofed = JSON.stringify({
      type: "SUBMIT_ANSWER",
      playerId: "victim-id",
      questionId: "q1",
      payload: { kind: "TRUE_FALSE", value: true },
      clientSentAtMs: 1000,
    });
    expect(parseDataChannelMessage(spoofed)).toBeNull();

    const longFill = JSON.stringify({
      type: "SUBMIT_ANSWER",
      questionId: "q1",
      payload: { kind: "FILL_IN_THE_BLANK", text: "z".repeat(201) },
      clientSentAtMs: 1000,
    });
    expect(parseDataChannelMessage(longFill)).toBeNull();

    const valid = serializeBoundedMessage({
      type: "SUBMIT_ANSWER",
      questionId: "q1",
      payload: { kind: "NUMERIC", value: 42 },
      clientSentAtMs: 1000,
    });
    const parsed = parseDataChannelMessage(valid);
    expect(parsed?.type).toBe("SUBMIT_ANSWER");
  });
});
