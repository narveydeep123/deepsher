import React, { useState, useEffect, useRef } from 'react';
import {
  Copy,
  Check,
  Minus,
  Plus,
  ChevronDown,
  ChevronUp,
  EyeOff,
  Eye,
  Users,
  MoreVertical,
  Mic,
  MicOff,
  Video,
  VideoOff,
  LayoutGrid,
  PenTool,
  FileText,
  Image as ImageIcon,
  MoreHorizontal,
  PhoneOff,
  SlidersHorizontal,
} from 'lucide-react';
import CallTile from './CallTile.jsx';
import AnnotationBoard from './AnnotationBoard.jsx';
import ParticipantsPanel from './ParticipantsPanel.jsx';
import DeviceSettingsModal from './DeviceSettingsModal.jsx';
import ImageLibraryModal from './ImageLibraryModal.jsx';
import EndCallModal from './EndCallModal.jsx';
import { useMediaDevices } from '../hooks/useMediaDevices.js';
import { buildJoinUrl, formatCountdown } from '../lib/roomCode.js';
import { loadLibraryImages, saveLibraryImages } from '../lib/storage.js';

const ZOOM_OPTIONS = [
  { label: '50%', value: 0.5 },
  { label: '75%', value: 0.75 },
  { label: '100%', value: 1 },
  { label: '125%', value: 1.25 },
  { label: '150%', value: 1.5 },
  { label: '200%', value: 2 },
  { label: 'Fit to content', value: 1 },
];

const CALL_MODES = [
  {
    id: 'video',
    title: 'Video only',
    desc: 'Focus on the conversation',
    icon: LayoutGrid,
  },
  {
    id: 'explain',
    title: 'Explain',
    desc: 'Draw and explain across five pages',
    icon: PenTool,
  },
  {
    id: 'letterhead',
    title: 'Letterhead',
    desc: 'Write on your letterhead across five pages',
    icon: FileText,
  },
  {
    id: 'images',
    title: 'Image Board',
    desc: 'Show and annotate images from your library',
    icon: ImageIcon,
  },
];

