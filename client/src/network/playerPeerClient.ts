import {
  DATA_CHANNEL_LABEL,
  type DataChannelMessage,
  type IceCandidatePayload,
  type SignalingErrorCode,
  type SignalingMessage,
  estimateClockOffsetMs,
  parseDataChannelMessage,
  serializeBoundedMessage,
} from "@quiz-platform/shared";
import type { DataChannelLike, PeerConnectionLike } from "./hostPeerManager.js";
import { type SignalingClient, buildRtcConfiguration } from "./signalingClient.js";

export type PlayerConnectionStatus =
  | "idle"
  | "joining"
  | "negotiating"
  | "connected"
  | "reconnecting"
  | "host_disconnected"
  | "error";

export interface PlayerPeerClientOptions {
  signaling: SignalingClient;
  roomCode: string;
  playerId: string;
  resumeToken: string;
  nickname: string;
  forceRelay?: boolean;
  peerConnectionFactory?: (config: RTCConfiguration) => PeerConnectionLike;
  pingIntervalMs?: number;
  nowFn?: () => number;
}

export class PlayerPeerClient {
  private readonly signaling: SignalingClient;
  private readonly roomCode: string;
  private readonly playerId: string;
  private readonly resumeToken: string;
  private readonly nickname: string;
  private forceRelay: boolean;
  private readonly pcFactory: (config: RTCConfiguration) => PeerConnectionLike;
  private readonly pingIntervalMs: number;
  private readonly nowFn: () => number;

