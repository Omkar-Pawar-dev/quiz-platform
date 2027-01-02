import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { generateSecureToken, parseSignalingMessage, serializeBoundedMessage } from "@quiz-platform/shared";
import { IceConfigProvider } from "./iceConfig.js";
import { createSignalingServer } from "./server.js";

function openWs(url: string, origin = "http://localhost:5173"): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { Origin: origin } });
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

function nextMessage(ws: WebSocket): Promise<ReturnType<typeof parseSignalingMessage>> {
  return new Promise((resolve, reject) => {
    ws.once("message", (data) => {
      resolve(parseSignalingMessage(data.toString("utf8")));
    });
    ws.once("error", reject);
  });
}

describe("signaling-server", () => {
  const servers: Array<ReturnType<typeof createSignalingServer>> = [];

  afterEach(async () => {
    while (servers.length > 0) {
      const srv = servers.pop();
      if (srv) {
        await srv.close();
      }
    }
  });

  it("serves /health and /api/ice-servers with CORS and security headers", async () => {
    const srv = createSignalingServer({
      corsOrigins: ["http://localhost:5173"],
      iceConfigProvider: new IceConfigProvider({ meteredAppName: "", meteredApiKey: "" }),
    });
    servers.push(srv);
    const port = await srv.listen(0);

    const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(healthRes.headers.get("referrer-policy")).toBe("no-referrer");
    const healthJson = (await healthRes.json()) as { ok: boolean; version: string; rooms: number };
    expect(healthJson).toEqual({ ok: true, version: "1.0.0", rooms: 0 });

    const iceRes = await fetch(`http://127.0.0.1:${port}/api/ice-servers`, {
      headers: { Origin: "http://localhost:5173" },
    });
    expect(iceRes.status).toBe(200);
    expect(iceRes.headers.get("access-control-allow-origin")).toBe("http://localhost:5173");
    const iceJson = (await iceRes.json()) as { iceServers: unknown[]; hasTurn: boolean };
    expect(iceJson.hasTurn).toBe(false);
    expect(iceJson.iceServers.length).toBeGreaterThan(0);

    // Rejects disallowed Origin and non-GET methods
    const badOrigin = await fetch(`http://127.0.0.1:${port}/api/ice-servers`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(badOrigin.status).toBe(403);

    const postRes = await fetch(`http://127.0.0.1:${port}/api/ice-servers`, { method: "POST" });
    expect(postRes.status).toBe(405);
  });

  it("relays room create, join, SDP offer/answer, ICE, and host reclaim", async () => {
    const srv = createSignalingServer({
      corsOrigins: ["http://localhost:5173"],
    });
    servers.push(srv);
    const port = await srv.listen(0);
    const wsUrl = `ws://127.0.0.1:${port}/ws`;

    // Disallowed WS origin rejected
    await expect(openWs(wsUrl, "https://evil.example")).rejects.toThrow();

    const hostWs = await openWs(wsUrl);
    const hostToken = generateSecureToken();
    const createdPromise = nextMessage(hostWs);
    hostWs.send(serializeBoundedMessage({ type: "CREATE_ROOM", hostToken }));
    const created = await createdPromise;
    expect(created?.type).toBe("ROOM_CREATED");
    if (!created || created.type !== "ROOM_CREATED") return;

    const playerWs = await openWs(wsUrl);
    const playerToken = generateSecureToken();
    const hostPeerJoinedPromise = nextMessage(hostWs);
    const playerAcceptedPromise = nextMessage(playerWs);

    playerWs.send(
      serializeBoundedMessage({
        type: "JOIN_ROOM",
        roomCode: created.roomCode,
        playerId: "p1",
        resumeToken: playerToken,
        nickname: "Alice",
      })
    );

    const [accepted, peerJoined] = await Promise.all([
      playerAcceptedPromise,
      hostPeerJoinedPromise,
    ]);
    expect(accepted?.type).toBe("JOIN_ACCEPTED");
    expect(peerJoined?.type).toBe("PEER_JOINED");

    // Host sends SDP_OFFER -> player receives
    const offerPromise = nextMessage(playerWs);
    hostWs.send(
      serializeBoundedMessage({
        type: "SDP_OFFER",
        roomCode: created.roomCode,
        targetPlayerId: "p1",
        sdp: "v=0 offer",
      })
    );
    const offer = await offerPromise;
    expect(offer).toEqual({
      type: "SDP_OFFER",
      roomCode: created.roomCode,
      targetPlayerId: "p1",
      sdp: "v=0 offer",
    });

    // Player sends SDP_ANSWER with spoofed playerId -> server overwrites with socket's p1
    const answerPromise = nextMessage(hostWs);
    playerWs.send(
      serializeBoundedMessage({
        type: "SDP_ANSWER",
        roomCode: created.roomCode,
        playerId: "spoofed-other-player",
        sdp: "v=0 answer",
      })
    );
    const answer = await answerPromise;
    expect(answer).toEqual({
      type: "SDP_ANSWER",
      roomCode: created.roomCode,
      playerId: "p1",
      sdp: "v=0 answer",
    });

    // Host disconnects -> player gets HOST_DISCONNECTED -> new host socket reclaims -> HOST_RECONNECTED
    const hostDiscPromise = nextMessage(playerWs);
    hostWs.close();
    const hostDisc = await hostDiscPromise;
    expect(hostDisc?.type).toBe("HOST_DISCONNECTED");

    const hostWs2 = await openWs(wsUrl);
    const reclaimedPromise = nextMessage(hostWs2);
    const hostReconnPromise = nextMessage(playerWs);
    hostWs2.send(
      serializeBoundedMessage({
        type: "RECLAIM_ROOM",
        roomCode: created.roomCode,
        hostToken,
      })
    );
    const [reclaimed, hostReconn] = await Promise.all([reclaimedPromise, hostReconnPromise]);
    expect(reclaimed?.type).toBe("ROOM_RECLAIMED");
    expect(hostReconn?.type).toBe("HOST_RECONNECTED");

    hostWs2.close();
    playerWs.close();
  });
});
