import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  Users,
  Copy,
  Check,
  AlertTriangle,
} from 'lucide-react';
import Avatar from './Avatar.jsx';
import ParticipantsPanel from './ParticipantsPanel.jsx';
import { useMediaDevices } from '../hooks/useMediaDevices.js';
import { acquireLocalMedia } from '../lib/media.js';
import { buildJoinUrl, buildShortJoinDisplay } from '../lib/roomCode.js';

const DURATIONS = [
  { minutes: 60, label: '1 hour' },
  { minutes: 120, label: '2 hours' },
  { minutes: 180, label: '3 hours' },
];

export default function LobbyView({
  roomId,
  name,
  avatar,
  durationMinutes,
  onDurationChange,
  participants = [],
  waiting = [],
  onApproveGuest,
  onDeclineGuest,
  onStartCall,
  onBack,
  onPreviewStateChange,
}) {
  const [stream, setStream] = useState(null);
  const [hasCam, setHasCam] = useState(false);
  const [hasMic, setHasMic] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [videoDeviceId, setVideoDeviceId] = useState('');
  const [audioDeviceId, setAudioDeviceId] = useState('');
  const [isReady, setIsReady] = useState(false);
  const [warning, setWarning] = useState(null);
  const [copied, setCopied] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const handedOffRef = useRef(false);

  const { cameras, microphones, refreshDevices } = useMediaDevices();

  useEffect(() => {
    let active = true;
    async function setup() {
      setIsReady(false);
      const res = await acquireLocalMedia({
        presetId: 'ultra',
        videoDeviceId,
        audioDeviceId,
        wantVideo: true,
        wantAudio: true,
      });

      if (!active) {
        res.stream.getTracks().forEach((t) => t.stop());
        return;
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
      streamRef.current = res.stream;
      setStream(res.stream);
      setHasCam(res.hasCam);
      setHasMic(res.hasMic);
      setWarning(res.warning);

      const nextAudio = audioEnabled && res.hasMic;
      const nextVideo = videoEnabled && res.hasCam;
      res.stream.getAudioTracks().forEach((t) => {
        t.enabled = nextAudio;
      });
      res.stream.getVideoTracks().forEach((t) => {
        t.enabled = nextVideo;
      });

      onPreviewStateChange?.({
        stream: res.stream,
        audioEnabled: nextAudio,
        videoEnabled: nextVideo,
        hasMic: res.hasMic,
        hasCam: res.hasCam,
      });

      refreshDevices();
      setIsReady(true);
    }

    setup();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoDeviceId, audioDeviceId]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
    }
  }, [stream]);

  useEffect(() => {
    return () => {
      if (!handedOffRef.current && streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const toggleMic = () => {
    const next = !audioEnabled;
    setAudioEnabled(next);
    streamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    onPreviewStateChange?.({
      audioEnabled: next && hasMic,
      videoEnabled: videoEnabled && hasCam,
      hasMic,
      hasCam,
    });
  };

  const toggleCam = () => {
    const next = !videoEnabled;
    setVideoEnabled(next);
    streamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    onPreviewStateChange?.({
      audioEnabled: audioEnabled && hasMic,
      videoEnabled: next && hasCam,
      hasMic,
      hasCam,
    });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(buildJoinUrl(roomId));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleStart = () => {
    if (!isReady) return;
    handedOffRef.current = true;
    onStartCall({
      stream: streamRef.current || new MediaStream(),
      audioEnabled: audioEnabled && hasMic,
      videoEnabled: videoEnabled && hasCam,
      hasMic,
      hasCam,
      videoDeviceId,
      audioDeviceId,
      durationMinutes,
    });
  };

  const totalCount = Math.max(1, participants.length);

  return (
    <div className="aurora-bg min-h-screen w-full text-[#f4f7fb] flex flex-col relative">
      {/* Top-right Participants Trigger */}
      <div className="relative z-10 flex items-center justify-between px-5 py-4">
        <button
          type="button"
          onClick={onBack}
          className="text-[12.5px] font-medium text-[#9aa3ad] hover:text-[#f4f6f8] transition"
        >
          ← deepu sher
        </button>

        <button
          type="button"
          onClick={() => setPanelOpen(true)}
          className="focus-ring relative inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-[#1a1d22] hover:bg-[#232830] px-3.5 py-2 text-[12.5px] font-medium text-[#f4f6f8] transition"
        >
          <Users className="h-4 w-4 text-[#9aa3ad]" />
          <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#3b82f6] px-1.5 text-[11px] font-bold text-white tabular-nums">
            {totalCount}
          </span>
          {waiting.length > 0 && (
            <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[#121417]" />
          )}
        </button>
      </div>

      {/* Centered Lobby Stack */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 pb-6">
        <div className="w-full max-w-[420px] flex flex-col items-center gap-3.5 animate-card-enter">
          {/* Header */}
          <div className="text-center space-y-1.5">
            <div className="text-[12px] font-medium text-[#9aa3ad]">Meeting host</div>
            <h1 className="text-[24px] font-bold tracking-tight text-[#f4f6f8] leading-tight">
              {name}
            </h1>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#38567c] bg-[#1a2a41] px-3.5 py-1 text-[12px] font-medium text-[#c0d9ff]">
              <span>ROOM ID</span>
              <span className="font-mono font-bold tracking-wider text-white">{roomId}</span>
            </div>
          </div>

          {/* Square Video Preview */}
          <div className="relative h-[230px] w-[230px] sm:h-[250px] sm:w-[250px] overflow-hidden rounded-[18px] border border-white/[0.1] bg-[#1a1d22] shadow-xl">
            {hasCam && videoEnabled && stream ? (
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="h-full w-full object-cover video-mirror"
              />
            ) : (
              <div className="h-full w-full flex flex-col items-center justify-center gap-3">
                <Avatar name={name} src={avatar} size={86} />
                <span className="text-[13px] text-[#9aa3ad]">
                  {isReady ? 'Camera is off' : 'Preparing camera…'}
                </span>
              </div>
            )}

            {/* Bottom-center 42x42 FABs */}
            <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 flex items-center gap-3">
              <button
                type="button"
                onClick={toggleMic}
                disabled={!hasMic}
                aria-label={audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
                className={`focus-ring flex h-[42px] w-[42px] items-center justify-center rounded-full border transition active:scale-95 disabled:opacity-45 ${
                  audioEnabled && hasMic
                    ? 'bg-black/55 backdrop-blur-md border-white/20 text-white hover:bg-black/75'
                    : 'bg-[#ef4444] border-[#ef4444] text-white hover:bg-red-500'
                }`}
              >
                {audioEnabled && hasMic ? (
                  <Mic style={{ width: 18, height: 18 }} />
                ) : (
                  <MicOff style={{ width: 18, height: 18 }} />
                )}
              </button>
              <button
                type="button"
                onClick={toggleCam}
                disabled={!hasCam}
                aria-label={videoEnabled ? 'Turn camera off' : 'Turn camera on'}
                className={`focus-ring flex h-[42px] w-[42px] items-center justify-center rounded-full border transition active:scale-95 disabled:opacity-45 ${
                  videoEnabled && hasCam
                    ? 'bg-black/55 backdrop-blur-md border-white/20 text-white hover:bg-black/75'
                    : 'bg-[#ef4444] border-[#ef4444] text-white hover:bg-red-500'
                }`}
              >
                {videoEnabled && hasCam ? (
                  <Video style={{ width: 18, height: 18 }} />
                ) : (
                  <VideoOff style={{ width: 18, height: 18 }} />
                )}
              </button>
            </div>
          </div>

          {warning && (
            <div className="w-full flex items-start gap-2 rounded-[12px] border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-[12px] text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{warning}</span>
            </div>
          )}

          {/* Device & Duration Controls */}
          <div className="w-full app-card p-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11.5px] font-medium text-[#9aa3ad]">Camera</span>
                <select
                  value={videoDeviceId}
                  onChange={(e) => setVideoDeviceId(e.target.value)}
                  className="w-full rounded-[10px] border border-white/[0.1] bg-black/[0.28] px-2.5 py-2 text-[12.5px] text-[#f4f6f8] outline-none focus:border-[#3b82f6]"
                >
                  <option value="" className="bg-[#1a1d22]">
                    Default camera
                  </option>
                  {cameras.map((c) => (
                    <option key={c.deviceId} value={c.deviceId} className="bg-[#1a1d22]">
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[11.5px] font-medium text-[#9aa3ad]">Microphone</span>
                <select
                  value={audioDeviceId}
                  onChange={(e) => setAudioDeviceId(e.target.value)}
                  className="w-full rounded-[10px] border border-white/[0.1] bg-black/[0.28] px-2.5 py-2 text-[12.5px] text-[#f4f6f8] outline-none focus:border-[#3b82f6]"
                >
                  <option value="" className="bg-[#1a1d22]">
                    Default microphone
                  </option>
                  {microphones.map((m) => (
                    <option key={m.deviceId} value={m.deviceId} className="bg-[#1a1d22]">
                      {m.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="space-y-2">
              <div className="text-[12px] font-medium text-[#9aa3ad]">Meeting duration</div>
              <div className="grid grid-cols-3 gap-2">
                {DURATIONS.map((opt) => {
                  const checked = durationMinutes === opt.minutes;
                  return (
                    <button
                      key={opt.minutes}
                      type="button"
                      onClick={() => onDurationChange(opt.minutes)}
                      className={`focus-ring rounded-[10px] border py-2 text-[12.5px] font-semibold transition ${
                        checked
                          ? 'bg-[#1e3d67] border-[#60a5fa] text-white'
                          : 'bg-[#10151c] border-[#394452] text-[#cbd5e1] hover:border-[#4b5b6f]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11.5px] text-[#9aa3ad]">
                The call ends automatically after this time.
              </p>
            </div>
          </div>

          {/* Share Row */}
          <div className="w-full flex items-center justify-between gap-2 rounded-[12px] border border-white/[0.1] bg-[#1a1d22] pl-3.5 pr-2 py-2">
            <span className="truncate font-mono text-[12px] text-[#cbd5e1]">
              {buildShortJoinDisplay(roomId)}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="focus-ring inline-flex items-center gap-1.5 rounded-[9px] border border-white/[0.12] bg-white/[0.06] hover:bg-white/[0.12] px-3 py-1.5 text-[12px] font-semibold text-[#f4f6f8] transition shrink-0"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#22c55e]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy link
                </>
              )}
            </button>
          </div>

          {/* Start Call CTA */}
          <button
            type="button"
            onClick={handleStart}
            aria-disabled={!isReady}
            disabled={!isReady}
            className={`focus-ring w-full rounded-full py-3.5 text-[14.5px] font-semibold transition ${
              isReady
                ? 'btn-primary-modern text-white'
                : 'bg-[#bacbe4]/70 text-[#364660] cursor-not-allowed'
            }`}
          >
            Start Call
          </button>
        </div>
      </main>

      {panelOpen && (
        <ParticipantsPanel
          participants={participants}
          waiting={waiting}
          isHost
          onApprove={onApproveGuest}
          onDecline={onDeclineGuest}
          onClose={() => setPanelOpen(false)}
        />
      )}
    </div>
  );
}
