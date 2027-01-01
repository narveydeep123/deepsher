import React, { useState, useRef } from 'react';
import { Video, ArrowRight, Sparkles, PenTool, FileText, Image as ImageIcon } from 'lucide-react';
import Avatar from './Avatar.jsx';
import ProfileCropModal from './ProfileCropModal.jsx';
import {
  generateRoomCode,
  parseRoomInput,
  validateDisplayName,
} from '../lib/roomCode.js';
import {
  loadSavedName,
  saveName,
  loadSavedAvatar,
  saveAvatar,
} from '../lib/storage.js';

const MAX_PHOTO_BYTES = 50 * 1024 * 1024; // 50 MB

export default function HomeView({ onStartHost, onJoinGuest }) {
  const [tab, setTab] = useState('start'); // 'start' | 'join'
  const [name, setName] = useState(() => loadSavedName());
  const [avatar, setAvatar] = useState(() => loadSavedAvatar());
  const [roomInput, setRoomInput] = useState('');
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [cropSrc, setCropSrc] = useState(null);

  const fileInputRef = useRef(null);

  const handlePickPhoto = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file.');
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError('Image must be 50 MB or smaller.');
      return;
    }

    setError('');
    const reader = new FileReader();
    reader.onload = () => setCropSrc(reader.result);
    reader.readAsDataURL(file);
  };

  const handleSaveCroppedPhoto = (dataUrl) => {
    setAvatar(dataUrl);
    saveAvatar(dataUrl);
    setCropSrc(null);
    setError('');
  };

  const handleRemovePhoto = () => {
    setAvatar(null);
    saveAvatar(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const nameCheck = validateDisplayName(name);
    if (!nameCheck.ok) {
      setError(nameCheck.error);
      return;
    }

    if (tab === 'start') {
      if (!avatar) {
        setError('Add a profile photo before hosting a call.');
        return;
      }
      saveName(nameCheck.value);
      const roomId = generateRoomCode();
      onStartHost({
        roomId,
        name: nameCheck.value,
        avatar,
      });
      return;
    }

    // Join room tab
    const code = parseRoomInput(roomInput);
    if (!code) {
      setError("We couldn't find that room. Check the Room ID or open the host's invite link.");
      return;
    }

    setChecking(true);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`, {
        cache: 'no-store',
      });
      if (!res.ok) {
        setError("We couldn't find that room. Check the Room ID or open the host's invite link.");
        setChecking(false);
        return;
      }
      saveName(nameCheck.value);
      setChecking(false);
      onJoinGuest({
        roomId: code,
        name: nameCheck.value,
        avatar,
      });
    } catch {
      setError("We couldn't reach the server. Please try again.");
      setChecking(false);
    }
  };

  return (
    <div className="aurora-bg min-h-screen w-full flex flex-col items-center justify-center text-[#f4f7fb] px-4 py-10">
      <div className="relative z-10 w-full max-w-[420px] flex flex-col items-center gap-5">
        {/* Floating Brand Badge */}
        <div className="animate-float-slow flex items-center gap-2.5 rounded-full border border-white/[0.1] bg-white/[0.05] backdrop-blur-xl px-4 py-1.5 shadow-lg">
          <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-blue-500 to-indigo-500 shadow-md shadow-blue-500/30">
            <Video className="h-3.5 w-3.5 text-white" strokeWidth={2.4} />
          </span>
          <span className="text-[13px] font-bold tracking-tight text-white">deepu sher</span>
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
        </div>

        {/* Main Glass Card */}
        <form
          onSubmit={handleSubmit}
          className="app-card w-full px-6 pt-6 pb-6 space-y-5 animate-card-enter"
        >
          {/* Header */}
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-blue-400">
              <Sparkles className="h-3 w-3" />
              deepu sher
            </div>
            <h1 className="text-[24px] font-bold tracking-tight text-white leading-tight">
              Join with your name
            </h1>
            <p className="text-[13px] text-[#98a4b5]">
              No account needed. Enter a name and continue.
            </p>
          </div>

          {/* Animated Sliding Pill Segmented Tabs */}
          <div
            className="relative grid grid-cols-2 rounded-[14px] p-1 bg-black/30 border border-white/[0.08]"
            role="tablist"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 w-[calc(50%-4px)] rounded-[10px] bg-gradient-to-r from-white/[0.14] to-white/[0.08] border border-white/[0.12] shadow-sm transition-transform duration-300 ease-out"
              style={{
                transform: tab === 'start' ? 'translateX(4px)' : 'translateX(calc(100% + 4px))',
              }}
            />
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'start'}
              onClick={() => {
                setTab('start');
                setError('');
              }}
              className={`relative z-10 focus-ring rounded-[10px] py-2 text-[13px] font-semibold transition-colors ${
                tab === 'start' ? 'text-white' : 'text-[#98a4b5] hover:text-white'
              }`}
            >
              Start call
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'join'}
              onClick={() => {
                setTab('join');
                setError('');
              }}
              className={`relative z-10 focus-ring rounded-[10px] py-2 text-[13px] font-semibold transition-colors ${
                tab === 'join' ? 'text-white' : 'text-[#98a4b5] hover:text-white'
              }`}
            >
              Join room
            </button>
          </div>

          {/* Your Name */}
          <div className="space-y-1.5">
            <label htmlFor="home-name" className="block text-[12px] font-medium text-[#cbd5e1]">
              Your name
            </label>
            <input
              id="home-name"
              type="text"
              maxLength={40}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError('');
              }}
              placeholder="e.g. Deependra"
              autoComplete="name"
              className="w-full rounded-[12px] border border-white/[0.1] bg-black/[0.32] px-3.5 py-2.5 text-[14px] text-white placeholder:text-[#6f7b8e] outline-none transition-all duration-200 focus:border-blue-400/80 focus:bg-black/45 focus:ring-4 focus:ring-blue-500/15"
            />
          </div>

          {/* Room ID (Join room tab only) */}
          {tab === 'join' && (
            <div className="space-y-1.5 animate-fade-in">
              <label htmlFor="home-room" className="block text-[12px] font-medium text-[#cbd5e1]">
                Room ID
              </label>
              <input
                id="home-room"
                type="text"
                maxLength={8}
                value={roomInput}
                onChange={(e) => {
                  setRoomInput(e.target.value.toUpperCase());
                  if (error) setError('');
                }}
                placeholder="ABC123"
                className="w-full rounded-[12px] border border-white/[0.1] bg-black/[0.32] px-3.5 py-2.5 font-mono text-[14px] tracking-widest uppercase text-white placeholder:text-[#6f7b8e] outline-none transition-all duration-200 focus:border-blue-400/80 focus:bg-black/45 focus:ring-4 focus:ring-blue-500/15"
              />
            </div>
          )}

          {/* Profile Photo Row */}
          <div className="flex items-center gap-3.5 rounded-[14px] border border-white/[0.07] bg-white/[0.025] p-3">
            <div className="transition-transform duration-200 hover:scale-105">
              <Avatar
                name={name}
                src={avatar}
                size={52}
                rounded={avatar ? 'square' : 'full'}
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[13px] font-semibold text-white">Profile photo</span>
                <span className="text-[11px] text-[#98a4b5]">
                  {tab === 'start' ? '(required)' : '(optional)'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="focus-ring rounded-[10px] border border-blue-400/50 bg-blue-500/15 hover:bg-blue-500/25 px-3 py-1.5 text-[12px] font-semibold text-blue-100 transition-all hover:-translate-y-px active:scale-[0.97]"
                >
                  {avatar ? 'Change image' : 'Select image'}
                </button>
                {avatar && (
                  <button
                    type="button"
                    onClick={handleRemovePhoto}
                    className="text-[11.5px] text-[#98a4b5] hover:text-white underline underline-offset-2 transition"
                  >
                    Remove photo
                  </button>
                )}
              </div>
              <div className="text-[11px] text-[#7f8ca0]">
                {avatar ? 'Saved on this device' : 'Photos up to 50 MB'}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePickPhoto}
                className="hidden"
              />
            </div>
          </div>

          {/* Inline Validation Alert */}
          {error && (
            <p
              className="animate-fade-in rounded-[10px] border border-rose-400/30 bg-rose-500/10 px-3 py-2 text-[12px] font-medium text-rose-200 leading-snug"
              role="alert"
            >
              {error}
            </p>
          )}

          {/* Shimmer Primary CTA */}
          <button
            type="submit"
            disabled={checking}
            className="focus-ring btn-primary-modern group w-full inline-flex items-center justify-center gap-2 rounded-full py-3.5 text-[14px] font-semibold text-white disabled:opacity-60"
          >
            <span>{checking ? 'Checking room…' : 'Continue'}</span>
            {!checking && (
              <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
            )}
          </button>
        </form>

        {/* Subtle Feature Pills */}
        <div className="flex flex-wrap items-center justify-center gap-2 animate-fade-in">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[11px] font-medium text-[#98a4b5]">
            <PenTool className="h-3 w-3 text-blue-400" />
            5-Page Board
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[11px] font-medium text-[#98a4b5]">
            <FileText className="h-3 w-3 text-indigo-400" />
            Letterhead
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[11px] font-medium text-[#98a4b5]">
            <ImageIcon className="h-3 w-3 text-cyan-400" />
            Image Library
          </span>
        </div>
      </div>

      <ProfileCropModal
        imageSrc={cropSrc}
        onCancel={() => setCropSrc(null)}
        onSave={handleSaveCroppedPhoto}
      />
    </div>
  );
}
