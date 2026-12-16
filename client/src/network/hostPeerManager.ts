import {
  BUFFERED_AMOUNT_PAUSE_BYTES,
  DATA_CHANNEL_LABEL,
  type DataChannelMessage,
  type IceCandidatePayload,
  MAX_PENDING_SETUPS,
  type SignalingMessage,
  parseDataChannelMessage,
  serializeBoundedMessage,
  timingSafeEqualStrings,
} from "@quiz-platform/shared";
import { type SignalingClient, buildRtcConfiguration } from "./signalingClient.js";

export interface DataChannelLike {
  readonly readyState: RTCDataChannelState;
  readonly bufferedAmount: number;
  bufferedAmountLowThreshold: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onbufferedamountlow: ((ev: unknown) => void) | null;
}

export interface PeerConnectionLike {
  readonly connectionState: RTCPeerConnectionState;
  readonly remoteDescription: RTCSessionDescriptionInit | null;
  createDataChannel(label: string, init?: RTCDataChannelInit): DataChannelLike;
  createOffer(): Promise<RTCSessionDescriptionInit>;
  createAnswer(): Promise<RTCSessionDescriptionInit>;
  setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void>;
  setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void>;
  addIceCandidate(candidate: RTCIceCandidateInit | null): Promise<void>;
  close(): void;
  onicecandidate: ((ev: { candidate: RTCIceCandidate | IceCandidatePayload | null }) => void) | null;
  onconnectionstatechange: ((ev: unknown) => void) | null;
  ondatachannel: ((ev: { channel: DataChannelLike }) => void) | null;
}

export interface HostPeerManagerOptions {
  signaling: SignalingClient;
  roomCode: string;
  forceRelay?: boolean;
  peerConnectionFactory?: (config: RTCConfiguration) => PeerConnectionLike;
  setupTimeoutMs?: number;
  maxQueuedOutboundPerPeer?: number;
}

interface PendingJoin {
  playerId: string;
  resumeToken: string;
  nickname: string;
}

interface HostPeerSlot {
  playerId: string;
  nickname: string;
  pc: PeerConnectionLike;
  dc: DataChannelLike;
  remoteDescSet: boolean;
  iceQueue: Array<IceCandidatePayload | null>;
  outboundQueue: string[];
  setupSettled: boolean;
  setupTimer: ReturnType<typeof setTimeout> | null;
}

export class HostPeerManager {
  private readonly signaling: SignalingClient;
  private roomCode: string;
  private forceRelay: boolean;
  private readonly pcFactory: (config: RTCConfiguration) => PeerConnectionLike;
  private readonly setupTimeoutMs: number;
  private readonly maxQueuedOutboundPerPeer: number;

  private readonly playerTokens = new Map<string, string>();
  private readonly peers = new Map<string, HostPeerSlot>();
  private readonly pendingSetups = new Set<string>();
  private readonly setupQueue: PendingJoin[] = [];
  private cachedIce: { servers: RTCIceServer[]; fetchedAtMs: number } | null = null;
  private iceFetchPromise: Promise<RTCIceServer[]> | null = null;
  private disposed = false;

  private readonly peerOpenHandlers = new Set<(playerId: string, nickname: string) => void>();
  private readonly peerCloseHandlers = new Set<(playerId: string) => void>();
  private readonly messageHandlers = new Set<(playerId: string, msg: DataChannelMessage) => void>();
  private readonly unsubSignaling: () => void;

  public constructor(options: HostPeerManagerOptions) {
    this.signaling = options.signaling;
    this.roomCode = options.roomCode;
    this.forceRelay = options.forceRelay ?? false;
    this.pcFactory =
      options.peerConnectionFactory ??
      ((config) => new RTCPeerConnection(config) as unknown as PeerConnectionLike);
    this.setupTimeoutMs = options.setupTimeoutMs ?? 15_000;
    this.maxQueuedOutboundPerPeer = options.maxQueuedOutboundPerPeer ?? 128;

    this.unsubSignaling = this.signaling.onMessage((msg) => {
      void this.handleSignalingMessage(msg);
    });
  }

  public setRoomCode(roomCode: string): void {
    this.roomCode = roomCode;
  }

  public setForceRelay(forceRelay: boolean): void {
    this.forceRelay = forceRelay;
  }

  public seedKnownTokens(tokens: Record<string, string>): void {
    for (const [pid, tok] of Object.entries(tokens)) {
      this.playerTokens.set(pid, tok);
    }
  }

  public onPeerOpen(handler: (playerId: string, nickname: string) => void): () => void {
    this.peerOpenHandlers.add(handler);
    return () => this.peerOpenHandlers.delete(handler);
  }

  public onPeerDisconnected(handler: (playerId: string) => void): () => void {
    this.peerCloseHandlers.add(handler);
    return () => this.peerCloseHandlers.delete(handler);
  }

