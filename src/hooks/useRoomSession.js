import { useState, useRef, useCallback, useEffect } from 'react';
import { io } from 'socket.io-client';
import { fetchIceConfig } from '../lib/ice.js';
import { WebRTCMesh } from '../lib/webrtcMesh.js';
import {
  acquireLocalMedia,
  buildVideoConstraints,
  buildAudioConstraints,
  applyContentHint,
} from '../lib/media.js';
import { saveHostSession } from '../lib/storage.js';

const EMPTY_BOARD = {
  mode: 'video',
  explainPage: 0,
  letterheadPage: 0,
  explainPages: [[], [], [], [], []],
  letterheadPages: [[], [], [], [], []],
  letterheadImage: null,
  imageBoardSlides: [],
  imageBoardIndex: 0,
  imageBoardAnnotations: {},
};

/**
 * Persistent room session manager for deepu sher.
 * Keeps Socket.IO + WebRTC mesh alive seamlessly across Host Lobby -> Call Room.
 */
export function useRoomSession({ onCallEnded, onRemoved }) {
  const [selfId, setSelfId] = useState(null);
  const [roomId, setRoomId] = useState(null);
  const [isHost, setIsHost] = useState(false);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [endsAt, setEndsAt] = useState(null);

  const [selfName, setSelfName] = useState('Guest');
  const [selfAvatar, setSelfAvatar] = useState(null);

  const [localStream, setLocalStream] = useState(null);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [hasMic, setHasMic] = useState(false);
  const [hasCam, setHasCam] = useState(false);
  const [selectedVideoDeviceId, setSelectedVideoDeviceId] = useState('');
  const [selectedAudioDeviceId, setSelectedAudioDeviceId] = useState('');
  const [selectedSpeakerDeviceId, setSelectedSpeakerDeviceId] = useState('');

  const [peers, setPeers] = useState([]);
  const [waiting, setWaiting] = useState([]);
  const [board, setBoard] = useState(EMPTY_BOARD);
  const [turnConfigured, setTurnConfigured] = useState(false);
  const [guestWaitState, setGuestWaitState] = useState({ status: null, message: '' });

  const socketRef = useRef(null);
  const meshRef = useRef(null);
  const localStreamRef = useRef(null);
  const peersMapRef = useRef(new Map());
  const isHostRef = useRef(false);

  localStreamRef.current = localStream;
  isHostRef.current = isHost;

  const syncPeers = useCallback(() => {
    setPeers(Array.from(peersMapRef.current.values()));
  }, []);

  const teardown = useCallback((stopMedia = true) => {
    if (meshRef.current) {
      meshRef.current.destroy();
      meshRef.current = null;
    }
    if (socketRef.current) {
      try {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
      } catch {
        // Ignore
      }
      socketRef.current = null;
    }
    if (stopMedia && localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore
        }
      });
      localStreamRef.current = null;
      setLocalStream(null);
    }
    peersMapRef.current.clear();
    setPeers([]);
    setWaiting([]);
    setBoard(EMPTY_BOARD);
    setEndsAt(null);
    setSelfId(null);
    setGuestWaitState({ status: null, message: '' });
  }, []);

  useEffect(() => {
    return () => teardown(true);
  }, [teardown]);

  const attachSocketAndMesh = useCallback(
    async ({ myId, iceConfig, initialPeers = [], initialBoard = EMPTY_BOARD }) => {
      const socket = socketRef.current;
      if (!socket) return;

      setSelfId(myId);
      setBoard({ ...EMPTY_BOARD, ...initialBoard });

      if (meshRef.current) meshRef.current.destroy();

      const mesh = new WebRTCMesh({
        selfId: myId,
        socket,
        iceConfig,
        qualityPreset: 'ultra',
        onPeerStream: (peerId, stream) => {
          const peer = peersMapRef.current.get(peerId);
          if (!peer) return;
          peer.cameraStream = stream;
          peersMapRef.current.set(peerId, { ...peer });
          syncPeers();
        },
        onPeerStreamRemoved: (peerId) => {
          const peer = peersMapRef.current.get(peerId);
          if (!peer) return;
          peer.cameraStream = null;
          peersMapRef.current.set(peerId, { ...peer });
          syncPeers();
        },
        onConnectionState: (peerId, state) => {
          const peer = peersMapRef.current.get(peerId);
          if (!peer) return;
          peer.connectionState = state;
          peersMapRef.current.set(peerId, { ...peer });
          syncPeers();
        },
      });
      meshRef.current = mesh;

      if (localStreamRef.current) {
        mesh.setLocalCameraStream(localStreamRef.current);
      }

      peersMapRef.current.clear();
      for (const p of initialPeers) {
        peersMapRef.current.set(p.id, { ...p, cameraStream: null });
        mesh.getOrCreatePeer(p.id);
      }
      syncPeers();
    },
    [syncPeers]
  );

  const registerCommonListeners = useCallback(
    (socket) => {
      socket.on('waiting-updated', ({ waiting: list }) => {
        setWaiting(Array.isArray(list) ? list : []);
      });

      socket.on('peer-joined', ({ peer }) => {
        if (!peer?.id || peersMapRef.current.has(peer.id)) return;
        peersMapRef.current.set(peer.id, { ...peer, cameraStream: null });
        syncPeers();
      });

      socket.on('peer-left', ({ peerId }) => {
        peersMapRef.current.delete(peerId);
        meshRef.current?.closePeer(peerId);
        syncPeers();
      });

      socket.on('peer-media-state', ({ peerId, media }) => {
        const peer = peersMapRef.current.get(peerId);
        if (!peer) return;
        peer.media = { ...peer.media, ...media };
        peersMapRef.current.set(peerId, { ...peer });
        syncPeers();
      });

      socket.on('signal', (payload) => {
        meshRef.current?.handleSignal(payload);
      });

      socket.on('call-started', ({ endsAt: serverEndsAt, durationMinutes: mins }) => {
        if (serverEndsAt) setEndsAt(serverEndsAt);
        if (mins) setDurationMinutes(mins);
      });

      socket.on('call-mode-changed', ({ mode }) => {
        setBoard((prev) => ({ ...prev, mode }));
      });

      socket.on('board-page-changed', ({ kind, page }) => {
        setBoard((prev) =>
          kind === 'letterhead'
            ? { ...prev, letterheadPage: page }
            : { ...prev, explainPage: page }
        );
      });

      socket.on('board-elements-synced', ({ kind, page, slideId, elements }) => {
        setBoard((prev) => {
          if (kind === 'explain') {
            const pages = [...(prev.explainPages || [[], [], [], [], []])];
            pages[page] = elements;
            return { ...prev, explainPages: pages };
          }
          if (kind === 'letterhead') {
            const pages = [...(prev.letterheadPages || [[], [], [], [], []])];
            pages[page] = elements;
            return { ...prev, letterheadPages: pages };
          }
          if (kind === 'images' && slideId) {
            return {
              ...prev,
              imageBoardAnnotations: {
                ...(prev.imageBoardAnnotations || {}),
                [slideId]: elements,
              },
            };
          }
          return prev;
        });
      });

      socket.on('board-letterhead-image', ({ dataUrl }) => {
        setBoard((prev) => ({ ...prev, letterheadImage: dataUrl }));
      });

      socket.on('board-images-updated', ({ slides, index }) => {
        setBoard((prev) => ({
          ...prev,
          imageBoardSlides: slides || [],
          imageBoardIndex: typeof index === 'number' ? index : prev.imageBoardIndex,
        }));
      });

      socket.on('board-images-index', ({ index }) => {
        setBoard((prev) => ({ ...prev, imageBoardIndex: index }));
      });

      socket.on('call-ended', () => {
        saveHostSession(null);
        teardown(true);
        onCallEnded?.();
      });

      socket.on('removed-by-host', () => {
        teardown(true);
        onRemoved?.();
      });
    },
    [syncPeers, teardown, onCallEnded, onRemoved]
  );

  // Create or resume a host room
  const openHostRoom = useCallback(
    async ({ roomId: rid, name, avatar, hostToken = null, startNow = false, durationMins = 60 }) => {
      teardown(false);
      setRoomId(rid);
      setSelfName(name);
      setSelfAvatar(avatar);
      setIsHost(true);
      setDurationMinutes(durationMins);

      const iceConfig = await fetchIceConfig();
      setTurnConfigured(Boolean(iceConfig.turnConfigured));
      const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });
      socketRef.current = socket;
      registerCommonListeners(socket);

      return new Promise((resolve) => {
        let activeHostToken = hostToken;
        let resolvedOnce = false;
        socket.on('connect', () => {
          socket.emit(
            'host-create-room',
            {
              roomId: rid,
              name,
              avatar,
              hostToken: activeHostToken,
              durationMinutes: durationMins,
              startNow,
              media: { audioEnabled, videoEnabled, hasMic, hasCam },
            },
            async (ack) => {
              if (!ack?.ok) {
                if (!resolvedOnce) {
                  resolvedOnce = true;
                  resolve({ ok: false, error: ack?.error || 'Could not create room.' });
                }
                return;
              }
              activeHostToken = ack.hostToken;
              saveHostSession({ roomId: ack.roomId, hostToken: ack.hostToken });
              setDurationMinutes(ack.durationMinutes || 60);
              setEndsAt(ack.endsAt || null);
              setWaiting(ack.waiting || []);
              await attachSocketAndMesh({
                myId: ack.selfId,
                iceConfig,
                initialPeers: ack.peers || [],
                initialBoard: ack.board || EMPTY_BOARD,
              });
              if (!resolvedOnce) {
                resolvedOnce = true;
                resolve({ ok: true, started: Boolean(ack.started), endsAt: ack.endsAt });
              }
            }
          );
        });
      });
    },
    [teardown, registerCommonListeners, attachSocketAndMesh, audioEnabled, videoEnabled, hasMic, hasCam]
  );

  // Start the call from Lobby
  const startHostCall = useCallback(
    async ({
      stream,
      audioEnabled: ae,
      videoEnabled: ve,
      hasMic: hm,
      hasCam: hc,
      videoDeviceId,
      audioDeviceId,
      durationMinutes: mins,
    }) => {
      localStreamRef.current = stream;
      setLocalStream(stream);
      setAudioEnabled(ae);
      setVideoEnabled(ve);
      setHasMic(hm);
      setHasCam(hc);
      setSelectedVideoDeviceId(videoDeviceId || '');
      setSelectedAudioDeviceId(audioDeviceId || '');
      setDurationMinutes(mins);

      if (meshRef.current && stream) {
        meshRef.current.setLocalCameraStream(stream);
        for (const track of stream.getTracks()) {
          await meshRef.current.replaceCameraTrack(track);
        }
      }

      socketRef.current?.emit('media-state', {
        audioEnabled: ae,
        videoEnabled: ve,
        hasMic: hm,
        hasCam: hc,
      });

      return new Promise((resolve) => {
        socketRef.current?.emit('host-start-call', { durationMinutes: mins }, (ack) => {
          if (ack?.endsAt) setEndsAt(ack.endsAt);
          resolve(ack);
        });
      });
    },
    []
  );

  // Guest asks to join a room
  const requestGuestJoin = useCallback(
    async ({ roomId: rid, name, avatar, onApproved }) => {
      teardown(true);
      setRoomId(rid);
      setSelfName(name);
      setSelfAvatar(avatar);
      setIsHost(false);
      setGuestWaitState({ status: 'waiting', message: 'Waiting for the host to let you in…' });

      const iceConfig = await fetchIceConfig();
      setTurnConfigured(Boolean(iceConfig.turnConfigured));
      const socket = io({ path: '/socket.io', transports: ['websocket', 'polling'] });
      socketRef.current = socket;
      registerCommonListeners(socket);

      socket.on('join-approved', async (data) => {
        const mediaRes = await acquireLocalMedia({
          presetId: 'ultra',
          wantVideo: true,
          wantAudio: true,
        });
        localStreamRef.current = mediaRes.stream;
        setLocalStream(mediaRes.stream);
        setHasCam(mediaRes.hasCam);
        setHasMic(mediaRes.hasMic);
        setAudioEnabled(mediaRes.hasMic);
        setVideoEnabled(mediaRes.hasCam);
        setEndsAt(data.endsAt || null);
        setDurationMinutes(data.durationMinutes || 60);
        setGuestWaitState({ status: null, message: '' });

        await attachSocketAndMesh({
          myId: data.selfId,
          iceConfig,
          initialPeers: data.peers || [],
          initialBoard: data.board || EMPTY_BOARD,
        });

        socket.emit('media-state', {
          audioEnabled: mediaRes.hasMic,
          videoEnabled: mediaRes.hasCam,
          hasMic: mediaRes.hasMic,
          hasCam: mediaRes.hasCam,
        });

        onApproved?.();
      });

      socket.on('join-declined', ({ reason }) => {
        setGuestWaitState({
          status: 'declined',
          message: reason || 'The host declined your request to join.',
        });
      });

      socket.on('connect', () => {
        socket.emit('guest-request-join', { roomId: rid, name, avatar }, (ack) => {
          if (!ack?.ok) {
            setGuestWaitState({
              status: 'error',
              message: ack?.error || 'Could not request access to this room.',
            });
          } else {
            setGuestWaitState({
              status: 'waiting',
              message: `Waiting for ${ack.hostName || 'the host'} to let you in…`,
            });
          }
        });
      });
    },
    [teardown, registerCommonListeners, attachSocketAndMesh]
  );

  // Resume host directly into active call (after refresh on /join/:roomId)
  const resumeHostCall = useCallback(
    async ({ roomId: rid, hostToken, name, avatar, durationMinutes: mins, started }) => {
      const mediaRes = await acquireLocalMedia({
        presetId: 'ultra',
        wantVideo: true,
        wantAudio: true,
      });
      localStreamRef.current = mediaRes.stream;
      setLocalStream(mediaRes.stream);
      setHasCam(mediaRes.hasCam);
      setHasMic(mediaRes.hasMic);
      setAudioEnabled(mediaRes.hasMic);
      setVideoEnabled(mediaRes.hasCam);

      return openHostRoom({
        roomId: rid,
        hostToken,
        name,
        avatar,
        startNow: Boolean(started),
        durationMins: mins || 60,
      });
    },
    [openHostRoom]
  );

  const toggleAudio = useCallback(() => {
    const track = localStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live');
    if (!track) return;
    const next = !track.enabled;
    track.enabled = next;
    setAudioEnabled(next);
    socketRef.current?.emit('media-state', { audioEnabled: next });
  }, []);

  const toggleVideo = useCallback(() => {
    const track = localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live');
    if (!track) return;
    const next = !track.enabled;
    track.enabled = next;
    setVideoEnabled(next);
    socketRef.current?.emit('media-state', { videoEnabled: next });
  }, []);

  const switchCamera = useCallback(
    async (deviceId) => {
      setSelectedVideoDeviceId(deviceId);
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: buildVideoConstraints('ultra', deviceId),
          audio: false,
        });
        const track = s.getVideoTracks()[0];
        if (!track) return;
        applyContentHint(track, 'motion');
        track.enabled = videoEnabled;
        const prev = localStreamRef.current;
        const updated = new MediaStream([...(prev ? prev.getAudioTracks() : []), track]);
        prev?.getVideoTracks().forEach((t) => t.stop());
        localStreamRef.current = updated;
        setLocalStream(updated);
        setHasCam(true);
        await meshRef.current?.replaceCameraTrack(track);
      } catch {
        // Ignore
      }
    },
    [videoEnabled]
  );

  const switchMicrophone = useCallback(
    async (deviceId) => {
      setSelectedAudioDeviceId(deviceId);
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(deviceId),
          video: false,
        });
        const track = s.getAudioTracks()[0];
        if (!track) return;
        track.enabled = audioEnabled;
        const prev = localStreamRef.current;
        const updated = new MediaStream([...(prev ? prev.getVideoTracks() : []), track]);
        prev?.getAudioTracks().forEach((t) => t.stop());
        localStreamRef.current = updated;
        setLocalStream(updated);
        setHasMic(true);
        await meshRef.current?.replaceCameraTrack(track);
      } catch {
        // Ignore
      }
    },
    [audioEnabled]
  );

  const changeDuration = useCallback((mins) => {
    setDurationMinutes(mins);
    socketRef.current?.emit('host-update-duration', { durationMinutes: mins });
  }, []);

      const updatePreviewState = useCallback((state) => {
    setAudioEnabled(Boolean(state.audioEnabled));
    setVideoEnabled(Boolean(state.videoEnabled));
    setHasMic(Boolean(state.hasMic));
    setHasCam(Boolean(state.hasCam));
    if (state.stream) {
      localStreamRef.current = state.stream;
      setLocalStream(state.stream);
      meshRef.current?.setLocalCameraStream(state.stream);
    }
    socketRef.current?.emit('media-state', {
      audioEnabled: Boolean(state.audioEnabled),
      videoEnabled: Boolean(state.videoEnabled),
      hasMic: Boolean(state.hasMic),
      hasCam: Boolean(state.hasCam),
    });
  }, []);

  const changeCallMode = useCallback((mode) => {
    if (!isHostRef.current) return;
    setBoard((prev) => ({ ...prev, mode }));
    socketRef.current?.emit('call-mode-change', { mode });
  }, []);

  const changeBoardPage = useCallback((kind, page) => {
    if (!isHostRef.current) return;
    setBoard((prev) =>
      kind === 'letterhead' ? { ...prev, letterheadPage: page } : { ...prev, explainPage: page }
    );
    socketRef.current?.emit('board-page-change', { kind, page });
  }, []);

  const changeBoardElements = useCallback(({ kind, page, slideId, elements }) => {
    if (!isHostRef.current) return;
    setBoard((prev) => {
      if (kind === 'explain') {
        const pages = [...prev.explainPages];
        pages[page] = elements;
        return { ...prev, explainPages: pages };
      }
      if (kind === 'letterhead') {
        const pages = [...prev.letterheadPages];
        pages[page] = elements;
        return { ...prev, letterheadPages: pages };
      }
      if (kind === 'images' && slideId) {
        return {
          ...prev,
          imageBoardAnnotations: { ...prev.imageBoardAnnotations, [slideId]: elements },
        };
      }
      return prev;
    });
    socketRef.current?.emit('board-elements-sync', { kind, page, slideId, elements });
  }, []);

  const uploadLetterhead = useCallback((dataUrl) => {
    if (!isHostRef.current) return;
    setBoard((prev) => ({ ...prev, letterheadImage: dataUrl }));
    socketRef.current?.emit('board-letterhead-image', { dataUrl });
  }, []);

  const updateImageSlides = useCallback((slides, index = 0) => {
    if (!isHostRef.current) return;
    setBoard((prev) => ({
      ...prev,
      imageBoardSlides: slides,
      imageBoardIndex: index,
    }));
    socketRef.current?.emit('board-images-update', { slides, index });
  }, []);

  const changeImageIndex = useCallback((index) => {
    if (!isHostRef.current) return;
    setBoard((prev) => ({ ...prev, imageBoardIndex: index }));
    socketRef.current?.emit('board-images-index', { index });
  }, []);

  const approveGuest = useCallback((guestId) => {
    socketRef.current?.emit('host-approve-guest', { guestId });
  }, []);

  const declineGuest = useCallback((guestId) => {
    socketRef.current?.emit('host-decline-guest', { guestId });
  }, []);

  const removeParticipant = useCallback((peerId) => {
    socketRef.current?.emit('host-remove-participant', { peerId });
  }, []);

  const endCall = useCallback(() => {
    socketRef.current?.emit('end-call');
    if (isHost) {
      saveHostSession(null);
    }
    teardown(true);
  }, [isHost, teardown]);

  // Unified participant list (self first)
  const allParticipants = [
    {
      id: selfId || 'self',
      name: selfName,
      avatar: selfAvatar,
      isSelf: true,
      isHost,
      cameraStream: localStream,
      audioEnabled,
      videoEnabled,
    },
    ...peers.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      isSelf: false,
      isHost: Boolean(p.isHost),
      cameraStream: p.cameraStream,
      audioEnabled: Boolean(p.media?.audioEnabled),
      videoEnabled: Boolean(p.media?.videoEnabled),
      connectionState: p.connectionState || 'connecting',
    })),
  ];

  return {
    roomId,
    isHost,
    durationMinutes,
    endsAt,
    turnConfigured,
    participants: allParticipants,
    waiting,
    board,
    audioEnabled,
    videoEnabled,
    hasMic,
    hasCam,
    selectedVideoDeviceId,
    selectedAudioDeviceId,
    selectedSpeakerDeviceId,
    guestWaitState,
    openHostRoom,
    startHostCall,
    requestGuestJoin,
    resumeHostCall,
    toggleAudio,
    toggleVideo,
    switchCamera,
    switchMicrophone,
    setSelectedSpeakerDeviceId,
    changeDuration,
    updatePreviewState,
    changeCallMode,
    changeBoardPage,
    changeBoardElements,
    uploadLetterhead,
    updateImageSlides,
    changeImageIndex,
    approveGuest,
    declineGuest,
    removeParticipant,
    endCall,
    teardown,
  };
}
