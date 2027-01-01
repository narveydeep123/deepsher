import React, { useEffect, useRef } from 'react';
import { Mic, MicOff } from 'lucide-react';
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
  compact = false,
  className = '',
}) {
  const videoRef = useRef(null);
  const { isSpeaking } = useAudioLevel(stream, audioEnabled);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream || null;
    }
    if (stream && !isSelf && speakerDeviceId) {
      applyAudioSink(el, speakerDeviceId);
    }
  }, [stream, isSelf, speakerDeviceId]);

  const hasLiveVideo =
    Boolean(stream) &&
    videoEnabled &&
    stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled);

  const isActiveBorder = isSpeaking && audioEnabled;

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
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#1a1d22]">
          <Avatar name={name} src={avatar} size={compact ? 54 : 96} />
        </div>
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