  public onDataMessage(
    handler: (playerId: string, msg: DataChannelMessage) => void
  ): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  public getPendingSetupCount(): number {
    return this.pendingSetups.size;
  }

  public getQueuedSetupCount(): number {
    return this.setupQueue.length;
  }

  public isPeerOpen(playerId: string): boolean {
    const slot = this.peers.get(playerId);
    return Boolean(slot && slot.dc.readyState === "open");
  }

  public getOpenPeerIds(): string[] {
    const open: string[] = [];
    for (const [pid, slot] of this.peers.entries()) {
      if (slot.dc.readyState === "open") {
        open.push(pid);
      }
    }
    return open;
  }

  public async handleSignalingMessage(msg: SignalingMessage): Promise<void> {
    if (this.disposed) return;

    switch (msg.type) {
      case "PEER_JOINED": {
        if (msg.roomCode !== this.roomCode) return;
        const existingToken = this.playerTokens.get(msg.playerId);
        if (existingToken !== undefined && !timingSafeEqualStrings(existingToken, msg.resumeToken)) {
          return;
        }
        this.playerTokens.set(msg.playerId, msg.resumeToken);

        // Deduplicate queued entry if player re-joined while queued
        const qIdx = this.setupQueue.findIndex((q) => q.playerId === msg.playerId);
        if (qIdx >= 0) {
          this.setupQueue.splice(qIdx, 1);
        }
        this.setupQueue.push({
          playerId: msg.playerId,
          resumeToken: msg.resumeToken,
          nickname: msg.nickname,
        });
        this.pumpSetupQueue();
        break;
      }

      case "SDP_ANSWER": {
        if (msg.roomCode !== this.roomCode) return;
        const slot = this.peers.get(msg.playerId);
        if (!slot) return;
        try {
          await slot.pc.setRemoteDescription({ type: "answer", sdp: msg.sdp });
          slot.remoteDescSet = true;
          while (slot.iceQueue.length > 0) {
            const cand = slot.iceQueue.shift();
            if (cand !== undefined) {
              await slot.pc.addIceCandidate(cand);
            }
          }
        } catch {
          this.teardownPeer(msg.playerId, true);
        }
        break;
      }

      case "ICE_CANDIDATE": {
        if (msg.roomCode !== this.roomCode || msg.senderRole !== "player") return;
        const slot = this.peers.get(msg.playerId);
        if (!slot) return;
        if (!slot.remoteDescSet) {
          slot.iceQueue.push(msg.candidate);
        } else {
          try {
            await slot.pc.addIceCandidate(msg.candidate);
          } catch {
            // Ignore malformed late ICE candidate
          }
        }
        break;
      }

      default:
        break;
    }
  }

  private async getIceServersCached(): Promise<RTCIceServer[]> {
    const now = Date.now();
    if (this.cachedIce && now - this.cachedIce.fetchedAtMs < 60_000) {
      return this.cachedIce.servers;
    }
    if (!this.iceFetchPromise) {
      this.iceFetchPromise = this.signaling
        .getIceServers()
        .then((resp) => {
          const servers = resp.iceServers as RTCIceServer[];
          this.cachedIce = { servers, fetchedAtMs: Date.now() };
          return servers;
        })
        .finally(() => {
          this.iceFetchPromise = null;
        });
    }
    return this.iceFetchPromise;
  }

  public refreshIceServers(): void {
    this.cachedIce = null;
  }

  private pumpSetupQueue(): void {
    if (this.disposed) return;
    while (
      !this.disposed &&
      this.pendingSetups.size < MAX_PENDING_SETUPS &&
      this.setupQueue.length > 0
    ) {
      const next = this.setupQueue.shift();
      if (!next) break;
      this.pendingSetups.add(next.playerId);
      void this.startPeerSetup(next);
    }
  }

  private settlePendingSetup(playerId: string): void {
    const slot = this.peers.get(playerId);
    if (slot) {
      if (slot.setupTimer !== null) {
        clearTimeout(slot.setupTimer);
        slot.setupTimer = null;
      }
      slot.setupSettled = true;
    }
    if (this.pendingSetups.delete(playerId)) {
      this.pumpSetupQueue();
    }
  }

