import React, { useEffect } from 'react';
import { X, RefreshCw } from 'lucide-react';

export default function DeviceSettingsModal({
  isOpen,
  onClose,
  cameras = [],
  microphones = [],
  speakers = [],
  supportsSpeakerSelection = false,
  selectedVideoDeviceId = '',
  selectedAudioDeviceId = '',
  selectedSpeakerDeviceId = '',
  onSelectCamera,
  onSelectMicrophone,
  onSelectSpeaker,
  onRefreshDevices,
}) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="modal-surface w-full max-w-[440px] p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Audio and camera settings"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9aa3ad]">
              Call settings
            </div>
            <h2 className="text-[20px] font-bold text-[#f4f6f8] mt-0.5">Audio &amp; camera</h2>
            <p className="text-[12.5px] text-[#9aa3ad] mt-0.5">
              Change your devices while staying in the call.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="focus-ring flex h-8 w-8 items-center justify-center rounded-full text-[#9aa3ad] hover:bg-white/[0.08] hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-[#cbd5e1]">Microphone (Input)</span>
            <select
              value={selectedAudioDeviceId}
              onChange={(e) => onSelectMicrophone(e.target.value)}
              className="w-full rounded-[11px] border border-white/[0.1] bg-black/[0.3] px-3 py-2.5 text-[13px] text-[#f4f6f8] outline-none focus:border-[#3b82f6]"
            >
              <option value="" className="bg-[#1a1f27]">
                Default microphone
              </option>
              {microphones.map((m) => (
                <option key={m.deviceId} value={m.deviceId} className="bg-[#1a1f27]">
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-[#cbd5e1]">
              Speaker / Bluetooth (Output)
            </span>
            <select
              value={selectedSpeakerDeviceId}
              disabled={!supportsSpeakerSelection}
              onChange={(e) => onSelectSpeaker(e.target.value)}
              className="w-full rounded-[11px] border border-white/[0.1] bg-black/[0.3] px-3 py-2.5 text-[13px] text-[#f4f6f8] outline-none focus:border-[#3b82f6] disabled:opacity-50"
            >
              <option value="" className="bg-[#1a1f27]">
                {supportsSpeakerSelection ? 'Default speaker' : 'Controlled by system settings'}
              </option>
              {speakers.map((s) => (
                <option key={s.deviceId} value={s.deviceId} className="bg-[#1a1f27]">
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[12.5px] font-medium text-[#cbd5e1]">Camera</span>
            <select
              value={selectedVideoDeviceId}
              onChange={(e) => onSelectCamera(e.target.value)}
              className="w-full rounded-[11px] border border-white/[0.1] bg-black/[0.3] px-3 py-2.5 text-[13px] text-[#f4f6f8] outline-none focus:border-[#3b82f6]"
            >
              <option value="" className="bg-[#1a1f27]">
                Default camera
              </option>
              {cameras.map((c) => (
                <option key={c.deviceId} value={c.deviceId} className="bg-[#1a1f27]">
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <p className="text-[12px] text-[#9aa3ad]">Changes apply immediately.</p>

        <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={onRefreshDevices}
            className="focus-ring inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] px-3.5 py-2 text-[12.5px] font-medium text-[#f4f6f8] hover:bg-white/[0.07] transition"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh devices
          </button>
          <button
            type="button"
            onClick={onClose}
            className="focus-ring rounded-full bg-[#3b82f6] hover:bg-blue-500 px-5 py-2 text-[13px] font-semibold text-white transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
