import { applySenderQuality, applyContentHint } from './media.js';

/**
 * Native WebRTC Mesh manager with:
 * - Deterministic Perfect Negotiation (no offer glare during simultaneous screen shares)
 * - Separate transceivers/senders for camera vs. screen-share streams
 * - ICE candidate buffering until remoteDescription is set
 * - High-bitrate maxBitrate + contentHint enforcement via RTCRtpSender.setParameters()
 * - Periodic getStats() aggregation (RTT, send/recv Mbps, resolution, FPS, packet loss)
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
      const stream = entry.remoteStreams.get(streamId);
      this.onPeerStream(peerId, stream, kind);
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

  getOrCreatePeer(peerId) {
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
      isSettingRemoteAnswerPending: false,
      pendingCandidates: [],
      cameraSenders: new Map(), // kind ('audio'|'video') -> RTCRtpSender
      screenSenders: [], // RTCRtpSender[]
      remoteStreams: new Map(), // streamId -> MediaStream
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

    pc.onnegotiationneeded = async () => {
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        this.socket.emit('signal', {
          targetId: peerId,
          description: pc.localDescription,
        });
      } catch (err) {
        console.warn('[WebRTCMesh] negotiationneeded error:', err);
      } finally {
        entry.makingOffer = false;
      }
    };

    pc.onconnectionstatechange = () => {
      this.onConnectionState(peerId, pc.connectionState);
      if (pc.connectionState === 'failed') {
        try {
          pc.restartIce();
        } catch {
          // Ignore if closed
        }
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') {
        try {
          pc.restartIce();
        } catch {
          // Ignore if closed
        }
      }
    };

    pc.ontrack = (event) => {
      const stream = event.streams?.[0] || new MediaStream([event.track]);
      const streamId = stream.id;
      entry.remoteStreams.set(streamId, stream);

      const metaMap = this.streamMetaByPeer.get(peerId);
      const kind = metaMap?.get(streamId) || 'camera';

      this.onPeerStream(peerId, stream, kind);

      event.track.onended = () => {
        const liveTracks = stream.getTracks().filter((t) => t.readyState === 'live');
        if (liveTracks.length === 0) {
          entry.remoteStreams.delete(streamId);
          this.onPeerStreamRemoved(peerId, streamId, metaMap?.get(streamId) || kind);
        }
      };

      stream.onremovetrack = () => {
        const liveTracks = stream.getTracks().filter((t) => t.readyState === 'live');
        if (liveTracks.length === 0) {
          entry.remoteStreams.delete(streamId);
          this.onPeerStreamRemoved(peerId, streamId, metaMap?.get(streamId) || kind);
        }
      };
    };

    // Attach current local camera/mic tracks
    if (this.cameraStream) {
      this.socket.emit('stream-meta', {
        streamId: this.cameraStream.id,
        kind: 'camera',
        active: true,
      });
      for (const track of this.cameraStream.getTracks()) {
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

    // Attach active screen share tracks if already sharing when new peer joins
    if (this.screenStream) {
      this.socket.emit('stream-meta', {
        streamId: this.screenStream.id,
        kind: 'screen',
        active: true,
      });
      for (const track of this.screenStream.getTracks()) {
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
   * Handle incoming SDP description or ICE candidate from signaling.
   */
  async handleSignal({ fromId, description, candidate }) {
    if (!fromId) return;
    const entry = this.getOrCreatePeer(fromId);
    const { pc } = entry;

    try {
      if (description) {
        const readyForOffer =
          !entry.makingOffer &&
          (pc.signalingState === 'stable' || entry.isSettingRemoteAnswerPending);
        const offerCollision = description.type === 'offer' && !readyForOffer;

        entry.ignoreOffer = !entry.polite && offerCollision;
        if (entry.ignoreOffer) return;

        entry.isSettingRemoteAnswerPending = description.type === 'answer';
        await pc.setRemoteDescription(description);
        entry.isSettingRemoteAnswerPending = false;

        // Flush any buffered ICE candidates
        while (entry.pendingCandidates.length > 0) {
          const queued = entry.pendingCandidates.shift();
          try {
            await pc.addIceCandidate(queued);
          } catch {
            // Ignore stale candidates
          }
        }

        if (description.type === 'offer') {
          await pc.setLocalDescription();
          this.socket.emit('signal', {
            targetId: fromId,
            description: pc.localDescription,
          });
        }
      } else if (candidate) {
        if (pc.remoteDescription && pc.remoteDescription.type) {
          try {
            await pc.addIceCandidate(candidate);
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
      console.warn('[WebRTCMesh] handleSignal error:', err);
    }
  }

  /**
   * Replace or add a local camera/mic track across all active peer connections.
   */
  async replaceCameraTrack(track) {
    if (!track) return;

    if (!this.cameraStream) {
      this.cameraStream = new MediaStream([track]);
    } else {
      const existingOfKind = this.cameraStream.getTracks().filter((t) => t.kind === track.kind);
      for (const old of existingOfKind) {
        this.cameraStream.removeTrack(old);
      }
      this.cameraStream.addTrack(track);
    }

    this.socket.emit('stream-meta', {
      streamId: this.cameraStream.id,
      kind: 'camera',
      active: true,
    });

    for (const entry of this.peers.values()) {
      const existingSender = entry.cameraSenders.get(track.kind);
      if (existingSender) {
        await existingSender.replaceTrack(track);
        if (track.kind === 'video') {
          await applySenderQuality(existingSender, {
            kind: 'camera',
            presetId: this.qualityPreset,
            contentHint: 'motion',
          });
        }
      } else {
        const sender = entry.pc.addTrack(track, this.cameraStream);
        entry.cameraSenders.set(track.kind, sender);
        if (track.kind === 'video') {
          await applySenderQuality(sender, {
            kind: 'camera',
            presetId: this.qualityPreset,
            contentHint: 'motion',
          });
        }
      }
    }
  }

  /**
   * Publish a dedicated screen-share MediaStream (video + optional system audio).
   */
  async addScreenStream(stream) {
    if (this.screenStream) {
      await this.removeScreenStream();
    }

    this.screenStream = stream;
    this.socket.emit('stream-meta', {
      streamId: stream.id,
      kind: 'screen',
      active: true,
    });

    const videoTrack = stream.getVideoTracks()[0];
    if (videoTrack) {
      applyContentHint(videoTrack, this.screenContentHint);
    }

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
    }
  }

  /**
   * Remove screen-share senders from all peers and renegotiate cleanly.
   */
  async removeScreenStream() {
    const stream = this.screenStream;
    this.screenStream = null;
    if (!stream) return null;

    this.socket.emit('stream-meta', {
      streamId: stream.id,
      kind: 'screen',
      active: false,
    });
    this.socket.emit('screen-share-stopped', {
      streamId: stream.id,
    });

    for (const entry of this.peers.values()) {
      for (const sender of entry.screenSenders) {
        try {
          entry.pc.removeTrack(sender);
        } catch {
          // Ignore if peer already closed
        }
      }
      entry.screenSenders = [];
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

  /**
   * Update quality preset live for all camera & screen senders.
   */
  async updateQualityPreset(presetId) {
    this.qualityPreset = presetId;
    for (const entry of this.peers.values()) {
      const camVideoSender = entry.cameraSenders.get('video');
      if (camVideoSender) {
        await applySenderQuality(camVideoSender, {
          kind: 'camera',
          presetId,
          contentHint: 'motion',
        });
      }
      for (const sender of entry.screenSenders) {
        if (sender.track?.kind === 'video') {
          await applySenderQuality(sender, {
            kind: 'screen',
            presetId,
            contentHint: this.screenContentHint,
          });
        }
      }
    }
  }

  /**
   * Update screen-share contentHint live ("detail" for slides/text, "motion" for video/gameplay).
   */
  async updateScreenContentHint(hint) {
    this.screenContentHint = hint === 'motion' ? 'motion' : 'detail';
    if (this.screenStream) {
      const videoTrack = this.screenStream.getVideoTracks()[0];
      applyContentHint(videoTrack, this.screenContentHint);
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
      if (entry.pc.connectionState === 'connected') {
        connectedPeers += 1;
      }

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
        this.prevBytes.set(peerId, {
          bytesSent: peerBytesSent,
          bytesReceived: peerBytesRecv,
          timestamp: latestTimestamp,
        });
      }
    }

    const rttMs = rttCount > 0 ? Math.round(rttSum / rttCount) : null;
    const packetLossPct =
      packetsTotal > 0 ? Math.min(100, Number(((packetsLost / packetsTotal) * 100).toFixed(1))) : 0;

    let quality = 'good';
    if (connectedPeers === 0) {
      quality = 'connecting';
    } else if ((rttMs !== null && rttMs > 220) || packetLossPct > 6) {
      quality = 'poor';
    } else if ((rttMs !== null && rttMs > 110) || packetLossPct > 2) {
      quality = 'fair';
    }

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
    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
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