  private pc: PeerConnectionLike | null = null;
  private dc: DataChannelLike | null = null;
  private remoteDescSet = false;
  private iceQueue: Array<IceCandidatePayload | null> = [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private clockOffsetMs: number | null = null;
  private status: PlayerConnectionStatus = "idle";
  private disposed = false;

  private readonly statusHandlers = new Set<(status: PlayerConnectionStatus) => void>();
  private readonly messageHandlers = new Set<(msg: DataChannelMessage) => void>();
  private readonly errorHandlers = new Set<(code: SignalingErrorCode, message: string) => void>();
  private readonly hostDisconnectHandlers = new Set<(graceExpiresAtMs: number) => void>();
  private readonly clockOffsetHandlers = new Set<(offsetMs: number) => void>();
  private readonly unsubSignaling: () => void;
  private readonly unsubOpen: () => void;

  public constructor(options: PlayerPeerClientOptions) {
    this.signaling = options.signaling;
    this.roomCode = options.roomCode;
    this.playerId = options.playerId;
    this.resumeToken = options.resumeToken;
    this.nickname = options.nickname;
    this.forceRelay = options.forceRelay ?? false;
    this.pcFactory =
      options.peerConnectionFactory ??
      ((config) => new RTCPeerConnection(config) as unknown as PeerConnectionLike);
    this.pingIntervalMs = options.pingIntervalMs ?? 5000;
    this.nowFn = options.nowFn ?? Date.now;

    this.unsubSignaling = this.signaling.onMessage((msg) => {
      void this.handleSignalingMessage(msg);
    });
    this.unsubOpen = this.signaling.onOpen(() => {
      if (!this.disposed && !this.isDataChannelOpen() && this.status !== "idle") {
        this.sendJoin();
      }
    });
  }

  public getStatus(): PlayerConnectionStatus {
    return this.status;
  }

  public getClockOffsetMs(): number | null {
    return this.clockOffsetMs;
  }

  public getHostNowEstimateMs(): number {
    return this.nowFn() + (this.clockOffsetMs ?? 0);
  }

  public isDataChannelOpen(): boolean {
    return Boolean(this.dc && this.dc.readyState === "open");
  }

  public setForceRelay(forceRelay: boolean): void {
    this.forceRelay = forceRelay;
  }

  public onStatusChange(handler: (status: PlayerConnectionStatus) => void): () => void {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  public onDataMessage(handler: (msg: DataChannelMessage) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  public onError(handler: (code: SignalingErrorCode, message: string) => void): () => void {
    this.errorHandlers.add(handler);
    return () => this.errorHandlers.delete(handler);
  }

  public onHostDisconnected(handler: (graceExpiresAtMs: number) => void): () => void {
    this.hostDisconnectHandlers.add(handler);
    return () => this.hostDisconnectHandlers.delete(handler);
  }

  public onClockOffsetChange(handler: (offsetMs: number) => void): () => void {
    this.clockOffsetHandlers.add(handler);
    return () => this.clockOffsetHandlers.delete(handler);
  }

  private setStatus(next: PlayerConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    for (const h of this.statusHandlers) {
      h(next);
    }
  }

  public start(): void {
    if (this.disposed) return;
    this.setStatus("joining");
    this.signaling.connect();
    if (this.signaling.getStatus() === "connected") {
      this.sendJoin();
    }
  }

  private sendJoin(): void {
    if (this.disposed) return;
    this.signaling.send({
      type: "JOIN_ROOM",
      roomCode: this.roomCode,
      playerId: this.playerId,
      resumeToken: this.resumeToken,
      nickname: this.nickname,
    });
  }

  public async handleSignalingMessage(msg: SignalingMessage): Promise<void> {
    if (this.disposed) return;

    switch (msg.type) {
      case "JOIN_ACCEPTED":
        if (msg.roomCode === this.roomCode && msg.playerId === this.playerId) {
          this.setStatus("negotiating");
        }
        break;

      case "SDP_OFFER":
        if (msg.roomCode === this.roomCode && msg.targetPlayerId === this.playerId) {
          await this.handleOffer(msg.sdp);
        }
        break;

      case "ICE_CANDIDATE":
        if (
          msg.roomCode === this.roomCode &&
          msg.senderRole === "host" &&
          msg.playerId === this.playerId
        ) {
          if (!this.remoteDescSet || !this.pc) {
            this.iceQueue.push(msg.candidate);
          } else {
            try {
              await this.pc.addIceCandidate(msg.candidate);
            } catch {
              // ignore malformed candidate
            }
          }
        }
        break;

      case "HOST_DISCONNECTED":
        if (msg.roomCode === this.roomCode) {
          // Do not tear down open DataChannel; notify UI of host grace window
          if (!this.isDataChannelOpen()) {
            this.setStatus("host_disconnected");
          }
          for (const h of this.hostDisconnectHandlers) {
            h(msg.graceExpiresAtMs);
          }
        }
        break;

      case "HOST_RECONNECTED":
        if (msg.roomCode === this.roomCode && !this.isDataChannelOpen()) {
          this.setStatus("reconnecting");
          this.sendJoin();
        }
        break;

      case "ROOM_ERROR":
        this.setStatus("error");
        for (const h of this.errorHandlers) {
          h(msg.code, msg.message);
        }
        break;

      default:
        break;
    }
  }

  private async handleOffer(sdp: string): Promise<void> {
    this.teardownPeerOnly();
    this.remoteDescSet = false;

    const iceResp = await this.signaling.getIceServers();
    if (this.disposed) return;

    const pc = this.pcFactory(buildRtcConfiguration(iceResp.iceServers, this.forceRelay));
    this.pc = pc;

    pc.onicecandidate = (ev) => {
      if (this.pc !== pc) return;
      const cand = ev.candidate;
      const payload: IceCandidatePayload | null = cand
        ? {
            candidate: cand.candidate ?? "",
            sdpMid: cand.sdpMid ?? null,
            sdpMLineIndex: cand.sdpMLineIndex ?? null,
            usernameFragment: cand.usernameFragment ?? null,
          }
        : null;
      this.signaling.send({
        type: "ICE_CANDIDATE",
        roomCode: this.roomCode,
        senderRole: "player",
        playerId: this.playerId,
        candidate: payload,
      });
    };

    pc.ondatachannel = (ev) => {
      if (this.pc !== pc) return;
      if (ev.channel) {
        this.attachDataChannel(ev.channel);
      }
    };

    pc.onconnectionstatechange = () => {
      if (this.pc !== pc) return;
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        this.handleChannelDrop();
      }
    };

    try {
      await pc.setRemoteDescription({ type: "offer", sdp });
      this.remoteDescSet = true;
      while (this.iceQueue.length > 0) {
        const cand = this.iceQueue.shift();
        if (cand !== undefined) {
          await pc.addIceCandidate(cand);
        }
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      if (!answer.sdp) {
        throw new Error("Missing SDP in answer");
      }
      this.signaling.send({
        type: "SDP_ANSWER",
        roomCode: this.roomCode,
        playerId: this.playerId,
        sdp: answer.sdp,
      });
    } catch {
      this.handleChannelDrop();
    }
  }

  private attachDataChannel(channel: DataChannelLike): void {
    this.dc = channel;

    const onOpen = () => {
      if (this.dc !== channel || this.disposed) return;
      if (this.reconnectTimer !== null) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.setStatus("connected");
      this.sendData({ type: "PLAYER_HELLO", clientSentAtMs: this.nowFn() });
      this.startPingLoop();
    };

    channel.onopen = onOpen;
    channel.onmessage = (ev) => {
      if (this.dc !== channel || this.disposed) return;
      if (typeof ev.data !== "string") return;
      const msg = parseDataChannelMessage(ev.data);
      if (!msg) return;

      if (msg.type === "PONG") {
        const receivedAt = this.nowFn();
        this.clockOffsetMs = estimateClockOffsetMs(
          msg.clientSentAtMs,
          msg.hostNowMs,
          receivedAt,
          this.clockOffsetMs
        );
        for (const h of this.clockOffsetHandlers) {
          h(this.clockOffsetMs);
        }
      }

      for (const h of this.messageHandlers) {
        h(msg);
      }
    };

    channel.onclose = () => {
      if (this.dc !== channel) return;
      this.handleChannelDrop();
    };

    if (channel.readyState === "open") {
      onOpen();
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = setInterval(() => {
      if (this.isDataChannelOpen()) {
        this.sendData({ type: "PING", clientSentAtMs: this.nowFn() });
      }
    }, this.pingIntervalMs);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private handleChannelDrop(): void {
    this.stopPingLoop();
    this.teardownPeerOnly();
    if (this.disposed || this.status === "error") return;
    this.setStatus("reconnecting");
    if (this.reconnectTimer === null) {
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        if (!this.disposed && !this.isDataChannelOpen()) {
          this.sendJoin();
        }
      }, 1000);
    }
  }

  public sendData(msg: DataChannelMessage): boolean {
    if (!this.dc || this.dc.readyState !== "open") {
      return false;
    }
    try {
      this.dc.send(serializeBoundedMessage(msg));
      return true;
    } catch {
      return false;
    }
  }

  public reconnectNow(): void {
    if (this.disposed) return;
    this.teardownPeerOnly();
    this.iceQueue = [];
    this.setStatus("reconnecting");
    this.sendJoin();
  }

  private teardownPeerOnly(): void {
    this.stopPingLoop();
    if (this.dc) {
      try {
        this.dc.close();
      } catch {
        // ignore
      }
      this.dc = null;
    }
    if (this.pc) {
      try {
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubSignaling();
    this.unsubOpen();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.teardownPeerOnly();
  }
}

export { DATA_CHANNEL_LABEL };
