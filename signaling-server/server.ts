import { existsSync, readFileSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import { pathToFileURL } from "node:url";
import { WebSocket, WebSocketServer } from "ws";
import {
  MAX_MESSAGE_BYTES,
  type SignalingErrorCode,
  type SignalingMessage,
  WS_HEARTBEAT_INTERVAL_MS,
  WS_HEARTBEAT_TIMEOUT_MS,
  parseSignalingMessage,
  serializeBoundedMessage,
} from "@quiz-platform/shared";
import { IceConfigProvider } from "./iceConfig.js";
import { RoomStore } from "./roomStore.js";

export interface SignalingServerOptions {
  port?: number;
  corsOrigins?: string[];
  iceConfigProvider?: IceConfigProvider;
  roomStore?: RoomStore;
  nowFn?: () => number;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
}

interface SocketMeta {
  ip: string;
  role: "host" | "player" | null;
  roomCode: string | null;
  playerId: string | null;
  lastPongAtMs: number;
}

class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();

  public allow(key: string, limit: number, windowMs: number, nowMs: number): boolean {
    const cutoff = nowMs - windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > cutoff);
    if (active.length >= limit) {
      this.buckets.set(key, active);
      return false;
    }
    active.push(nowMs);
    this.buckets.set(key, active);
    return true;
  }

  public prune(nowMs: number, maxWindowMs: number): void {
    const cutoff = nowMs - maxWindowMs;
    for (const [key, list] of this.buckets.entries()) {
      const active = list.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        this.buckets.delete(key);
      } else {
        this.buckets.set(key, active);
      }
    }
  }
}

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end -= 1;
  }
  return end === value.length ? value : value.slice(0, end);
}

export function parseCorsOrigins(raw?: string): string[] {
  const source = raw ?? process.env.CORS_ORIGIN ?? "http://localhost:5173";
  return source
    .split(",")
    .map((o) => stripTrailingSlashes(o.trim()))
    .filter((o) => o.length > 0 && o !== "*");
}

function normalizeOrigin(origin: string): string {
  return stripTrailingSlashes(origin.trim());
}

function getClientIp(req: IncomingMessage): string {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length > 0) {
    const first = fwd.split(",")[0]?.trim();
    if (first) {
      return first;
    }
  }
  return req.socket.remoteAddress ?? "unknown";
}

function sendWs(ws: WebSocket, msg: SignalingMessage): void {
  if (ws.readyState !== WebSocket.OPEN) {
    return;
  }
  try {
    ws.send(serializeBoundedMessage(msg));
  } catch {
    // Ignore send errors on closing sockets
  }
}

function loadAppVersion(): string {
  for (const rel of ["./package.json", "../package.json"]) {
    const candidate = new URL(rel, import.meta.url);
    if (existsSync(candidate)) {
      try {
        const parsed = JSON.parse(readFileSync(candidate, "utf8")) as { version?: string };
        if (typeof parsed.version === "string" && parsed.version.trim().length > 0) {
          return parsed.version.trim();
        }
      } catch {
        // Fall through to next candidate or env fallback
      }
    }
  }
  return process.env.npm_package_version ?? "1.0.0";
}

const APP_VERSION = loadAppVersion();

function sendError(ws: WebSocket, code: SignalingErrorCode, message: string): void {
  sendWs(ws, { type: "ROOM_ERROR", code, message });
}

