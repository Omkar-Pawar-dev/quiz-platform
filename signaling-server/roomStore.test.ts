import { describe, expect, it } from "vitest";
import { HOST_GRACE_MS, MAX_PLAYERS, generateSecureToken } from "@quiz-platform/shared";
import { RoomStore } from "./roomStore.js";

describe("RoomStore", () => {
  it("creates rooms, rejects player 501, and preserves nickname on resume", () => {
    const store = new RoomStore();
    const hostToken = generateSecureToken();
    const created = store.createRoom(hostToken, undefined, 1000);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const code = created.room.roomCode;
    const p1Token = generateSecureToken();

    for (let i = 1; i <= MAX_PLAYERS; i++) {
      const token = i === 1 ? p1Token : generateSecureToken();
      const res = store.joinRoom(code, `p${i}`, token, `Player${i}`, 1000);
      expect(res.ok).toBe(true);
    }

    // Player 501 rejected
    const pOverflow = store.joinRoom(code, "p501", generateSecureToken(), "Player501", 1000);
    expect(pOverflow.ok).toBe(false);
    if (!pOverflow.ok) {
      expect(pOverflow.code).toBe("ROOM_FULL");
    }

    // Wrong token for p1 rejected
    const wrongTok = store.joinRoom(code, "p1", generateSecureToken(), "OtherName", 1000);
    expect(wrongTok.ok).toBe(false);
    if (!wrongTok.ok) {
      expect(wrongTok.code).toBe("INVALID_TOKEN");
    }

    // Correct token resumes and keeps original nickname
    const resumed = store.joinRoom(code, "p1", p1Token, "RenamedAttempt", 1000);
    expect(resumed.ok).toBe(true);
    if (resumed.ok) {
      expect(resumed.resumed).toBe(true);
      expect(resumed.player.nickname).toBe("Player1");
    }
  });

  it("handles host disconnect grace, reclaim, and expiry cleanup", () => {
    const store = new RoomStore();
    const hostToken = generateSecureToken();
    const created = store.createRoom(hostToken, "ABCDEF", 10_000);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    store.joinRoom("ABCDEF", "p1", generateSecureToken(), "Alice", 10_500);
    const disc = store.markHostDisconnected("ABCDEF", 20_000);
    expect(disc?.graceExpiresAtMs).toBe(20_000 + HOST_GRACE_MS);

    // Wrong host token rejected
    const badReclaim = store.reclaimRoom("ABCDEF", generateSecureToken(), 25_000);
    expect(badReclaim.ok).toBe(false);

    // Valid reclaim within grace succeeds
    const okReclaim = store.reclaimRoom("ABCDEF", hostToken, 25_000);
    expect(okReclaim.ok).toBe(true);
    if (okReclaim.ok) {
      expect(okReclaim.activePlayerIds).toEqual(["p1"]);
    }

    // Disconnect again and let grace expire
    store.markHostDisconnected("ABCDEF", 30_000);
    const expired = store.cleanupExpiredRooms(30_000 + HOST_GRACE_MS + 1);
    expect(expired).toEqual(["ABCDEF"]);
    expect(store.size).toBe(0);
  });
});
