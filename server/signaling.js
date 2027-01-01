import crypto from 'node:crypto';

const ROOM_ID_PATTERN = /^[A-Z0-9][A-Z0-9-]{3,15}$/i;
const MAX_DISPLAY_NAME = 40;
const MAX_AVATAR_BYTES = 600_000;
const MAX_IMAGE_DATA_BYTES = 9_500_000;
const VALID_MODES = new Set(['video', 'explain', 'letterhead', 'images']);
const VALID_DURATIONS = new Set([60, 120, 180]);

function sanitizeRoomId(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();
  return ROOM_ID_PATTERN.test(trimmed) ? trimmed : null;
}

function sanitizeName(raw) {
  if (typeof raw !== 'string') return 'Guest';
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_DISPLAY_NAME);
  return cleaned || 'Guest';
}

const ALLOWED_IMAGE_DATA_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif|heif|heic);base64,/i;

function sanitizeAvatar(raw) {
  if (typeof raw !== 'string') return null;
  if (!ALLOWED_IMAGE_DATA_RE.test(raw)) return null;
  if (raw.length > MAX_AVATAR_BYTES) return null;
  return raw;
}

function sanitizeImageData(raw) {
  if (typeof raw !== 'string') return null;
  if (!ALLOWED_IMAGE_DATA_RE.test(raw)) return null;
  if (raw.length > MAX_IMAGE_DATA_BYTES) return null;
  return raw;
}

function sanitizeMediaState(raw = {}) {
  return {
    audioEnabled: Boolean(raw.audioEnabled),
    videoEnabled: Boolean(raw.videoEnabled),
    hasMic: raw.hasMic !== false,
    hasCam: raw.hasCam !== false,
  };
}

function createInitialBoard() {
  return {
    mode: 'video', // 'video' | 'explain' | 'letterhead' | 'images'
    explainPage: 0,
    letterheadPage: 0,
    explainPages: [[], [], [], [], []],
    letterheadPages: [[], [], [], [], []],
    letterheadImage: null,
    imageBoardSlides: [], // [{ id, name, dataUrl }]
    imageBoardIndex: 0,
    imageBoardAnnotations: {}, // slideId -> elements[]
  };
}

/**
 * Signaling & live collaboration coordinator for deepu sher.
 * Supports:
 * - Host room creation with duration timer (1h / 2h / 3h)
 * - Host token resume via /join/:roomId
 * - Waiting room approval (Allow / Decline) + Remove participant
 * - WebRTC mesh SDP/ICE relay
 * - Synced Call Modes (video / explain / letterhead / images)
 * - Synced 5-page whiteboard & annotation state
 */
