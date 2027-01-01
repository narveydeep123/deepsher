import { applySenderQuality, applyContentHint } from './media.js';

/**
 * Rock-solid Native WebRTC Mesh Manager:
 * - Deterministic Perfect Negotiation with glare/race protection on initial offer
 * - Suppresses onnegotiationneeded while handling incoming remote offers so Chrome never collides
 * - Always creates a fresh MediaStream snapshot when new remote tracks (audio/video) arrive
 * - ICE candidate buffering until remoteDescription is set
 * - Clean track add/replace so late camera/mic acquisition or Lobby->Call transitions work seamlessly
 * - Automatic ICE restart on transient failure
 */
export class WebRTCMesh {
  constructor({
    selfId,
    socket,
    iceConfig,
    qualityPreset = 'ultra',
    screenContentHint = 'detail',
    onPeerStream,
    onPeerStreamRemoved,
    onConnectionState,
    onStats,
  }) {
    this.selfId = selfId;
    this.socket = socket;
    this.iceConfig = iceConfig;
    this.qualityPreset = qualityPreset;
    this.screenContentHint = screenContentHint;

    this.onPeerStream = onPeerStream || (() => {});
    this.onPeerStreamRemoved = onPeerStreamRemoved || (() => {});
    this.onConnectionState = onConnectionState || (() => {});
    this.onStats = onStats || (() => {});

    /** @type {MediaStream | null} */
    this.cameraStream = null;
    /** @type {MediaStream | null} */
    this.screenStream = null;

    /** @type {Map<string, object>} */
    this.peers = new Map();
    /** @type {Map<string, Map<string, 'camera' | 'screen'>>} */
    this.streamMetaByPeer = new Map();
    /** @type {Map<string, { bytesSent: number, bytesReceived: number, timestamp: number }>} */
    this.prevBytes = new Map();

    this.statsTimer = setInterval(() => {
      this.collectStats().catch(() => {});
    }, 2000);
  }

  setLocalCameraStream(stream) {
    this.cameraStream = stream;
    if (stream && stream.getTracks().length > 0) {
      this.socket.emit('stream-meta', {
        streamId: stream.id,
        kind: 'camera',
        active: true,
      });
    }
  }

  setStreamMeta(peerId, streamId, kind, active = true) {
    if (!peerId || !streamId) return;
    let map = this.streamMetaByPeer.get(peerId);
    if (!map) {
      map = new Map();
      this.streamMetaByPeer.set(peerId, map);
    }

    if (active) {
      map.set(streamId, kind);
    } else {
      map.delete(streamId);
    }

    const entry = this.peers.get(peerId);
    if (!entry) return;

    if (active && entry.remoteStreams.has(streamId)) {
      this.onPeerStream(peerId, entry.remoteStreams.get(streamId), kind);
    } else if (!active && entry.remoteStreams.has(streamId)) {
      entry.remoteStreams.delete(streamId);
      this.onPeerStreamRemoved(peerId, streamId, kind);
    }
  }

  hydratePeerStreamsMeta(peerId, streamsObj = {}) {
    if (!streamsObj || typeof streamsObj !== 'object') return;
    for (const [streamId, kind] of Object.entries(streamsObj)) {
      this.setStreamMeta(peerId, streamId, kind === 'screen' ? 'screen' : 'camera', true);
    }
  }

