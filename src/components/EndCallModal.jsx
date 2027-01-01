import React, { useEffect } from 'react';

export default function EndCallModal({ isOpen, isHost, onCancel, onConfirm }) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="modal-surface w-full max-w-[380px] p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="End call confirmation"
      >
        <div className="space-y-2">
          <h2 className="text-[18px] font-bold text-[#f4f6f8] leading-snug">
            {isHost ? 'Are you sure you want to end the call?' : 'Leave this call?'}
          </h2>
          <p className="text-[13px] text-[#9aa3ad]">
            {isHost
              ? 'Leaving will end the call for everyone.'
              : 'You can rejoin using the invite link while the call is active.'}
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="focus-ring rounded-full border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] px-5 py-2 text-[13px] font-semibold text-[#f4f6f8] transition"
          >
            No
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="focus-ring rounded-full bg-[#dc2626] hover:bg-red-500 px-5 py-2 text-[13px] font-semibold text-white transition"
          >
            Yes
          </button>
        </div>
      </div>
    </div>
  );
}