export default function CallRoomView({
  roomId,
  isHost,
  endsAt,
  durationMinutes = 60,
  turnConfigured = false,
  participants = [],
  waiting = [],
  board,
  audioEnabled,
  videoEnabled,
  hasMic,
  hasCam,
  selectedVideoDeviceId,
  selectedAudioDeviceId,
  selectedSpeakerDeviceId,
  onToggleAudio,
  onToggleVideo,
  onSwitchCamera,
  onSwitchMicrophone,
  onSelectSpeaker,
  onChangeCallMode,
  onBoardPageChange,
  onBoardElementsChange,
  onUploadLetterhead,
  onUpdateImageSlides,
  onImageIndexChange,
  onApproveGuest,
  onDeclineGuest,
  onRemoveParticipant,
  onEndCall,
}) {
  const devices = useMediaDevices();

  const [now, setNow] = useState(Date.now());
  const [copiedId, setCopiedId] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [zoomMenuOpen, setZoomMenuOpen] = useState(false);
  const [toolbarVisible, setToolbarVisible] = useState(true);
  const [participantsOpen, setParticipantsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [imagesOpen, setImagesOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);

  const [libraryImages, setLibraryImages] = useState([]);
  const [pendingInsertImage, setPendingInsertImage] = useState(null);

  const modeMenuRef = useRef(null);
  const moreMenuRef = useRef(null);
  const zoomMenuRef = useRef(null);

  // Load saved image library from IndexedDB
  useEffect(() => {
    loadLibraryImages().then(setLibraryImages);
  }, []);

  // Countdown clock ticker
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Close popovers on outside click
  useEffect(() => {
    const onDown = (e) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target)) {
        setModeMenuOpen(false);
      }
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target)) {
        setMoreMenuOpen(false);
      }
      if (zoomMenuRef.current && !zoomMenuRef.current.contains(e.target)) {
        setZoomMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const mode = board?.mode || 'video';
  const showBoard = mode !== 'video';
  const showZoomAndHide = isHost && (mode === 'explain' || mode === 'letterhead');
  const showImageButton = isHost && (mode === 'explain' || mode === 'images');
  const hasFailedPeer = participants.some((p) => !p.isSelf && p.connectionState === 'failed');

  const msRemaining = endsAt
    ? Math.max(0, endsAt - now)
    : durationMinutes * 60 * 1000;

  const handleCopyJoinLink = async () => {
    try {
      await navigator.clipboard.writeText(buildJoinUrl(roomId));
      setCopiedId(true);
      setMoreMenuOpen(false);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleSaveLibrary = async (nextImages) => {
    setLibraryImages(nextImages);
    await saveLibraryImages(nextImages);
    // Sync slides to Image Board when saving in images mode
    if (mode === 'images') {
      onUpdateImageSlides(nextImages, 0);
    }
  };

  const handleInsertFromLibrary = (imageItem, nextLibrary = null) => {
    const baseList = Array.isArray(nextLibrary) ? nextLibrary : libraryImages;
    if (mode === 'explain') {
      setPendingInsertImage(imageItem);
    } else if (mode === 'images') {
      const idx = baseList.findIndex((i) => i.id === imageItem.id);
      const slides = idx >= 0 ? baseList : [...baseList, imageItem];
      onUpdateImageSlides(slides, idx >= 0 ? idx : slides.length - 1);
    }
  };

  const activeModeObj = CALL_MODES.find((m) => m.id === mode) || CALL_MODES[0];

  const activePageIndex =
    mode === 'letterhead' ? board.letterheadPage || 0 : board.explainPage || 0;
  const activeSlide = board.imageBoardSlides?.[board.imageBoardIndex || 0] || null;
  const activeElements =
    mode === 'explain'
      ? board.explainPages?.[activePageIndex] || []
      : mode === 'letterhead'
        ? board.letterheadPages?.[activePageIndex] || []
        : mode === 'images' && activeSlide
          ? board.imageBoardAnnotations?.[activeSlide.id] || []
          : [];

  return (
    <div className="aurora-bg h-screen w-full flex flex-col text-[#f4f7fb] overflow-hidden">
      {/* Top Call Header */}
      <header className="relative glass-chrome flex items-center justify-between gap-2 px-3 sm:px-4 h-[60px] border-b shrink-0 z-20">
        {/* Left: ROOM ID Copy Button */}
        <button
          type="button"
          onClick={handleCopyJoinLink}
          title="Copy join link"
          className="focus-ring inline-flex items-center gap-2 rounded-[10px] border border-white/[0.1] bg-[#1a1d22] hover:bg-[#232830] px-2.5 sm:px-3 py-1.5 text-[12px] font-medium text-[#cbd5e1] transition shrink-0"
        >
          <span className="hidden sm:inline text-[#9aa3ad]">ROOM ID</span>
          <span className="font-mono font-bold tracking-wider text-white">{roomId}</span>
          {copiedId ? (
            <Check className="h-3.5 w-3.5 text-[#22c55e]" />
          ) : (
            <Copy className="h-3.5 w-3.5 text-[#9aa3ad]" />
          )}
        </button>

        {/* Center: Live Dot + Countdown Timer */}
        <div className="inline-flex items-center gap-2.5 rounded-full bg-white/[0.05] border border-white/[0.1] px-3.5 py-1.5 text-[12.5px] font-semibold tabular-nums shrink-0 shadow-inner">
          <span className="live-pulse h-2 w-2 rounded-full bg-[#22c55e]" />
          <span className="text-white">{formatCountdown(msRemaining)}</span>
        </div>

        {/* Right: Zoom / Hide / + Image / Participants / 3-dot */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {showZoomAndHide && (
            <div className="hidden md:flex items-center gap-1.5">
              <div
                ref={zoomMenuRef}
                className="relative flex items-center rounded-[10px] bg-[#20262f] border border-white/[0.08] px-0.5 py-0.5"
              >
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[#cbd5e1] hover:bg-white/[0.1]"
                  aria-label="Zoom out"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMenuOpen((v) => !v)}
                  className="px-2 text-[12px] font-semibold text-[#f4f6f8] tabular-nums"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2, Number((z + 0.25).toFixed(2))))}
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[#cbd5e1] hover:bg-white/[0.1]"
                  aria-label="Zoom in"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>

                {zoomMenuOpen && (
                  <div className="popover-surface absolute right-0 top-10 z-40 w-36 rounded-[12px] p-1.5 space-y-0.5">
                    {ZOOM_OPTIONS.map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => {
                          setZoom(opt.value);
                          setZoomMenuOpen(false);
                        }}
                        className="w-full rounded-lg px-3 py-1.5 text-left text-[12px] font-medium text-[#f4f6f8] hover:bg-white/[0.1]"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setToolbarVisible((v) => !v)}
                className="focus-ring inline-flex items-center gap-1 rounded-[10px] border border-[#38567c] bg-[#20304a] hover:bg-[#2a3f60] px-2.5 py-1.5 text-[12px] font-semibold text-[#c4deff] transition"
              >
                {toolbarVisible ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    Hide
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    Show
                  </>
                )}
              </button>
            </div>
          )}

          {!isHost && showBoard && (
            <span className="hidden sm:inline-flex items-center rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-[#cbd5e1]">
              View only
            </span>
          )}

          {showImageButton && (
            <button
              type="button"
              onClick={() => setImagesOpen(true)}
              aria-label="Add image"
              title="Add image"
              className="focus-ring inline-flex items-center gap-1 rounded-[10px] bg-[#2563d9] hover:bg-blue-500 px-3 py-1.5 text-[12px] font-semibold text-white transition"
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Image</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setParticipantsOpen(true)}
            title="Participants"
            className="focus-ring relative inline-flex items-center gap-1.5 rounded-[10px] border border-white/[0.1] bg-[#1a1d22] hover:bg-[#232830] px-2.5 py-1.5 text-[12px] font-medium text-[#f4f6f8] transition"
          >
            <Users className="h-4 w-4 text-[#9aa3ad]" />
            <span className="inline-flex h-5 min-w-[18px] items-center justify-center rounded-full bg-[#3b82f6] px-1 text-[10.5px] font-bold text-white tabular-nums">
              {participants.length}
            </span>
            {waiting.length > 0 && (
              <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-2 ring-[#121417]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Audio and camera settings"
            aria-label="Audio and camera settings"
            className="focus-ring flex h-8 w-8 items-center justify-center rounded-[10px] border border-white/[0.1] bg-[#1a1d22] hover:bg-[#232830] text-[#cbd5e1] transition"
          >
            <MoreVertical className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* NAT/TURN Hint Banner when direct P2P fails */}
      {hasFailedPeer && !turnConfigured && (
        <div className="bg-amber-500/15 border-b border-amber-400/25 px-4 py-1.5 text-center text-[11.5px] text-amber-100">
          Direct audio/video connection blocked by network/mobile data. Try same Wi-Fi, or add free TURN credentials in Render Environment Variables (<code className="font-mono">TURN_URL</code>).
        </div>
      )}

      {/* Main Stage */}
      <main className="relative z-10 flex-1 min-h-0 overflow-hidden p-3 sm:p-4">
        {!showBoard ? (
          /* Video Only Mode: centered square tile(s) */
          <div className="h-full w-full flex items-center justify-center">
            {participants.length === 1 ? (
              <CallTile
                stream={participants[0].cameraStream}
                name={participants[0].name}
                avatar={participants[0].avatar}
                isSelf={participants[0].isSelf}
                isHost={participants[0].isHost}
                audioEnabled={participants[0].audioEnabled}
                videoEnabled={participants[0].videoEnabled}
                speakerDeviceId={selectedSpeakerDeviceId}
                connectionState={participants[0].connectionState}
                className="w-full max-w-[440px] aspect-square max-h-full"
              />
            ) : (
              <div
                className={`grid gap-3 w-full h-full max-w-6xl items-center justify-items-center ${
                  participants.length === 2
                    ? 'grid-cols-1 md:grid-cols-2'
                    : participants.length <= 4
                      ? 'grid-cols-2'
                      : 'grid-cols-2 lg:grid-cols-3'
                }`}
              >
                {participants.map((p) => (
                  <CallTile
                    key={p.id}
                    stream={p.cameraStream}
                    name={p.name}
                    avatar={p.avatar}
                    isSelf={p.isSelf}
                    isHost={p.isHost}
                    audioEnabled={p.audioEnabled}
                    videoEnabled={p.videoEnabled}
                    speakerDeviceId={selectedSpeakerDeviceId}
                    connectionState={p.connectionState}
                    className="w-full max-w-[420px] aspect-square max-h-full"
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Board Modes (Explain / Letterhead / Image Board) + Video Rail */
          <div className="h-full w-full flex flex-col lg:flex-row gap-3 min-h-0">
            <div className="flex-1 min-h-0 min-w-0">
              <AnnotationBoard
                mode={mode}
                pageIndex={activePageIndex}
                elements={activeElements}
                letterheadImage={board.letterheadImage}
                imageSlides={board.imageBoardSlides || []}
                imageIndex={board.imageBoardIndex || 0}
                zoom={zoom}
                toolbarVisible={toolbarVisible}
                readOnly={!isHost}
                onPageChange={(page) =>
                  onBoardPageChange(mode === 'letterhead' ? 'letterhead' : 'explain', page)
                }
                onElementsChange={(nextEls) =>
                  onBoardElementsChange({
                    kind: mode,
                    page: activePageIndex,
                    slideId: activeSlide?.id,
                    elements: nextEls,
                  })
                }
                onUploadLetterhead={onUploadLetterhead}
                onImageIndexChange={onImageIndexChange}
                onOpenImageLibrary={() => setImagesOpen(true)}
                pendingInsertImage={pendingInsertImage}
                onConsumedInsertImage={() => setPendingInsertImage(null)}
              />
            </div>

            {/* Participant Rail (bottom strip on mobile, right rail on desktop) */}
            <div className="flex lg:flex-col gap-2.5 shrink-0 h-28 lg:h-full lg:w-[210px] overflow-x-auto lg:overflow-x-hidden lg:overflow-y-auto">
              {participants.map((p) => (
                <CallTile
                  key={p.id}
                  stream={p.cameraStream}
                  name={p.name}
                  avatar={p.avatar}
                  isSelf={p.isSelf}
                  isHost={p.isHost}
                  audioEnabled={p.audioEnabled}
                  videoEnabled={p.videoEnabled}
                  speakerDeviceId={selectedSpeakerDeviceId}
                  connectionState={p.connectionState}
                  compact
                  className="aspect-[4/3] sm:aspect-square h-full lg:h-auto lg:w-full min-w-[136px] shrink-0"
                />
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Bottom Footer Control Bar (5 exact icon-above-label controls) */}
      <footer className="relative glass-chrome flex items-center justify-center gap-2 sm:gap-5 px-3 py-2.5 border-t shrink-0 z-20">
        {/* 1. Mute / Unmute */}
        <FooterButton
          onClick={onToggleAudio}
          icon={audioEnabled ? Mic : MicOff}
          label={audioEnabled ? 'Mute' : 'Unmute'}
          off={!audioEnabled && hasMic}
        />

        {/* 2. Start Video / Stop Video */}
        <FooterButton
          onClick={onToggleVideo}
          icon={videoEnabled ? Video : VideoOff}
          label={videoEnabled ? 'Stop Video' : 'Start Video'}
          off={!videoEnabled && hasCam}
        />

        {/* 3. Call Mode Selector (HOST ONLY) */}
        {isHost && (
          <div ref={modeMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setModeMenuOpen((v) => !v)}
              className="focus-ring flex flex-col items-center justify-center gap-1 rounded-[12px] px-3 sm:px-4 py-1.5 hover:bg-white/[0.06] transition min-w-[74px]"
            >
              <span className="inline-flex items-center gap-1 text-[#f4f6f8]">
                <activeModeObj.icon className="h-5 w-5 text-[#3b82f6]" />
                {modeMenuOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 text-[#9aa3ad]" />
                ) : (
                  <ChevronUp className="h-3.5 w-3.5 text-[#9aa3ad]" />
                )}
              </span>
              <span className="text-[11px] font-medium text-[#cbd5e1] whitespace-nowrap">
                {activeModeObj.title}
              </span>
            </button>

            {modeMenuOpen && (
              <div className="popover-surface absolute bottom-[68px] left-1/2 -translate-x-1/2 z-40 w-[290px] rounded-[16px] p-2">
                <div className="px-3 py-2 border-b border-white/[0.08]">
                  <div className="text-[12.5px] font-semibold text-[#f4f6f8]">Call mode</div>
                  <div className="text-[11px] text-[#9aa3ad]">Changes for everyone</div>
                </div>
                <div className="pt-1.5 space-y-1">
                  {CALL_MODES.map((m) => {
                    const Icon = m.icon;
                    const active = m.id === mode;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          onChangeCallMode(m.id);
                          setModeMenuOpen(false);
                        }}
                        className={`w-full flex items-start gap-3 rounded-[12px] px-3 py-2.5 text-left transition ${
                          active
                            ? 'bg-[#3b82f6]/20 border border-[#3b82f6]/45'
                            : 'hover:bg-white/[0.07] border border-transparent'
                        }`}
                      >
                        <Icon
                          className={`mt-0.5 shrink-0 ${
                            active ? 'text-[#60a5fa]' : 'text-[#9aa3ad]'
                          }`}
                          style={{ width: 18, height: 18 }}
                        />
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold text-[#f4f6f8]">{m.title}</div>
                          <div className="text-[11.5px] text-[#9aa3ad]">{m.desc}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* 4. More Menu */}
        <div ref={moreMenuRef} className="relative">
          <FooterButton
            onClick={() => setMoreMenuOpen((v) => !v)}
            icon={MoreHorizontal}
            label="More"
          />

          {moreMenuOpen && (
            <div className="popover-surface absolute bottom-[68px] right-0 sm:left-1/2 sm:-translate-x-1/2 z-40 w-[210px] rounded-[14px] p-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setSettingsOpen(true);
                }}
                className="w-full flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[13px] font-medium text-[#f4f6f8] hover:bg-white/[0.08] transition"
              >
                <SlidersHorizontal className="h-4 w-4 text-[#9aa3ad]" />
                Audio &amp; camera
              </button>
              <button
                type="button"
                onClick={handleCopyJoinLink}
                className="w-full flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[13px] font-medium text-[#f4f6f8] hover:bg-white/[0.08] transition"
              >
                <Copy className="h-4 w-4 text-[#9aa3ad]" />
                Copy join link
              </button>
            </div>
          )}
        </div>

        {/* 5. End / Leave Call Pill */}
        <button
          type="button"
          onClick={() => setEndConfirmOpen(true)}
          className="focus-ring inline-flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 rounded-full bg-gradient-to-r from-[#ef4444] to-[#dc2626] hover:from-red-500 hover:to-red-600 px-4 sm:px-5 py-2.5 text-[12.5px] font-semibold text-white shadow-lg shadow-red-900/40 transition-all hover:-translate-y-px active:scale-95 ml-1"
        >
          <PhoneOff className="h-4 w-4" />
          <span>{isHost ? 'End' : 'Leave'}</span>
        </button>
      </footer>

      {/* Drawers & Modals */}
      {participantsOpen && (
        <ParticipantsPanel
          participants={participants}
          waiting={waiting}
          isHost={isHost}
          onApprove={onApproveGuest}
          onDecline={onDeclineGuest}
          onRemove={onRemoveParticipant}
          onClose={() => setParticipantsOpen(false)}
        />
      )}

      <DeviceSettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        cameras={devices.cameras}
        microphones={devices.microphones}
        speakers={devices.speakers}
        supportsSpeakerSelection={devices.supportsSpeakerSelection}
        selectedVideoDeviceId={selectedVideoDeviceId}
        selectedAudioDeviceId={selectedAudioDeviceId}
        selectedSpeakerDeviceId={selectedSpeakerDeviceId}
        onSelectCamera={onSwitchCamera}
        onSelectMicrophone={onSwitchMicrophone}
        onSelectSpeaker={onSelectSpeaker}
        onRefreshDevices={devices.refreshDevices}
      />

      {isHost && (
        <ImageLibraryModal
          isOpen={imagesOpen}
          onClose={() => setImagesOpen(false)}
          images={libraryImages}
          onSaveLibrary={handleSaveLibrary}
          onInsertImage={handleInsertFromLibrary}
          insertLabel={mode === 'explain' ? 'Insert on canvas' : 'Show on board'}
        />
      )}

      <EndCallModal
        isOpen={endConfirmOpen}
        isHost={isHost}
        onCancel={() => setEndConfirmOpen(false)}
        onConfirm={() => {
          setEndConfirmOpen(false);
          onEndCall();
        }}
      />
    </div>
  );
}

function FooterButton({ onClick, icon: Icon, label, off = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="focus-ring flex flex-col items-center justify-center gap-1 rounded-[12px] px-3 py-1.5 hover:bg-white/[0.06] transition min-w-[60px]"
    >
      <Icon className={`h-5 w-5 ${off ? 'text-[#ef4444]' : 'text-[#f4f6f8]'}`} />
      <span className="text-[11px] font-medium text-[#cbd5e1] whitespace-nowrap">{label}</span>
    </button>
  );
}