  async sendOffer(entry) {
    const { pc, id: peerId } = entry;
    if (entry.suppressNegotiation || entry.makingOffer || pc.signalingState !== 'stable') {
      return;
    }
    try {
      entry.makingOffer = true;
      const offer = await pc.createOffer();
      if (pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(offer);
      this.socket.emit('signal', {
        targetId: peerId,
        description: pc.localDescription.toJSON ? pc.localDescription.toJSON() : pc.localDescription,
      });
    } catch (err) {
      console.warn('[WebRTCMesh] sendOffer error:', err);
    } finally {
      entry.makingOffer = false;
    }
  }

  getOrCreatePeer(peerId, { skipInitialNegotiation = false } = {}) {
    const existing = this.peers.get(peerId);
    if (existing) return existing;

    const pc = new RTCPeerConnection(this.iceConfig);
    const polite = this.selfId.localeCompare(peerId) < 0;

    const entry = {
      id: peerId,
      pc,
      polite,
      makingOffer: false,
      ignoreOffer: false,
      suppressNegotiation: skipInitialNegotiation,
      isSettingRemoteAnswerPending: false,
      pendingCandidates: [],
      cameraSenders: new Map(), // kind ('audio'|'video') -> RTCRtpSender
      screenSenders: [],
      remoteStreams: new Map(), // streamId -> MediaStream
      combinedRemoteStream: new MediaStream(), // single reliable stream containing all remote cam/mic tracks
      restartAttempted: false,
    };

    this.peers.set(peerId, entry);

    pc.onicecandidate = ({ candidate }) => {
      if (candidate) {
        this.socket.emit('signal', {
          targetId: peerId,
          candidate: candidate.toJSON ? candidate.toJSON() : candidate,
        });
      }
    };

    pc.onnegotiationneeded = () => {
      if (entry.suppressNegotiation) return;
      this.sendOffer(entry);
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      this.onConnectionState(peerId, state);
      if (state === 'connected') {
        entry.restartAttempted = false;
      } else if (state === 'failed' && !entry.restartAttempted) {
        entry.restartAttempted = true;
        try {
          pc.restartIce();
          this.sendOffer(entry);
        } catch {
          // Ignore if closed
        }
      }
    };

    pc.oniceconnectionstatechange = () => {
      const s = pc.iceConnectionState;
      if (s === 'connected' || s === 'completed') {
        this.onConnectionState(peerId, 'connected');
      } else if (s === 'checking') {
        this.onConnectionState(peerId, 'connecting');
      } else if (s === 'disconnected') {
        this.onConnectionState(peerId, 'disconnected');
      } else if (s === 'failed') {
        this.onConnectionState(peerId, 'failed');
        if (!entry.restartAttempted) {
          entry.restartAttempted = true;
          try {
            pc.restartIce();
          } catch {
            // Ignore
          }
        }
      }
    };

    pc.ontrack = (event) => {
      const incomingTrack = event.track;
      const incomingStream = event.streams?.[0] || null;
      const streamId = incomingStream?.id || `track-${incomingTrack.id}`;
      const metaMap = this.streamMetaByPeer.get(peerId);
      const kind = metaMap?.get(streamId) || 'camera';

      if (kind === 'screen') {
        const screenStream = incomingStream || new MediaStream([incomingTrack]);
        entry.remoteStreams.set(streamId, screenStream);
        this.onPeerStream(peerId, new MediaStream(screenStream.getTracks()), 'screen');
        return;
      }

      // Replace any older track of the same kind inside combinedRemoteStream
      const oldTracks = entry.combinedRemoteStream
        .getTracks()
        .filter((t) => t.kind === incomingTrack.kind && t.id !== incomingTrack.id);
      for (const old of oldTracks) {
        entry.combinedRemoteStream.removeTrack(old);
      }
      if (!entry.combinedRemoteStream.getTracks().some((t) => t.id === incomingTrack.id)) {
        entry.combinedRemoteStream.addTrack(incomingTrack);
      }

      // Always emit a fresh MediaStream snapshot so React re-renders reliably for both audio & video
      const emitSnapshot = () => {
        const live = entry.combinedRemoteStream.getTracks().filter((t) => t.readyState !== 'ended');
        if (live.length > 0) {
          this.onPeerStream(peerId, new MediaStream(live), 'camera');
        }
      };

      entry.remoteStreams.set(streamId, entry.combinedRemoteStream);
      emitSnapshot();

      incomingTrack.onunmute = emitSnapshot;
      incomingTrack.onmute = emitSnapshot;
      incomingTrack.onended = () => {
        entry.combinedRemoteStream.removeTrack(incomingTrack);
        const remaining = entry.combinedRemoteStream.getTracks().filter((t) => t.readyState === 'live');
        if (remaining.length === 0) {
          entry.remoteStreams.delete(streamId);
          this.onPeerStreamRemoved(peerId, streamId, 'camera');
        } else {
          emitSnapshot();
        }
      };
    };

    // Attach current local camera/mic tracks
    if (this.cameraStream) {
      for (const track of this.cameraStream.getTracks()) {
        if (track.readyState === 'ended') continue;
        const sender = pc.addTrack(track, this.cameraStream);
        entry.cameraSenders.set(track.kind, sender);
        if (track.kind === 'video') {
          applySenderQuality(sender, {
            kind: 'camera',
            presetId: this.qualityPreset,
            contentHint: 'motion',
          });
        }
      }
    }

    // Ensure peer receives audio/video even if this side currently has no local cam or mic
    if (!entry.cameraSenders.has('audio') && !skipInitialNegotiation) {
      try {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      } catch {
        // Ignore
      }
    }
    if (!entry.cameraSenders.has('video') && !skipInitialNegotiation) {
      try {
        pc.addTransceiver('video', { direction: 'recvonly' });
      } catch {
        // Ignore
      }
    }

    // Attach active screen share if already sharing
    if (this.screenStream) {
      for (const track of this.screenStream.getTracks()) {
        if (track.readyState === 'ended') continue;
        const sender = pc.addTrack(track, this.screenStream);
        entry.screenSenders.push(sender);
        if (track.kind === 'video') {
          applyContentHint(track, this.screenContentHint);
          applySenderQuality(sender, {
            kind: 'screen',
            presetId: this.qualityPreset,
            contentHint: this.screenContentHint,
          });
        }
      }
    }

    return entry;
  }

  /**
   * Handle incoming SDP offer/answer or ICE candidate without glare collisions.
   */
  async handleSignal({ fromId, description, candidate }) {
    if (!fromId) return;
    const isIncomingOffer = Boolean(description && description.type === 'offer');
    const entry = this.getOrCreatePeer(fromId, { skipInitialNegotiation: isIncomingOffer });
    const { pc } = entry;

    try {
      if (description) {
        if (isIncomingOffer) {
          entry.suppressNegotiation = true;
        }

        const readyForOffer =
          !entry.makingOffer &&
          (pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
        const offerCollision = isIncomingOffer && !readyForOffer;

        entry.ignoreOffer = !entry.polite && offerCollision;
        if (entry.ignoreOffer) {
          entry.suppressNegotiation = false;
          return;
        }

        if (offerCollision && entry.polite) {
          await pc.setLocalDescription({ type: 'rollback' });
        }

        entry.isSettingRemoteAnswerPending = description.type === 'answer';
        await pc.setRemoteDescription(new RTCSessionDescription(description));
        entry.isSettingRemoteAnswerPending = false;

        // Flush queued ICE candidates now that remoteDescription is set
        while (entry.pendingCandidates.length > 0) {
          const queued = entry.pendingCandidates.shift();
          try {
            await pc.addIceCandidate(new RTCIceCandidate(queued));
          } catch {
            // Ignore stale candidates
          }
        }

        if (isIncomingOffer) {
          // Ensure any local live tracks are attached before creating the answer
          if (this.cameraStream) {
            for (const track of this.cameraStream.getTracks()) {
              if (track.readyState === 'ended') continue;
              const existingSender = entry.cameraSenders.get(track.kind);
              if (existingSender) {
                await existingSender.replaceTrack(track);
              } else {
                // Find an existing matching transceiver created by setRemoteDescription
                const transceiver = pc
                  .getTransceivers()
                  .find((t) => t.receiver.track?.kind === track.kind && (!t.sender.track || t.sender.track.readyState === 'ended'));
                if (transceiver) {
                  transceiver.direction = 'sendrecv';
                  await transceiver.sender.replaceTrack(track);
                  entry.cameraSenders.set(track.kind, transceiver.sender);
                } else {
                  const sender = pc.addTrack(track, this.cameraStream);
                  entry.cameraSenders.set(track.kind, sender);
                }
              }
            }
          }

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          this.socket.emit('signal', {
            targetId: fromId,
            description: pc.localDescription.toJSON ? pc.localDescription.toJSON() : pc.localDescription,
          });
          entry.suppressNegotiation = false;
        }
      } else if (candidate) {
        if (pc.remoteDescription && pc.remoteDescription.type) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } catch (err) {
            if (!entry.ignoreOffer) {
              console.warn('[WebRTCMesh] addIceCandidate error:', err);
            }
          }
        } else {
          entry.pendingCandidates.push(candidate);
        }
      }
    } catch (err) {
      entry.isSettingRemoteAnswerPending = false;
      entry.suppressNegotiation = false;
      console.warn('[WebRTCMesh] handleSignal error:', err);
    }
  }

