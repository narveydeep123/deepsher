import React, { useState, useEffect, useRef } from 'react';
import { Loader2, Clock, AlertCircle } from 'lucide-react';
import Avatar from './Avatar.jsx';
import ProfileCropModal from './ProfileCropModal.jsx';
import {
  loadSavedName,
  saveName,
  loadSavedAvatar,
  saveAvatar,
  loadHostSession,
} from '../lib/storage.js';
import { formatCountdown, validateDisplayName } from '../lib/roomCode.js';

export default function JoinGateView({
  roomId,
  initialName = '',
  initialAvatar = null,
  autoRequest = false,
  waitingStatus = null, // null | 'waiting' | 'declined' | 'error'
  waitingMessage = '',
  onResumeHost,
  onSubmitGuest,
  onGoHome,
}) {
  const [checking, setChecking] = useState(!autoRequest);
  const [roomInfo, setRoomInfo] = useState(null);
  const [notFound, setNotFound] = useState(false);

  const [name, setName] = useState(() => initialName || loadSavedName());
  const [avatar, setAvatar] = useState(() => initialAvatar || loadSavedAvatar());
  const [error, setError] = useState('');
  const [cropSrc, setCropSrc] = useState(null);
  const [now, setNow] = useState(Date.now());
  const fileRef = useRef(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (autoRequest) return;
    let active = true;

    async function checkRoom() {
      setChecking(true);
      setNotFound(false);
      const savedHost = loadHostSession();
      const hostToken = savedHost?.roomId === roomId ? savedHost.hostToken : '';
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(roomId)}${hostToken ? `?hostToken=${encodeURIComponent(hostToken)}` : ''}`,
          { cache: 'no-store' }
        );
        if (!active) return;
        if (!res.ok) {
          setNotFound(true);
          setChecking(false);
          return;
        }
        const data = await res.json();
        setRoomInfo({ ...data, hostToken: data.isHost ? hostToken : null });
        setChecking(false);
      } catch {
        if (!active) return;
        setNotFound(true);
        setChecking(false);
      }
    }

    checkRoom();
    return () => {
      active = false;
    };
  }, [roomId, autoRequest]);

  // Waiting / Declined states after guest submits join request
  if (waitingStatus === 'waiting') {
    return (
      <div className="aurora-bg min-h-screen w-full flex items-center justify-center text-[#f4f7fb] px-4">
        <div className="relative z-10 app-card w-full max-w-[400px] p-7 text-center space-y-4 animate-card-enter">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#3b82f6]/15 border border-[#3b82f6]/35">
            <Loader2 className="h-6 w-6 text-[#3b82f6] animate-spin" />
          </div>
          <div className="text-[12px] font-medium text-[#9aa3ad]">
            deepu sher · <span className="font-mono text-[#f4f6f8]">{roomId}</span>
          </div>
          <h1 className="text-[20px] font-bold">Asking to join…</h1>
          <p className="text-[13px] text-[#9aa3ad]">
            {waitingMessage || 'Waiting for the host to let you into the room.'}
          </p>
          <button
            type="button"
            onClick={onGoHome}
            className="focus-ring mt-2 rounded-full border border-white/15 px-5 py-2 text-[13px] font-semibold text-[#f4f6f8] hover:bg-white/[0.06] transition"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (waitingStatus === 'declined' || waitingStatus === 'error') {
    return (
      <div className="aurora-bg min-h-screen w-full flex items-center justify-center text-[#f4f7fb] px-4">
        <div className="relative z-10 app-card w-full max-w-[400px] p-7 text-center space-y-4 animate-card-enter">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/15 border border-rose-500/30">
            <AlertCircle className="h-6 w-6 text-[#ef4444]" />
          </div>
          <h1 className="text-[20px] font-bold">
            {waitingStatus === 'declined' ? 'Entry declined' : 'Unable to join'}
          </h1>
          <p className="text-[13px] text-[#9aa3ad]">
            {waitingMessage || 'Could not enter this meeting room.'}
          </p>
          <button
            type="button"
            onClick={onGoHome}
            className="focus-ring rounded-full bg-[#3b82f6] hover:bg-blue-500 px-6 py-2.5 text-[13px] font-semibold text-white transition"
          >
            Back to home
          </button>
        </div>
      </div>
    );
  }

  if (checking) {
    return (
      <div className="aurora-bg min-h-screen w-full flex items-center justify-center text-[#f4f7fb] px-4">
        <div className="relative z-10 app-card w-full max-w-[400px] p-7 text-center space-y-4">
          <div className="text-[12.5px] font-medium text-[#9aa3ad]">
            deepu sher · <span className="font-mono text-[#f4f6f8]">{roomId}</span>
          </div>
          {name && (
            <h1 className="text-[20px] font-bold">Welcome back, {name}</h1>
          )}
          <div className="flex items-center justify-center gap-2.5 text-[13.5px] text-[#9aa3ad] pt-1">
            <Loader2 className="animate-spin text-[#3b82f6]" style={{ width: 18, height: 18 }} />
            <span>Checking meeting…</span>
          </div>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="aurora-bg min-h-screen w-full flex items-center justify-center text-[#f4f7fb] px-4">
        <div className="relative z-10 app-card w-full max-w-[400px] p-7 text-center space-y-4 animate-card-enter">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/15 border border-rose-500/30">
            <AlertCircle className="h-6 w-6 text-[#ef4444]" />
          </div>
          <div className="text-[12px] font-medium text-[#9aa3ad]">
            deepu sher · <span className="font-mono text-[#f4f6f8]">{roomId}</span>
          </div>
          <h1 className="text-[20px] font-bold">Room not found</h1>
          <p className="text-[13px] text-[#9aa3ad]">
            We couldn&apos;t find that room. Check the Room ID or open the host&apos;s invite link.
          </p>
          <button
            type="button"
            onClick={onGoHome}
            className="focus-ring rounded-full bg-[#3b82f6] hover:bg-blue-500 px-6 py-2.5 text-[13px] font-semibold text-white transition"
          >
            Back to home
          </button>
        </div>
      </div>
    );
  }

  // Resume as Host view
  if (roomInfo?.isHost) {
    const msLeft = roomInfo.endsAt ? Math.max(0, roomInfo.endsAt - now) : roomInfo.durationMinutes * 60 * 1000;
    return (
      <div className="aurora-bg min-h-screen w-full flex items-center justify-center text-[#f4f7fb] px-4">
        <div className="relative z-10 app-card w-full max-w-[400px] p-6 space-y-5 text-center animate-card-enter">
          <div className="space-y-1">
            <div className="text-[12.5px] font-medium text-[#9aa3ad]">
              deepu sher · <span className="font-mono text-[#f4f6f8]">{roomId}</span>
            </div>
            <h1 className="text-[22px] font-bold">Resume as host</h1>
            <p className="text-[13px] text-[#9aa3ad]">
              Welcome back, {roomInfo.hostName || name || 'Host'}.
            </p>
          </div>

          <div className="rounded-[14px] border border-[#3b82f6]/35 bg-[#3b82f6]/[0.09] px-4 py-3.5 flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-[13px] text-[#c0d9ff]">
              <Clock className="h-4 w-4 text-[#3b82f6]" />
              Time remaining
            </span>
            <span className="font-mono text-[16px] font-bold text-white tabular-nums">
              {formatCountdown(msLeft)}
            </span>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() =>
                onResumeHost({
                  roomId,
                  hostToken: roomInfo.hostToken,
                  name: roomInfo.hostName || name || 'Host',
                  avatar,
                  started: roomInfo.started,
                  endsAt: roomInfo.endsAt,
                  durationMinutes: roomInfo.durationMinutes,
                })
              }
              className="focus-ring btn-primary-modern w-full rounded-full py-3 text-[14px] font-semibold text-white"
            >
              Resume as host
            </button>
            <button
              type="button"
              onClick={onGoHome}
              className="focus-ring w-full rounded-full border border-white/15 py-2.5 text-[13px] font-medium text-[#9aa3ad] hover:text-white hover:bg-white/[0.06] transition"
            >
              Back to home
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Guest arriving directly via /join/:roomId
  const handlePickPhoto = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => setCropSrc(reader.result);
    reader.readAsDataURL(file);
  };

  const handleGuestSubmit = (e) => {
    e.preventDefault();
    const check = validateDisplayName(name);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    saveName(check.value);
    onSubmitGuest({
      roomId,
      name: check.value,
      avatar,
    });
  };

  return (
    <div className="aurora-bg min-h-screen w-full flex items-center justify-center text-[#f4f7fb] px-4">
      <form
        onSubmit={handleGuestSubmit}
        className="relative z-10 app-card w-full max-w-[400px] p-6 space-y-4 animate-card-enter"
      >
        <div className="space-y-1">
          <div className="text-[12.5px] font-medium text-[#9aa3ad]">
            deepu sher · <span className="font-mono text-[#f4f6f8]">{roomId}</span>
          </div>
          <h1 className="text-[22px] font-bold">Join meeting</h1>
          <p className="text-[13px] text-[#9aa3ad]">
            Hosted by <span className="text-[#f4f6f8] font-medium">{roomInfo?.hostName || 'Host'}</span>
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="guest-name" className="block text-[12.5px] font-medium text-[#9aa3ad]">
            Your name
          </label>
          <input
            id="guest-name"
            type="text"
            maxLength={40}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (error) setError('');
            }}
            placeholder="e.g. Deependra"
            className="w-full rounded-[11px] border border-white/[0.1] bg-black/[0.28] px-3.5 py-2.5 text-[14px] text-[#f4f6f8] placeholder:text-[#6f7883] outline-none focus:border-[#3b82f6] focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <div className="flex items-center gap-3.5">
          <Avatar name={name} src={avatar} size={48} rounded={avatar ? 'square' : 'full'} />
          <div className="space-y-1">
            <div className="text-[13px] font-semibold">Profile photo</div>
            <div className="text-[11.5px] text-[#9aa3ad]">(optional)</div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="focus-ring rounded-[10px] border border-[#3b82f6]/60 bg-[#1a2a41]/50 hover:bg-[#1a2a41] px-3 py-1.5 text-[12px] font-medium text-[#f4f6f8] transition"
            >
              {avatar ? 'Change image' : 'Select image'}
            </button>
            <input ref={fileRef} type="file" accept="image/*" onChange={handlePickPhoto} className="hidden" />
          </div>
        </div>

        {error && <p className="text-[12.5px] font-medium text-[#fda4a4]">{error}</p>}

        <button
          type="submit"
          className="focus-ring btn-primary-modern w-full rounded-full py-3 text-[14px] font-semibold text-white"
        >
          Ask to join
        </button>
      </form>

      <ProfileCropModal
        imageSrc={cropSrc}
        onCancel={() => setCropSrc(null)}
        onSave={(url) => {
          setAvatar(url);
          saveAvatar(url);
          setCropSrc(null);
        }}
      />
    </div>
  );
}
