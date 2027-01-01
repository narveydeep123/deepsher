import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2 } from 'lucide-react';
import Avatar from './Avatar.jsx';
import { useAudioLevel } from '../hooks/useAudioLevel.js';
import { applyAudioSink } from '../lib/media.js';

export default function CallTile({
  stream = null,
  name = 'Guest',
  avatar = null,
  isSelf = false,
  isHost = false,
  audioEnabled = false,
  videoEnabled = false,
  speakerDeviceId = '',
  connectionState = 'connected',
  compact = false,
  className = '',
}) {
  const videoRef = useRef(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [trackRevision, setTrackRevision] = useState(0);

  const { isSpeaking } = useAudioLevel(stream, audioEnabled);

  // Attach stream to <video> and explicitly play (handles mobile autoplay restrictions)
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return undefined;

    el.srcObject = stream || null;

    const bump = () => setTrackRevision((v) => v + 1);

    if (stream) {
      if (!isSelf && speakerDeviceId) {
        applyAudioSink(el, speakerDeviceId);
      }

      const playMedia = () => {
        const p = el.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            setAudioBlocked(false);
          }).catch(() => {
            // Browser blocked autoplay with audio — show one-tap unlock pill
            if (!isSelf) {
              setAudioBlocked(true);
            }
          });
        }
      };

      playMedia();

      const onAddTrack = (ev) => {
        bump();
        playMedia();
        if (ev.track) {
          ev.track.addEventListener('unmute', bump);
          ev.track.addEventListener('mute', bump);
          ev.track.addEventListener('ended', bump);
        }
      };

      const onRemoveTrack = () => bump();

      stream.addEventListener('addtrack', onAddTrack);
      stream.addEventListener('removetrack', onRemoveTrack);

      const tracks = stream.getTracks();
      tracks.forEach((t) => {
        t.addEventListener('unmute', bump);
        t.addEventListener('mute', bump);
        t.addEventListener('ended', bump);
      });

      return () => {
        stream.removeEventListener('addtrack', onAddTrack);
        stream.removeEventListener('removetrack', onRemoveTrack);
        tracks.forEach((t) => {
          t.removeEventListener('unmute', bump);
          t.removeEventListener('mute', bump);
          t.removeEventListener('ended', bump);
        });
      };
    }

    return undefined;
  }, [stream, isSelf, speakerDeviceId]);

  const handleUnlockAudio = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = false;
    el.play()
      .then(() => setAudioBlocked(false))
      .catch(() => {});
  };

  // For remote peers, show video whenever a live video track exists (even if signaling state lags slightly)
  const liveVideoTrack = stream
    ? stream.getVideoTracks().find((t) => t.readyState === 'live')
    : null;
  const hasLiveVideo = isSelf
    ? Boolean(liveVideoTrack && videoEnabled && liveVideoTrack.enabled)
    : Boolean(liveVideoTrack && liveVideoTrack.enabled && (videoEnabled || !liveVideoTrack.muted));

  // Keep trackRevision referenced so React re-evaluates track state changes
  void trackRevision;

  const isActiveBorder = isSpeaking && audioEnabled;

  const showConnBadge =
    !isSelf &&
    !hasLiveVideo &&
    (connectionState === 'connecting' ||
      connectionState === 'new' ||
      connectionState === 'disconnected' ||
      connectionState === 'failed');

  return (
    <div
      className={`relative overflow-hidden rounded-[20px] bg-[#161b24] border transition-all duration-200 ${
        isActiveBorder
          ? 'border-[#22c55e] animate-speaking-glow scale-[1.01]'
          : 'border-white/[0.11] shadow-xl hover:border-white/[0.2]'
      } ${className}`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={isSelf}
        className={`h-full w-full object-cover ${isSelf ? 'video-mirror' : ''} ${
          hasLiveVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />

      {!hasLiveVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#1a1d22]">
          <Avatar name={name} src={avatar} size={compact ? 52 : 96} />
          {showConnBadge && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-medium ${
                connectionState === 'failed'
                  ? 'bg-rose-500/20 text-rose-200 border border-rose-400/30'
                  : 'bg-blue-500/15 text-blue-200 border border-blue-400/25 animate-pulse'
              }`}
            >
              {connectionState === 'failed'
                ? 'Connection blocked'
                : connectionState === 'disconnected'
                  ? 'Reconnecting…'
                  : 'Connecting…'}
            </span>
          )}
        </div>
      )}

      {/* One-tap Audio Unlock Pill if browser blocks autoplay */}
      {!isSelf && audioBlocked && (
        <button
          type="button"
          onClick={handleUnlockAudio}
          className="focus-ring absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-amber-500/90 hover:bg-amber-400 px-3 py-1.5 text-[11px] font-bold text-slate-950 shadow-lg transition animate-bounce"
        >
          <Volume2 className="h-3.5 w-3.5" />
          Tap for audio
        </button>
      )}

      {/* Frosted bottom-left video chip */}
      <div className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 max-w-[calc(100%-24px)] rounded-full bg-black/55 backdrop-blur-xl border border-white/15 px-3 py-1 text-[12px] font-medium text-[#f4f7fb] shadow-lg">
        {audioEnabled ? (
          isSpeaking ? (
            <span className="inline-flex items-end gap-[2px] h-3.5 shrink-0" aria-label="Speaking">
              <span className="eq-bar" />
              <span className="eq-bar" />
              <span className="eq-bar" />
            </span>
          ) : (
            <Mic className="h-3.5 w-3.5 text-[#22c55e] shrink-0" />
          )
        ) : (
          <MicOff className="h-3.5 w-3.5 text-[#ef4444] shrink-0" />
        )}
        <span className="truncate">
          {name}
          {isHost ? ' (Host)' : isSelf ? ' (You)' : ''}
        </span>
      </div>
    </div>
  );
}