  /**
   * Replace or add a local camera/mic track across all active peer connections.
   */
  async replaceCameraTrack(track) {
    if (!track || track.readyState === 'ended') return;

    if (!this.cameraStream) {
      this.cameraStream = new MediaStream([track]);
    } else {
      const existingOfKind = this.cameraStream.getTracks().filter((t) => t.kind === track.kind && t.id !== track.id);
      for (const old of existingOfKind) {
        this.cameraStream.removeTrack(old);
      }
      if (!this.cameraStream.getTracks().some((t) => t.id === track.id)) {
        this.cameraStream.addTrack(track);
      }
    }

    for (const entry of this.peers.values()) {
      const existingSender = entry.cameraSenders.get(track.kind);
      if (existingSender) {
        await existingSender.replaceTrack(track);
        const matchingTransceiver = entry.pc.getTransceivers().find((t) => t.sender === existingSender);
        if (matchingTransceiver && matchingTransceiver.direction === 'recvonly') {
          matchingTransceiver.direction = 'sendrecv';
          await this.sendOffer(entry);
        }
      } else {
        const transceiver = entry.pc
          .getTransceivers()
          .find((t) => t.receiver.track?.kind === track.kind && !t.sender.track);
        if (transceiver) {
          transceiver.direction = 'sendrecv';
          await transceiver.sender.replaceTrack(track);
          entry.cameraSenders.set(track.kind, transceiver.sender);
          await this.sendOffer(entry);
        } else {
          const sender = entry.pc.addTrack(track, this.cameraStream);
          entry.cameraSenders.set(track.kind, sender);
          await this.sendOffer(entry);
        }
      }

      if (track.kind === 'video') {
        const s = entry.cameraSenders.get('video');
        if (s) {
          await applySenderQuality(s, {
            kind: 'camera',
            presetId: this.qualityPreset,
            contentHint: 'motion',
          });
        }
      }
    }
  }

