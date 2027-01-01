import React from 'react';
import { X, Check, UserX, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import Avatar from './Avatar.jsx';

export default function ParticipantsPanel({
  participants = [],
  waiting = [],
  isHost = false,
  onApprove,
  onDecline,
  onRemove,
  onClose,
}) {
  return (
    <aside
      className="animate-drawer-in fixed right-0 top-0 bottom-0 z-40 w-full max-w-[340px] flex flex-col bg-[#141923]/95 backdrop-blur-2xl border-l border-white/[0.1] shadow-2xl"
      aria-label="Participants"
    >
      {/* Header */}
      <div className="flex items-start justify-between border-b border-white/[0.1] px-5 py-4">
        <div>
          <h2 className="text-[16px] font-semibold text-[#f4f6f8]">Participants</h2>
          <p className="text-[12.5px] text-[#9aa3ad]">
            {participants.length} in call
            {waiting.length > 0 ? ` · ${waiting.length} waiting` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close participants"
          className="focus-ring flex h-8 w-8 items-center justify-center rounded-full text-[#9aa3ad] hover:bg-white/[0.08] hover:text-white transition"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {/* Waiting Room Approvals (Host Only) */}
        {isHost && waiting.length > 0 && (
          <section className="space-y-2.5">
            <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
              Waiting to join ({waiting.length})
            </div>
            <div className="space-y-2">
              {waiting.map((guest) => (
                <div
                  key={guest.id}
                  className="flex items-center justify-between gap-2.5 rounded-[14px] border border-amber-400/25 bg-amber-500/[0.07] px-3 py-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={guest.name} src={guest.avatar} size={36} />
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-[#f4f6f8]">
                        {guest.name}
                      </div>
                      <div className="text-[11px] text-[#9aa3ad]">Wants to join</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDecline?.(guest.id)}
                      title="Decline"
                      className="focus-ring flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] text-[#fda4a4] hover:bg-rose-500/20 transition"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onApprove?.(guest.id)}
                      title="Allow"
                      className="focus-ring inline-flex items-center gap-1 rounded-full bg-[#3b82f6] hover:bg-blue-500 px-3 py-1.5 text-[11.5px] font-semibold text-white transition"
                    >
                      <Check className="h-3 w-3" />
                      Allow
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Active Participants */}
        <section className="space-y-2">
          <div className="px-1 text-[11px] font-semibold uppercase tracking-wider text-[#9aa3ad]">
            In this call
          </div>
          <div className="space-y-1.5">
            {participants.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2.5 rounded-[12px] px-2.5 py-2 hover:bg-white/[0.04] transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={p.name} src={p.avatar} size={38} />
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-semibold text-[#f4f6f8]">
                      {p.name}
                      {p.isSelf ? ' (You)' : ''}
                    </div>
                    <div className="text-[11.5px] text-[#9aa3ad]">
                      {p.isHost ? 'Host' : 'Participant'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {p.audioEnabled ? (
                    <Mic className="h-3.5 w-3.5 text-[#22c55e]" title="Mic on" />
                  ) : (
                    <MicOff className="h-3.5 w-3.5 text-[#ef4444]" title="Muted" />
                  )}
                  {p.videoEnabled ? (
                    <Video className="h-3.5 w-3.5 text-[#f4f6f8]/75" title="Camera on" />
                  ) : (
                    <VideoOff className="h-3.5 w-3.5 text-[#9aa3ad]/60" title="Camera off" />
                  )}
                  {isHost && !p.isSelf && onRemove && (
                    <button
                      type="button"
                      onClick={() => onRemove(p.id)}
                      title={`Remove ${p.name}`}
                      className="focus-ring ml-1 flex h-7 w-7 items-center justify-center rounded-full text-[#9aa3ad] hover:bg-rose-500/20 hover:text-[#fda4a4] transition"
                    >
                      <UserX className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </aside>
  );
}
