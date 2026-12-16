import { createHash, timingSafeEqual } from "node:crypto";
import {
  HOST_GRACE_MS,
  MAX_PLAYERS,
  type SignalingErrorCode,
  generateRoomCode,
  isValidRoomCode,
  sanitizeNickname,
} from "@quiz-platform/shared";

export interface RoomPlayerEntry {
  playerId: string;
  resumeToken: string;
  nickname: string;
  joinedAtMs: number;
}

export interface RoomRecord {
  roomCode: string;
  hostToken: string;
  hostConnected: boolean;
  createdAtMs: number;
  graceExpiresAtMs: number;
  players: Map<string, RoomPlayerEntry>;
}

export type RoomStoreResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code: SignalingErrorCode; message: string };

function constantTimeTokenEquals(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a, "utf8").digest();
  const hashB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(hashA, hashB) && a.length === b.length;
}

export class RoomStore {
  private readonly rooms = new Map<string, RoomRecord>();

  public getRoom(roomCode: string): RoomRecord | undefined {
    return this.rooms.get(roomCode);
  }

  public get size(): number {
    return this.rooms.size;
  }

  public createRoom(
    hostToken: string,
    preferredRoomCode?: string,
    nowMs = Date.now()
  ): RoomStoreResult<{ room: RoomRecord }> {
    if (typeof hostToken !== "string" || hostToken.length < 16) {
      return { ok: false, code: "BAD_REQUEST", message: "Invalid hostToken." };
    }

    let roomCode: string | null = null;
    if (preferredRoomCode !== undefined && isValidRoomCode(preferredRoomCode)) {
      const existing = this.rooms.get(preferredRoomCode);
      if (existing && !existing.hostConnected && nowMs > existing.graceExpiresAtMs) {
        this.rooms.delete(preferredRoomCode);
      }
      if (!this.rooms.has(preferredRoomCode)) {
        roomCode = preferredRoomCode;
      }
    }

    if (!roomCode) {
      for (let attempt = 0; attempt < 32; attempt++) {
        const candidate = generateRoomCode();
        if (!this.rooms.has(candidate)) {
          roomCode = candidate;
          break;
        }
      }
    }

    if (!roomCode) {
      return { ok: false, code: "BAD_REQUEST", message: "Unable to allocate unique room code." };
    }

    const room: RoomRecord = {
      roomCode,
      hostToken,
      hostConnected: true,
      createdAtMs: nowMs,
      graceExpiresAtMs: nowMs + HOST_GRACE_MS,
      players: new Map(),
    };
    this.rooms.set(roomCode, room);
    return { ok: true, room };
  }

  public reclaimRoom(
    roomCode: string,
    hostToken: string,
    nowMs = Date.now()
  ): RoomStoreResult<{ room: RoomRecord; activePlayerIds: string[]; graceExpiresAtMs: number }> {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: "Room not found." };
    }
    if (!room.hostConnected && nowMs > room.graceExpiresAtMs) {
      this.rooms.delete(roomCode);
      return { ok: false, code: "ROOM_EXPIRED", message: "Room has expired." };
    }
    if (!constantTimeTokenEquals(room.hostToken, hostToken)) {
      return { ok: false, code: "INVALID_TOKEN", message: "Invalid host token." };
    }

    room.hostConnected = true;
    room.graceExpiresAtMs = nowMs + HOST_GRACE_MS;
    return {
      ok: true,
      room,
      activePlayerIds: Array.from(room.players.keys()),
      graceExpiresAtMs: room.graceExpiresAtMs,
    };
  }

  public markHostDisconnected(
    roomCode: string,
    nowMs = Date.now()
  ): { room: RoomRecord; graceExpiresAtMs: number } | null {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return null;
    }
    room.hostConnected = false;
    room.graceExpiresAtMs = nowMs + HOST_GRACE_MS;
    return { room, graceExpiresAtMs: room.graceExpiresAtMs };
  }

  public joinRoom(
    roomCode: string,
    playerId: string,
    resumeToken: string,
    rawNickname: string,
    nowMs = Date.now()
  ): RoomStoreResult<{ room: RoomRecord; player: RoomPlayerEntry; resumed: boolean }> {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, code: "ROOM_NOT_FOUND", message: "Room not found." };
    }
    if (!room.hostConnected && nowMs > room.graceExpiresAtMs) {
      this.rooms.delete(roomCode);
      return { ok: false, code: "ROOM_EXPIRED", message: "Room has expired." };
    }

    const existing = room.players.get(playerId);
    if (existing) {
      if (!constantTimeTokenEquals(existing.resumeToken, resumeToken)) {
        return { ok: false, code: "INVALID_TOKEN", message: "Invalid player resume token." };
      }
      // Resume preserves original nickname in the room
      return { ok: true, room, player: existing, resumed: true };
    }

    if (room.players.size >= MAX_PLAYERS) {
      return { ok: false, code: "ROOM_FULL", message: `Room is full (${MAX_PLAYERS} players).` };
    }

    const nickname = sanitizeNickname(rawNickname);
    if (!nickname) {
      return { ok: false, code: "BAD_REQUEST", message: "Nickname must be 1–20 characters." };
    }

    const lower = nickname.toLowerCase();
    for (const p of room.players.values()) {
      if (p.nickname.toLowerCase() === lower) {
        return { ok: false, code: "NICKNAME_TAKEN", message: "Nickname is already taken in this room." };
      }
    }

    if (typeof resumeToken !== "string" || resumeToken.length < 16) {
      return { ok: false, code: "BAD_REQUEST", message: "Invalid resumeToken." };
    }

    const player: RoomPlayerEntry = {
      playerId,
      resumeToken,
      nickname,
      joinedAtMs: nowMs,
    };
    room.players.set(playerId, player);
    return { ok: true, room, player, resumed: false };
  }

  public cleanupExpiredRooms(nowMs = Date.now()): string[] {
    const expired: string[] = [];
    for (const [code, room] of this.rooms.entries()) {
      if (!room.hostConnected && nowMs > room.graceExpiresAtMs) {
        this.rooms.delete(code);
        expired.push(code);
      }
    }
    return expired;
  }
}