export function attachSignaling(io, { maxParticipants = 10 } = {}) {
  /** @type {Map<string, object>} */
  const rooms = new Map();

  function destroyRoomTimer(room) {
    if (room.timerHandle) {
      clearTimeout(room.timerHandle);
      room.timerHandle = null;
    }
    if (room.cleanupHandle) {
      clearTimeout(room.cleanupHandle);
      room.cleanupHandle = null;
    }
  }

  function endRoom(roomId, reason = 'ended') {
    const room = rooms.get(roomId);
    if (!room) return;
    destroyRoomTimer(room);
    io.to(roomId).emit('call-ended', { reason });
    for (const socketId of room.participants.keys()) {
      const s = io.sockets.sockets.get(socketId);
      if (s) {
        s.leave(roomId);
        s.data.roomId = null;
      }
    }
    for (const pending of room.waiting.values()) {
      const s = io.sockets.sockets.get(pending.id);
      if (s) {
        s.emit('call-ended', { reason });
        s.data.waitingRoomId = null;
      }
    }
    rooms.delete(roomId);
  }

  function scheduleRoomEnd(room) {
    if (room.timerHandle) clearTimeout(room.timerHandle);
    if (!room.endsAt) return;
    const msLeft = Math.max(1000, room.endsAt - Date.now());
    room.timerHandle = setTimeout(() => {
      endRoom(room.id, 'expired');
    }, msLeft);
    room.timerHandle.unref?.();
  }

  function serializeParticipant(p) {
    return {
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      isHost: p.isHost,
      joinedAt: p.joinedAt,
      media: p.media,
    };
  }

  function serializeWaiting(room) {
    return Array.from(room.waiting.values()).map((w) => ({
      id: w.id,
      name: w.name,
      avatar: w.avatar,
      requestedAt: w.requestedAt,
    }));
  }

  function emitWaitingList(room) {
    // Only the host should receive waiting-room names/avatars
    if (room.hostSocketId) {
      io.to(room.hostSocketId).emit('waiting-updated', { waiting: serializeWaiting(room) });
    }
  }

  function detachSocket(socket) {
    // Clean up waiting entry if present
    const waitingRoomId = socket.data.waitingRoomId;
    if (waitingRoomId) {
      socket.data.waitingRoomId = null;
      const room = rooms.get(waitingRoomId);
      if (room && room.waiting.delete(socket.id)) {
        emitWaitingList(room);
      }
    }

    const roomId = socket.data.roomId;
    if (!roomId) return;
    socket.leave(roomId);
    socket.data.roomId = null;

    const room = rooms.get(roomId);
    if (!room) return;

    const removed = room.participants.get(socket.id);
    if (!removed) return;
    room.participants.delete(socket.id);

    if (removed.isHost && room.hostSocketId === socket.id) {
      room.hostSocketId = null;
    }

    socket.to(roomId).emit('peer-left', { peerId: socket.id });

    // If room is empty and call has not ended yet, keep briefly so host can resume via /join/:roomId
    if (room.participants.size === 0) {
      if (room.cleanupHandle) clearTimeout(room.cleanupHandle);
      const keepMs = room.started ? 15 * 60 * 1000 : 30 * 60 * 1000;
      room.cleanupHandle = setTimeout(() => {
        const current = rooms.get(roomId);
        if (current && current.participants.size === 0) {
          endRoom(roomId, 'empty');
        }
      }, keepMs);
      room.cleanupHandle.unref?.();
    }
  }

  io.on('connection', (socket) => {
    socket.data.roomId = null;
    socket.data.waitingRoomId = null;

    // Host creates (or re-opens) a room in Lobby or starts the call
    socket.on('host-create-room', (payload = {}, ack) => {
      const roomId = sanitizeRoomId(payload.roomId);
      if (!roomId) {
        ack?.({ ok: false, error: 'Invalid room ID.' });
        return;
      }

      let room = rooms.get(roomId);
      const suppliedToken = typeof payload.hostToken === 'string' && payload.hostToken.trim()
        ? payload.hostToken.trim()
        : null;

      // Always require exact matching hostToken to access or reclaim an existing room
      if (room && (!suppliedToken || room.hostToken !== suppliedToken)) {
        ack?.({ ok: false, error: 'Room already exists. Invalid host token.' });
        return;
      }

      if (!room) {
        const hostToken = suppliedToken || crypto.randomBytes(24).toString('hex');
        const durationMinutes = VALID_DURATIONS.has(Number(payload.durationMinutes))
          ? Number(payload.durationMinutes)
          : 60;

        room = {
          id: roomId,
          hostToken,
          hostName: sanitizeName(payload.name),
          hostAvatar: sanitizeAvatar(payload.avatar),
          hostSocketId: socket.id,
          durationMinutes,
          started: false,
          startedAt: null,
          endsAt: null,
          timerHandle: null,
          cleanupHandle: null,
          participants: new Map(),
          waiting: new Map(),
          approvedTokens: new Set(),
          board: createInitialBoard(),
        };
        rooms.set(roomId, room);
      } else {
        if (room.cleanupHandle) {
          clearTimeout(room.cleanupHandle);
          room.cleanupHandle = null;
        }
        // Remove any stale old host socket entry so host never appears twice
        const oldHostSocketId = room.hostSocketId;
        if (oldHostSocketId && oldHostSocketId !== socket.id) {
          room.participants.delete(oldHostSocketId);
          socket.to(roomId).emit('peer-left', { peerId: oldHostSocketId });
          const oldSocket = io.sockets.sockets.get(oldHostSocketId);
          if (oldSocket) {
            oldSocket.leave(roomId);
            oldSocket.data.roomId = null;
            oldSocket.data.isHost = false;
          }
        }
        room.hostSocketId = socket.id;
        room.hostName = sanitizeName(payload.name || room.hostName);
        if (payload.avatar !== undefined) {
          room.hostAvatar = sanitizeAvatar(payload.avatar);
        }
      }

      const participant = {
        id: socket.id,
        name: room.hostName,
        avatar: room.hostAvatar,
        isHost: true,
        joinedAt: Date.now(),
        media: sanitizeMediaState(payload.media),
      };

      const existingPeers = Array.from(room.participants.values())
        .filter((p) => p.id !== socket.id)
        .map(serializeParticipant);

      room.participants.set(socket.id, participant);
      socket.join(roomId);
      socket.data.roomId = roomId;
      socket.data.isHost = true;

      if (payload.startNow && !room.started) {
        const durationMinutes = VALID_DURATIONS.has(Number(payload.durationMinutes))
          ? Number(payload.durationMinutes)
          : room.durationMinutes;
        room.durationMinutes = durationMinutes;
        room.started = true;
        room.startedAt = Date.now();
        room.endsAt = room.startedAt + durationMinutes * 60 * 1000;
        scheduleRoomEnd(room);
      }

      ack?.({
        ok: true,
        selfId: socket.id,
        roomId: room.id,
        hostToken: room.hostToken,
        started: room.started,
        endsAt: room.endsAt,
        durationMinutes: room.durationMinutes,
        peers: existingPeers,
        waiting: serializeWaiting(room),
        board: room.board,
      });
    });

    socket.on('host-start-call', (payload = {}, ack) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost) {
        ack?.({ ok: false, error: 'Only the host can start the call.' });
        return;
      }

      const durationMinutes = VALID_DURATIONS.has(Number(payload.durationMinutes))
        ? Number(payload.durationMinutes)
        : room.durationMinutes;

      room.durationMinutes = durationMinutes;
      if (!room.started) {
        room.started = true;
        room.startedAt = Date.now();
        room.endsAt = room.startedAt + durationMinutes * 60 * 1000;
        scheduleRoomEnd(room);
      }

      io.to(roomId).emit('call-started', {
        endsAt: room.endsAt,
        durationMinutes: room.durationMinutes,
      });

      ack?.({
        ok: true,
        endsAt: room.endsAt,
        durationMinutes: room.durationMinutes,
      });
    });

    socket.on('host-update-duration', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost || room.started) return;
      const mins = Number(payload.durationMinutes);
      if (VALID_DURATIONS.has(mins)) {
        room.durationMinutes = mins;
      }
    });

    // Guest requests to join a room (enters waiting room until host approves, unless already admitted)
    socket.on('guest-request-join', (payload = {}, ack) => {
      const roomId = sanitizeRoomId(payload.roomId);
      if (!roomId) {
        ack?.({ ok: false, error: 'Invalid room ID.' });
        return;
      }

      const room = rooms.get(roomId);
      if (!room) {
        ack?.({
          ok: false,
          notFound: true,
          error: "We couldn't find that room. Check the Room ID or open the host's invite link.",
        });
        return;
      }

      if (room.participants.size >= maxParticipants) {
        ack?.({ ok: false, error: 'This meeting is currently full.' });
        return;
      }

      const name = sanitizeName(payload.name);
      const avatar = sanitizeAvatar(payload.avatar);

      // If no host is currently in lobby/call and room hasn't started, tell guest to wait
      const guestEntry = {
        id: socket.id,
        name,
        avatar,
        media: sanitizeMediaState(payload.media),
        requestedAt: Date.now(),
      };

      // Add directly if host explicitly disabled waiting (not here) -> wait for host approval
      room.waiting.set(socket.id, guestEntry);
      socket.data.waitingRoomId = roomId;
      emitWaitingList(room);

      ack?.({
        ok: true,
        status: 'waiting',
        roomId: room.id,
        hostName: room.hostName,
        started: room.started,
      });
    });

    socket.on('host-approve-guest', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost) return;

      const guestId = payload.guestId;
      const pending = room.waiting.get(guestId);
      if (!pending) return;

      room.waiting.delete(guestId);
      emitWaitingList(room);

      const guestSocket = io.sockets.sockets.get(guestId);
      if (!guestSocket) return;

      if (room.participants.size >= maxParticipants) {
        guestSocket.emit('join-declined', { reason: 'This meeting is currently full.' });
        guestSocket.data.waitingRoomId = null;
        return;
      }

      if (room.cleanupHandle) {
        clearTimeout(room.cleanupHandle);
        room.cleanupHandle = null;
      }

      const participant = {
        id: guestId,
        name: pending.name,
        avatar: pending.avatar,
        isHost: false,
        joinedAt: Date.now(),
        media: pending.media,
      };

      const existingPeers = Array.from(room.participants.values()).map(serializeParticipant);
      room.participants.set(guestId, participant);
      guestSocket.data.waitingRoomId = null;
      guestSocket.data.roomId = roomId;
      guestSocket.data.isHost = false;
      guestSocket.join(roomId);

      // Notify existing participants of new peer
      guestSocket.to(roomId).emit('peer-joined', {
        peer: serializeParticipant(participant),
      });

      // Notify approved guest with full call state
      guestSocket.emit('join-approved', {
        selfId: guestId,
        roomId: room.id,
        started: room.started,
        endsAt: room.endsAt,
        durationMinutes: room.durationMinutes,
        peers: existingPeers,
        board: room.board,
      });
    });

    socket.on('host-decline-guest', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost) return;

      const guestId = payload.guestId;
      if (!room.waiting.delete(guestId)) return;
      emitWaitingList(room);

      const guestSocket = io.sockets.sockets.get(guestId);
      if (guestSocket) {
        guestSocket.data.waitingRoomId = null;
        guestSocket.emit('join-declined', {
          reason: 'The host declined your request to join.',
        });
      }
    });

    socket.on('host-remove-participant', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost) return;

      const targetId = payload.peerId;
      if (!targetId || targetId === socket.id) return;
      const targetSocket = io.sockets.sockets.get(targetId);
      if (!targetSocket) {
        room.participants.delete(targetId);
        io.to(roomId).emit('peer-left', { peerId: targetId });
        return;
      }

      targetSocket.emit('removed-by-host', {
        reason: 'The host removed you from the call.',
      });
      detachSocket(targetSocket);
    });

    // Direct WebRTC signaling relay (strictly within the same room)
    socket.on('signal', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !room.participants.has(socket.id)) return;
      const { targetId, description, candidate } = payload;
      if (typeof targetId !== 'string' || targetId === socket.id || !room.participants.has(targetId)) {
        return;
      }
      io.to(targetId).emit('signal', {
        fromId: socket.id,
        description: description || undefined,
        candidate: candidate || undefined,
      });
    });

    socket.on('media-state', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      const participant = room?.participants.get(socket.id);
      if (!participant) return;

      participant.media = {
        ...participant.media,
        ...sanitizeMediaState({ ...participant.media, ...payload }),
      };

      socket.to(roomId).emit('peer-media-state', {
        peerId: socket.id,
        media: participant.media,
      });
    });

    // Call mode sync ("Changes for everyone" — HOST ONLY)
    socket.on('call-mode-change', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost || !VALID_MODES.has(payload.mode)) return;
      room.board.mode = payload.mode;
      io.to(roomId).emit('call-mode-changed', { mode: payload.mode, by: socket.id });
    });

    // Annotation board state sync (HOST ONLY)
    socket.on('board-page-change', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost) return;
      const page = Math.max(0, Math.min(4, Number(payload.page) || 0));
      if (payload.kind === 'letterhead') {
        room.board.letterheadPage = page;
      } else {
        room.board.explainPage = page;
      }
      socket.to(roomId).emit('board-page-changed', {
        kind: payload.kind === 'letterhead' ? 'letterhead' : 'explain',
        page,
      });
    });

    socket.on('board-elements-sync', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost || !Array.isArray(payload.elements)) return;
      const kind = payload.kind;
      const elements = payload.elements.slice(0, 600);

      if (kind === 'explain') {
        const page = Math.max(0, Math.min(4, Number(payload.page) || 0));
        room.board.explainPages[page] = elements;
        socket.to(roomId).emit('board-elements-synced', { kind, page, elements });
      } else if (kind === 'letterhead') {
        const page = Math.max(0, Math.min(4, Number(payload.page) || 0));
        room.board.letterheadPages[page] = elements;
        socket.to(roomId).emit('board-elements-synced', { kind, page, elements });
      } else if (kind === 'images' && typeof payload.slideId === 'string') {
        room.board.imageBoardAnnotations[payload.slideId] = elements;
        socket.to(roomId).emit('board-elements-synced', {
          kind,
          slideId: payload.slideId,
          elements,
        });
      }
    });

    socket.on('board-letterhead-image', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost) return;
      const dataUrl = payload.dataUrl === null ? null : sanitizeImageData(payload.dataUrl);
      if (payload.dataUrl !== null && !dataUrl) return;
      room.board.letterheadImage = dataUrl;
      io.to(roomId).emit('board-letterhead-image', { dataUrl });
    });

    socket.on('board-images-update', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost) return;

      if (Array.isArray(payload.slides)) {
        const safeSlides = [];
        for (const s of payload.slides.slice(0, 10)) {
          const dataUrl = sanitizeImageData(s?.dataUrl);
          if (dataUrl && typeof s?.id === 'string') {
            safeSlides.push({
              id: s.id.slice(0, 64),
              name: typeof s.name === 'string' ? s.name.slice(0, 80) : 'Image',
              dataUrl,
            });
          }
        }
        room.board.imageBoardSlides = safeSlides;
      }

      if (typeof payload.index === 'number') {
        const maxIdx = Math.max(0, room.board.imageBoardSlides.length - 1);
        room.board.imageBoardIndex = Math.max(0, Math.min(maxIdx, payload.index));
      }

      io.to(roomId).emit('board-images-updated', {
        slides: room.board.imageBoardSlides,
        index: room.board.imageBoardIndex,
      });
    });

    socket.on('board-images-index', (payload = {}) => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || !socket.data.isHost) return;
      const maxIdx = Math.max(0, room.board.imageBoardSlides.length - 1);
      const index = Math.max(0, Math.min(maxIdx, Number(payload.index) || 0));
      room.board.imageBoardIndex = index;
      socket.to(roomId).emit('board-images-index', { index });
    });

    socket.on('end-call', () => {
      const roomId = socket.data.roomId;
      const room = roomId ? rooms.get(roomId) : null;
      if (!room) return;
      if (socket.data.isHost) {
        endRoom(roomId, 'ended');
      } else {
        detachSocket(socket);
      }
    });

    socket.on('leave-room', () => {
      detachSocket(socket);
    });

    socket.on('disconnect', () => {
      detachSocket(socket);
    });
  });

  return {
    getStats() {
      let activeParticipants = 0;
      for (const room of rooms.values()) {
        activeParticipants += room.participants.size;
      }
      return {
        activeRooms: rooms.size,
        activeParticipants,
      };
    },
    getRoomSummary(rawRoomId, hostToken) {
      const roomId = sanitizeRoomId(rawRoomId);
      if (!roomId) return null;
      const room = rooms.get(roomId);
      if (!room) return null;
      const isHostTokenValid = Boolean(hostToken && room.hostToken === hostToken);
      return {
        roomId: room.id,
        hostName: room.hostName,
        started: room.started,
        endsAt: room.endsAt,
        durationMinutes: room.durationMinutes,
        participantCount: room.participants.size,
        isHost: isHostTokenValid,
      };
    },
  };
}
