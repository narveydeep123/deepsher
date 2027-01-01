import React, { useState, useEffect, useCallback } from 'react';
import HomeView from './components/HomeView.jsx';
import LobbyView from './components/LobbyView.jsx';
import JoinGateView from './components/JoinGateView.jsx';
import CallRoomView from './components/CallRoomView.jsx';
import { useRoomSession } from './hooks/useRoomSession.js';
import { parseRoomInput } from './lib/roomCode.js';
import { loadHostSession } from './lib/storage.js';

function readInitialRoute() {
  const path = window.location.pathname || '/';
  const match = path.match(/^\/(?:join|room)\/([A-Za-z0-9-]+)\/?$/i);
  if (match) {
    const code = parseRoomInput(match[1]);
    if (code) return { view: 'join', roomId: code };
  }
  if (/^\/host\/?$/i.test(path)) {
    const saved = loadHostSession();
    if (saved?.roomId) {
      window.history.replaceState({}, '', `/join/${saved.roomId}`);
      return { view: 'join', roomId: saved.roomId };
    }
    window.history.replaceState({}, '', '/');
  }
  return { view: 'home', roomId: null };
}

export default function App() {
  const [route, setRoute] = useState(() => readInitialRoute());
  const [hostDraft, setHostDraft] = useState(null); // { roomId, name, avatar }
  const [guestDraft, setGuestDraft] = useState(null); // { roomId, name, avatar, autoRequest }

  const navigate = useCallback((path, nextRoute) => {
    if (window.location.pathname !== path) {
      window.history.pushState({}, '', path);
    }
    setRoute(nextRoute);
  }, []);

  const handleResetHome = useCallback(() => {
    setHostDraft(null);
    setGuestDraft(null);
    navigate('/', { view: 'home', roomId: null });
  }, [navigate]);

  const session = useRoomSession({
    onCallEnded: handleResetHome,
    onRemoved: handleResetHome,
  });

  useEffect(() => {
    const onPop = () => {
      const next = readInitialRoute();
      if (next.view === 'home') {
        session.teardown(true);
        setHostDraft(null);
        setGuestDraft(null);
      }
      setRoute(next);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleStartHost = useCallback(
    async ({ roomId, name, avatar }) => {
      setHostDraft({ roomId, name, avatar });
      navigate('/host', { view: 'lobby', roomId });
      await session.openHostRoom({ roomId, name, avatar, startNow: false, durationMins: 60 });
    },
    [navigate, session]
  );

  const handleHostStartCall = useCallback(
    async (config) => {
      await session.startHostCall(config);
      setRoute({ view: 'call', roomId: hostDraft?.roomId || session.roomId });
    },
    [session, hostDraft]
  );

  const handleJoinFromHome = useCallback(
    ({ roomId, name, avatar }) => {
      setGuestDraft({ roomId, name, avatar, autoRequest: true });
      navigate(`/join/${roomId}`, { view: 'join', roomId });
      session.requestGuestJoin({
        roomId,
        name,
        avatar,
        onApproved: () => {
          setRoute({ view: 'call', roomId });
        },
      });
    },
    [navigate, session]
  );

  const handleGuestSubmitFromGate = useCallback(
    ({ roomId, name, avatar }) => {
      setGuestDraft({ roomId, name, avatar, autoRequest: true });
      session.requestGuestJoin({
        roomId,
        name,
        avatar,
        onApproved: () => {
          setRoute({ view: 'call', roomId });
        },
      });
    },
    [session]
  );

  const handleResumeHost = useCallback(
    async (info) => {
      setHostDraft({ roomId: info.roomId, name: info.name, avatar: info.avatar });
      const res = await session.resumeHostCall(info);
      if (res?.ok) {
        if (info.started) {
          navigate('/host', { view: 'call', roomId: info.roomId });
        } else {
          navigate('/host', { view: 'lobby', roomId: info.roomId });
        }
      }
    },
    [navigate, session]
  );

  const handleEndCall = useCallback(() => {
    session.endCall();
    handleResetHome();
  }, [session, handleResetHome]);

  if (route.view === 'lobby' && hostDraft) {
    return (
      <LobbyView
        roomId={hostDraft.roomId}
        name={hostDraft.name}
        avatar={hostDraft.avatar}
        durationMinutes={session.durationMinutes}
        onDurationChange={session.changeDuration}
        participants={session.participants}
        waiting={session.waiting}
        onApproveGuest={session.approveGuest}
        onDeclineGuest={session.declineGuest}
        onStartCall={handleHostStartCall}
        onBack={() => {
          session.endCall();
          handleResetHome();
        }}
        onPreviewStateChange={session.updatePreviewState}
      />
    );
  }

  if (route.view === 'join' && route.roomId) {
    return (
      <JoinGateView
        roomId={route.roomId}
        initialName={guestDraft?.name || ''}
        initialAvatar={guestDraft?.avatar || null}
        autoRequest={Boolean(guestDraft?.autoRequest)}
        waitingStatus={session.guestWaitState.status}
        waitingMessage={session.guestWaitState.message}
        onResumeHost={handleResumeHost}
        onSubmitGuest={handleGuestSubmitFromGate}
        onGoHome={() => {
          session.teardown(true);
          handleResetHome();
        }}
      />
    );
  }

  if (route.view === 'call' && route.roomId) {
    return (
      <CallRoomView
        roomId={route.roomId}
        isHost={session.isHost}
        endsAt={session.endsAt}
        durationMinutes={session.durationMinutes}
        turnConfigured={session.turnConfigured}
        participants={session.participants}
        waiting={session.waiting}
        board={session.board}
        audioEnabled={session.audioEnabled}
        videoEnabled={session.videoEnabled}
        hasMic={session.hasMic}
        hasCam={session.hasCam}
        selectedVideoDeviceId={session.selectedVideoDeviceId}
        selectedAudioDeviceId={session.selectedAudioDeviceId}
        selectedSpeakerDeviceId={session.selectedSpeakerDeviceId}
        onToggleAudio={session.toggleAudio}
        onToggleVideo={session.toggleVideo}
        onSwitchCamera={session.switchCamera}
        onSwitchMicrophone={session.switchMicrophone}
        onSelectSpeaker={session.setSelectedSpeakerDeviceId}
        onChangeCallMode={session.changeCallMode}
        onBoardPageChange={session.changeBoardPage}
        onBoardElementsChange={session.changeBoardElements}
        onUploadLetterhead={session.uploadLetterhead}
        onUpdateImageSlides={session.updateImageSlides}
        onImageIndexChange={session.changeImageIndex}
        onApproveGuest={session.approveGuest}
        onDeclineGuest={session.declineGuest}
        onRemoveParticipant={session.removeParticipant}
        onEndCall={handleEndCall}
      />
    );
  }

  return (
    <HomeView
      onStartHost={handleStartHost}
      onJoinGuest={handleJoinFromHome}
    />
  );
}