export function createSignalingServer(options: SignalingServerOptions = {}) {
  const nowFn = options.nowFn ?? Date.now;
  const roomStore = options.roomStore ?? new RoomStore();
  const iceConfigProvider = options.iceConfigProvider ?? new IceConfigProvider();
  const allowedOrigins = (options.corsOrigins ?? parseCorsOrigins()).map(normalizeOrigin);

  const roomSockets = new Map<
    string,
    { host: WebSocket | null; players: Map<string, WebSocket> }
  >();
  const socketMeta = new Map<WebSocket, SocketMeta>();
  const rateLimiter = new SlidingWindowRateLimiter();

  const applySecurityHeaders = (req: IncomingMessage, res: ServerResponse): boolean => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");

    const originHeader = req.headers.origin;
    if (typeof originHeader === "string") {
      const normalized = normalizeOrigin(originHeader);
      if (allowedOrigins.includes(normalized)) {
        res.setHeader("Access-Control-Allow-Origin", normalized);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        return true;
      }
      return false;
    }
    return true;
  };

  const server = http.createServer(async (req, res) => {
    const originAllowed = applySecurityHeaders(req, res);
    const urlPath = (req.url ?? "/").split("?")[0] ?? "/";

    if (req.method === "OPTIONS") {
      res.writeHead(originAllowed ? 204 : 403);
      res.end();
      return;
    }

    if (!originAllowed) {
      res.writeHead(403, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Origin not allowed" }));
      return;
    }

    if (urlPath === "/health") {
      if (req.method !== "GET") {
        res.writeHead(405, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify({ ok: true, version: APP_VERSION, rooms: roomStore.size }));
      return;
    }

    if (urlPath === "/api/ice-servers") {
      if (req.method !== "GET") {
        res.writeHead(405, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Method not allowed" }));
        return;
      }
      const ip = getClientIp(req);
      if (!rateLimiter.allow(`ice:${ip}`, 30, 60_000, nowFn())) {
        res.writeHead(429, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Rate limit exceeded" }));
        return;
      }
      const payload = await iceConfigProvider.getIceServers();
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": `private, max-age=${Math.min(60, payload.ttlSec)}`,
      });
      res.end(JSON.stringify(payload));
      return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_MESSAGE_BYTES,
  });

  server.on("upgrade", (req, socket, head) => {
    const urlPath = (req.url ?? "/").split("?")[0] ?? "/";
    if (urlPath !== "/ws") {
      socket.write("HTTP/1.1 404 Not Found\r\n\r\n");
      socket.destroy();
      return;
    }
    const originHeader = req.headers.origin;
    if (typeof originHeader === "string") {
      const normalized = normalizeOrigin(originHeader);
      if (!allowedOrigins.includes(normalized)) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  const ensureRoomSocketEntry = (roomCode: string) => {
    let entry = roomSockets.get(roomCode);
    if (!entry) {
      entry = { host: null, players: new Map() };
      roomSockets.set(roomCode, entry);
    }
    return entry;
  };

  wss.on("connection", (ws, req) => {
    const meta: SocketMeta = {
      ip: getClientIp(req),
      role: null,
      roomCode: null,
      playerId: null,
      lastPongAtMs: nowFn(),
    };
    socketMeta.set(ws, meta);

    ws.on("pong", () => {
      meta.lastPongAtMs = nowFn();
    });

    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        sendError(ws, "BAD_REQUEST", "Binary frames are not supported.");
        return;
      }
      const raw = typeof data === "string" ? data : data.toString("utf8");
      const msg = parseSignalingMessage(raw);
      if (!msg) {
        sendError(ws, "BAD_REQUEST", "Invalid or oversized signaling message.");
        return;
      }
      const now = nowFn();

      switch (msg.type) {
        case "CREATE_ROOM": {
          if (!rateLimiter.allow(`create:${meta.ip}`, 5, 10 * 60_000, now)) {
            sendError(ws, "RATE_LIMITED", "Too many rooms created. Try again shortly.");
            return;
          }
          const created = roomStore.createRoom(msg.hostToken, msg.preferredRoomCode, now);
          if (!created.ok) {
            sendError(ws, created.code, created.message);
            return;
          }
          const code = created.room.roomCode;
          const entry = ensureRoomSocketEntry(code);
          entry.host = ws;
          meta.role = "host";
          meta.roomCode = code;
          meta.playerId = null;

          sendWs(ws, {
            type: "ROOM_CREATED",
            roomCode: code,
            hostToken: created.room.hostToken,
            expiresAtMs: created.room.graceExpiresAtMs,
          });
          break;
        }

        case "RECLAIM_ROOM": {
          const reclaimed = roomStore.reclaimRoom(msg.roomCode, msg.hostToken, now);
          if (!reclaimed.ok) {
            sendError(ws, reclaimed.code, reclaimed.message);
            return;
          }
          const entry = ensureRoomSocketEntry(msg.roomCode);
          if (entry.host && entry.host !== ws && entry.host.readyState === WebSocket.OPEN) {
            entry.host.close(4000, "Host reclaimed from another socket");
          }
          entry.host = ws;
          meta.role = "host";
          meta.roomCode = msg.roomCode;
          meta.playerId = null;

          sendWs(ws, {
            type: "ROOM_RECLAIMED",
            roomCode: msg.roomCode,
            activePlayerIds: reclaimed.activePlayerIds,
            graceExpiresAtMs: reclaimed.graceExpiresAtMs,
          });
          for (const pWs of entry.players.values()) {
            sendWs(pWs, { type: "HOST_RECONNECTED", roomCode: msg.roomCode });
          }
          break;
        }

        case "JOIN_ROOM": {
          if (!rateLimiter.allow(`join:${meta.ip}`, 10, 10_000, now)) {
            sendError(ws, "RATE_LIMITED", "Too many join attempts. Please wait a few seconds.");
            return;
          }
          const joined = roomStore.joinRoom(
            msg.roomCode,
            msg.playerId,
            msg.resumeToken,
            msg.nickname,
            now
          );
          if (!joined.ok) {
            sendError(ws, joined.code, joined.message);
            return;
          }
          const entry = ensureRoomSocketEntry(msg.roomCode);
          const prevSocket = entry.players.get(joined.player.playerId);
          if (prevSocket && prevSocket !== ws && prevSocket.readyState === WebSocket.OPEN) {
            prevSocket.close(4001, "Superseded by newer player connection");
          }
          entry.players.set(joined.player.playerId, ws);
          meta.role = "player";
          meta.roomCode = msg.roomCode;
          meta.playerId = joined.player.playerId;

          sendWs(ws, {
            type: "JOIN_ACCEPTED",
            roomCode: msg.roomCode,
            playerId: joined.player.playerId,
          });
          if (entry.host) {
            sendWs(entry.host, {
              type: "PEER_JOINED",
              roomCode: msg.roomCode,
              playerId: joined.player.playerId,
              resumeToken: joined.player.resumeToken,
              nickname: joined.player.nickname,
            });
          }
          break;
        }

        case "SDP_OFFER": {
          if (meta.role !== "host" || meta.roomCode !== msg.roomCode) {
            sendError(ws, "INVALID_TOKEN", "Only the room host may send SDP_OFFER.");
            return;
          }
          const entry = roomSockets.get(msg.roomCode);
          const targetWs = entry?.players.get(msg.targetPlayerId);
          if (targetWs) {
            sendWs(targetWs, msg);
          }
          break;
        }

        case "SDP_ANSWER": {
          if (meta.role !== "player" || meta.roomCode !== msg.roomCode || !meta.playerId) {
            sendError(ws, "INVALID_TOKEN", "Only a joined player may send SDP_ANSWER.");
            return;
          }
          const entry = roomSockets.get(msg.roomCode);
          if (entry?.host) {
            sendWs(entry.host, {
              type: "SDP_ANSWER",
              roomCode: msg.roomCode,
              playerId: meta.playerId,
              sdp: msg.sdp,
            });
          }
          break;
        }

        case "ICE_CANDIDATE": {
          if (meta.roomCode !== msg.roomCode || meta.role !== msg.senderRole) {
            sendError(ws, "INVALID_TOKEN", "Sender role mismatch on ICE_CANDIDATE.");
            return;
          }
          const entry = roomSockets.get(msg.roomCode);
          if (!entry) {
            return;
          }
          if (meta.role === "host") {
            const targetWs = entry.players.get(msg.playerId);
            if (targetWs) {
              sendWs(targetWs, msg);
            }
          } else if (meta.role === "player" && meta.playerId && entry.host) {
            sendWs(entry.host, {
              type: "ICE_CANDIDATE",
              roomCode: msg.roomCode,
              senderRole: "player",
              playerId: meta.playerId,
              candidate: msg.candidate,
            });
          }
          break;
        }

        default:
          sendError(ws, "BAD_REQUEST", "Unsupported client signaling message.");
      }
    });

    ws.on("close", () => {
      socketMeta.delete(ws);
      if (!meta.roomCode) {
        return;
      }
      const entry = roomSockets.get(meta.roomCode);
      if (!entry) {
        return;
      }
      if (meta.role === "host" && entry.host === ws) {
        entry.host = null;
        const disc = roomStore.markHostDisconnected(meta.roomCode, nowFn());
        if (disc) {
          for (const pWs of entry.players.values()) {
            sendWs(pWs, {
              type: "HOST_DISCONNECTED",
              roomCode: meta.roomCode,
              graceExpiresAtMs: disc.graceExpiresAtMs,
            });
          }
        }
      } else if (meta.role === "player" && meta.playerId) {
        if (entry.players.get(meta.playerId) === ws) {
          entry.players.delete(meta.playerId);
        }
      }
    });
  });

  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? WS_HEARTBEAT_INTERVAL_MS;
  const heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? WS_HEARTBEAT_TIMEOUT_MS;

  const heartbeatTimer = setInterval(() => {
    const now = nowFn();
    for (const [ws, meta] of socketMeta.entries()) {
      if (now - meta.lastPongAtMs > heartbeatTimeoutMs) {
        ws.terminate();
        continue;
      }
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }
    const expiredCodes = roomStore.cleanupExpiredRooms(now);
    for (const code of expiredCodes) {
      const entry = roomSockets.get(code);
      if (entry) {
        for (const pWs of entry.players.values()) {
          sendError(pWs, "ROOM_EXPIRED", "Room expired while host was away.");
          pWs.close(4002, "Room expired");
        }
        roomSockets.delete(code);
      }
    }
    rateLimiter.prune(now, 10 * 60_000);
  }, heartbeatIntervalMs);
  heartbeatTimer.unref?.();

  return {
    server,
    wss,
    roomStore,
    listen(port = options.port ?? Number(process.env.PORT ?? 8787)): Promise<number> {
      return new Promise((resolve) => {
        server.listen(port, () => {
          const addr = server.address();
          resolve(typeof addr === "object" && addr ? addr.port : port);
        });
      });
    },
    close(): Promise<void> {
      clearInterval(heartbeatTimer);
      for (const ws of wss.clients) {
        ws.terminate();
      }
      return new Promise((resolve, reject) => {
        wss.close(() => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      });
    },
  };
}

export function isSignalingScaffoldReady(): boolean {
  return true;
}

const isEntrypoint =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  try {
    if (existsSync(".env")) {
      process.loadEnvFile(".env");
    }
  } catch {
    // Ignore optional .env load errors in production environments
  }

  const app = createSignalingServer();
  void app.listen().then((port) => {
    console.log(`[signaling-server] listening on port ${port}`);
  });
}