  async addScreenStream(stream) {
    if (this.screenStream) {
      await this.removeScreenStream();
    }
    this.screenStream = stream;
    this.socket.emit('stream-meta', { streamId: stream.id, kind: 'screen', active: true });
    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) applyContentHint(videoTrack, this.screenContentHint);
    for (const entry of this.peers.values()) {
      for (const track of stream.getTracks()) {
        const sender = entry.pc.addTrack(track, stream);
        entry.screenSenders.push(sender);
        if (track.kind === 'video') {
          await applySenderQuality(sender, {
            kind: 'screen',
            presetId: this.qualityPreset,
            contentHint: this.screenContentHint,
          });
        }
      }
      await this.sendOffer(entry);
    }
  }

  async removeScreenStream() {
    const stream = this.screenStream;
    this.screenStream = null;
    if (!stream) return null;
    this.socket.emit('stream-meta', { streamId: stream.id, kind: 'screen', active: false });
    this.socket.emit('screen-share-stopped', { streamId: stream.id });
    for (const entry of this.peers.values()) {
      for (const sender of entry.screenSenders) {
        try {
          entry.pc.removeTrack(sender);
        } catch {
          // Ignore
        }
      }
      entry.screenSenders = [];
      await this.sendOffer(entry);
    }
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // Ignore
      }
    }
    return stream.id;
  }

  async updateQualityPreset(presetId) {
    this.qualityPreset = presetId;
    for (const entry of this.peers.values()) {
      const camVideoSender = entry.cameraSenders.get('video');
      if (camVideoSender) {
        await applySenderQuality(camVideoSender, { kind: 'camera', presetId, contentHint: 'motion' });
      }
      for (const sender of entry.screenSenders) {
        if (sender.track?.kind === 'video') {
          await applySenderQuality(sender, { kind: 'screen', presetId, contentHint: this.screenContentHint });
        }
      }
    }
  }

  async updateScreenContentHint(hint) {
    this.screenContentHint = hint === 'motion' ? 'motion' : 'detail';
    if (this.screenStream) {
      applyContentHint(this.screenStream.getVideoTracks()[0], this.screenContentHint);
    }
    for (const entry of this.peers.values()) {
      for (const sender of entry.screenSenders) {
        if (sender.track?.kind === 'video') {
          await applySenderQuality(sender, {
            kind: 'screen',
            presetId: this.qualityPreset,
            contentHint: this.screenContentHint,
          });
        }
      }
    }
  }

  async collectStats() {
    if (this.peers.size === 0) {
      this.onStats({
        connectedPeers: 0,
        rttMs: null,
        sendMbps: 0,
        recvMbps: 0,
        packetLossPct: 0,
        sendResolution: null,
        sendFps: null,
        quality: 'idle',
      });
      return;
    }

    let rttSum = 0;
    let rttCount = 0;
    let totalSendBps = 0;
    let totalRecvBps = 0;
    let packetsLost = 0;
    let packetsTotal = 0;
    let sendWidth = 0;
    let sendHeight = 0;
    let sendFps = 0;
    let connectedPeers = 0;

    for (const [peerId, entry] of this.peers.entries()) {
      if (entry.pc.connectionState === 'connected') connectedPeers += 1;
      let report;
      try {
        report = await entry.pc.getStats();
      } catch {
        continue;
      }

      let peerBytesSent = 0;
      let peerBytesRecv = 0;
      let latestTimestamp = 0;

      report.forEach((stat) => {
        if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && stat.nominated) {
          if (typeof stat.currentRoundTripTime === 'number') {
            rttSum += stat.currentRoundTripTime * 1000;
            rttCount += 1;
          }
        }
        if (stat.type === 'outbound-rtp' && stat.kind === 'video') {
          peerBytesSent += stat.bytesSent || 0;
          latestTimestamp = Math.max(latestTimestamp, stat.timestamp || 0);
          if ((stat.frameWidth || 0) * (stat.frameHeight || 0) >= sendWidth * sendHeight) {
            sendWidth = stat.frameWidth || sendWidth;
            sendHeight = stat.frameHeight || sendHeight;
            sendFps = stat.framesPerSecond || sendFps;
          }
        }
        if (stat.type === 'inbound-rtp' && stat.kind === 'video') {
          peerBytesRecv += stat.bytesReceived || 0;
          latestTimestamp = Math.max(latestTimestamp, stat.timestamp || 0);
          packetsLost += stat.packetsLost || 0;
          packetsTotal += (stat.packetsReceived || 0) + (stat.packetsLost || 0);
        }
      });

      const prev = this.prevBytes.get(peerId);
      if (prev && latestTimestamp > prev.timestamp) {
        const dtSec = (latestTimestamp - prev.timestamp) / 1000;
        if (dtSec > 0) {
          totalSendBps += Math.max(0, ((peerBytesSent - prev.bytesSent) * 8) / dtSec);
          totalRecvBps += Math.max(0, ((peerBytesRecv - prev.bytesReceived) * 8) / dtSec);
        }
      }
      if (latestTimestamp > 0) {
        this.prevBytes.set(peerId, { bytesSent: peerBytesSent, bytesReceived: peerBytesRecv, timestamp: latestTimestamp });
      }
    }

    const rttMs = rttCount > 0 ? Math.round(rttSum / rttCount) : null;
    const packetLossPct =
      packetsTotal > 0 ? Math.min(100, Number(((packetsLost / packetsTotal) * 100).toFixed(1))) : 0;
    let quality = 'good';
    if (connectedPeers === 0) quality = 'connecting';
    else if ((rttMs !== null && rttMs > 220) || packetLossPct > 6) quality = 'poor';
    else if ((rttMs !== null && rttMs > 110) || packetLossPct > 2) quality = 'fair';

    this.onStats({
      connectedPeers,
      rttMs,
      sendMbps: Number((totalSendBps / 1_000_000).toFixed(2)),
      recvMbps: Number((totalRecvBps / 1_000_000).toFixed(2)),
      packetLossPct,
      sendResolution: sendWidth && sendHeight ? `${sendWidth}x${sendHeight}` : null,
      sendFps: sendFps ? Math.round(sendFps) : null,
      quality,
    });
  }

  closePeer(peerId) {
    const entry = this.peers.get(peerId);
    if (!entry) return;
    try {
      entry.pc.onicecandidate = null;
      entry.pc.onnegotiationneeded = null;
      entry.pc.ontrack = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.oniceconnectionstatechange = null;
      entry.pc.close();
    } catch {
      // Ignore
    }
    this.peers.delete(peerId);
    this.streamMetaByPeer.delete(peerId);
    this.prevBytes.delete(peerId);
  }

  destroy() {
    clearInterval(this.statsTimer);
    for (const peerId of Array.from(this.peers.keys())) this.closePeer(peerId);
    if (this.screenStream) {
      for (const track of this.screenStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      }
      this.screenStream = null;
    }
  }
}