  private async startPeerSetup(join: PendingJoin): Promise<void> {
    // Close any previous slot for this player before starting fresh
    if (this.peers.has(join.playerId)) {
      this.teardownPeer(join.playerId, false);
      this.pendingSetups.add(join.playerId);
    }

    const iceServers = await this.getIceServersCached();
    if (this.disposed || !this.pendingSetups.has(join.playerId)) {
      this.pendingSetups.delete(join.playerId);
      return;
    }

    const pc = this.pcFactory(buildRtcConfiguration(iceServers, this.forceRelay));
    const dc = pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true });
    dc.bufferedAmountLowThreshold = Math.floor(BUFFERED_AMOUNT_PAUSE_BYTES / 2);

    const slot: HostPeerSlot = {
      playerId: join.playerId,
      nickname: join.nickname,
      pc,
      dc,
      remoteDescSet: false,
      iceQueue: [],
      outboundQueue: [],
      setupSettled: false,
      setupTimer: null,
    };
    this.peers.set(join.playerId, slot);

    slot.setupTimer = setTimeout(() => {
      if (!slot.setupSettled && this.peers.get(join.playerId) === slot) {
        this.teardownPeer(join.playerId, true);
      }
    }, this.setupTimeoutMs);

    pc.onicecandidate = (ev) => {
      if (this.peers.get(join.playerId) !== slot) return;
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
        senderRole: "host",
        playerId: join.playerId,
        candidate: payload,
      });
    };

    pc.onconnectionstatechange = () => {
      if (this.peers.get(join.playerId) !== slot) return;
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        this.teardownPeer(join.playerId, true);
      }
    };

    dc.onopen = () => {
      if (this.peers.get(join.playerId) !== slot) return;
      this.settlePendingSetup(join.playerId);
      this.flushOutboundQueue(slot);
      for (const handler of this.peerOpenHandlers) {
        handler(join.playerId, join.nickname);
      }
    };

    dc.onbufferedamountlow = () => {
      if (this.peers.get(join.playerId) !== slot) return;
      this.flushOutboundQueue(slot);
    };

    dc.onmessage = (ev) => {
      if (this.peers.get(join.playerId) !== slot) return;
      if (typeof ev.data !== "string") return;
      const parsed = parseDataChannelMessage(ev.data);
      if (!parsed) return;
      for (const handler of this.messageHandlers) {
        handler(join.playerId, parsed);
      }
    };

    dc.onclose = () => {
      if (this.peers.get(join.playerId) !== slot) return;
      this.teardownPeer(join.playerId, true);
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      if (!offer.sdp) {
        throw new Error("Missing SDP in offer");
      }
      this.signaling.send({
        type: "SDP_OFFER",
        roomCode: this.roomCode,
        targetPlayerId: join.playerId,
        sdp: offer.sdp,
      });
    } catch {
      this.teardownPeer(join.playerId, true);
    }
  }

  private flushOutboundQueue(slot: HostPeerSlot): void {
    while (
      slot.outboundQueue.length > 0 &&
      slot.dc.readyState === "open" &&
      slot.dc.bufferedAmount <= BUFFERED_AMOUNT_PAUSE_BYTES
    ) {
      const frame = slot.outboundQueue.shift();
      if (frame !== undefined) {
        try {
          slot.dc.send(frame);
        } catch {
          break;
        }
      }
    }
  }

  public sendToPeer(playerId: string, msg: DataChannelMessage): boolean {
    const slot = this.peers.get(playerId);
    if (!slot || slot.dc.readyState !== "open") {
      return false;
    }
    const frame = serializeBoundedMessage(msg);
    if (
      slot.outboundQueue.length === 0 &&
      slot.dc.bufferedAmount <= BUFFERED_AMOUNT_PAUSE_BYTES
    ) {
      try {
        slot.dc.send(frame);
        return true;
      } catch {
        return false;
      }
    }
    if (slot.outboundQueue.length < this.maxQueuedOutboundPerPeer) {
      slot.outboundQueue.push(frame);
      return true;
    }
    return false;
  }

  public async broadcastBatched(
    playerIds: string[],
    buildMessage: (playerId: string) => DataChannelMessage | null,
    batchSize = 25
  ): Promise<void> {
    for (let i = 0; i < playerIds.length; i += batchSize) {
      if (this.disposed) return;
      const slice = playerIds.slice(i, i + batchSize);
      for (const pid of slice) {
        const msg = buildMessage(pid);
        if (msg) {
          this.sendToPeer(pid, msg);
        }
      }
      if (i + batchSize < playerIds.length) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }
  }

  private teardownPeer(playerId: string, notifyDisconnect: boolean): void {
    const slot = this.peers.get(playerId);
    if (!slot) return;
    this.peers.delete(playerId);
    if (slot.setupTimer !== null) {
      clearTimeout(slot.setupTimer);
      slot.setupTimer = null;
    }
    try {
      slot.dc.close();
    } catch {
      // ignore
    }
    try {
      slot.pc.close();
    } catch {
      // ignore
    }
    if (this.pendingSetups.delete(playerId)) {
      this.pumpSetupQueue();
    }
    if (notifyDisconnect) {
      for (const handler of this.peerCloseHandlers) {
        handler(playerId);
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubSignaling();
    this.setupQueue.length = 0;
    for (const pid of Array.from(this.peers.keys())) {
      this.teardownPeer(pid, false);
    }
    this.pendingSetups.clear();
  }
}
