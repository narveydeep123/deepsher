import React, { useState, useRef, useEffect } from 'react';
import { X } from 'lucide-react';

const FRAME_SIZE = 280;
const EXPORT_SIZE = 256;

export default function ProfileCropModal({ imageSrc, onCancel, onSave }) {
  const [natural, setNatural] = useState({ width: 1, height: 1, loaded: false });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const imgRef = useRef(null);

  useEffect(() => {
    if (!imageSrc) return;
    const img = new Image();
    img.onload = () => {
      setNatural({ width: img.naturalWidth || 1, height: img.naturalHeight || 1, loaded: true });
      setZoom(1);
      setOffset({ x: 0, y: 0 });
    };
    img.src = imageSrc;
  }, [imageSrc]);

  if (!imageSrc) return null;

  const baseScale = Math.max(FRAME_SIZE / natural.width, FRAME_SIZE / natural.height);
  const displayWidth = natural.width * baseScale * zoom;
  const displayHeight = natural.height * baseScale * zoom;
  const maxOffsetX = Math.max(0, (displayWidth - FRAME_SIZE) / 2);
  const maxOffsetY = Math.max(0, (displayHeight - FRAME_SIZE) / 2);

  const clampOffset = (x, y, z = zoom) => {
    const dw = natural.width * baseScale * z;
    const dh = natural.height * baseScale * z;
    const mx = Math.max(0, (dw - FRAME_SIZE) / 2);
    const my = Math.max(0, (dh - FRAME_SIZE) / 2);
    return {
      x: Math.max(-mx, Math.min(mx, x)),
      y: Math.max(-my, Math.min(my, y)),
    };
  };

  const handlePointerDown = (e) => {
    e.preventDefault();
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleZoomChange = (val) => {
    const z = Math.max(1, Math.min(4, Number(val)));
    setZoom(z);
    setOffset((prev) => clampOffset(prev.x, prev.y, z));
  };

  const handleSave = () => {
    const img = imgRef.current;
    if (!img || !natural.loaded) return;
    const canvas = document.createElement('canvas');
    canvas.width = EXPORT_SIZE;
    canvas.height = EXPORT_SIZE;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0a0c0f';
    ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);

    const ratio = EXPORT_SIZE / FRAME_SIZE;
    const drawW = displayWidth * ratio;
    const drawH = displayHeight * ratio;
    const clamped = clampOffset(offset.x, offset.y);
    const dx = (EXPORT_SIZE - drawW) / 2 + clamped.x * ratio;
    const dy = (EXPORT_SIZE - drawH) / 2 + clamped.y * ratio;
    ctx.drawImage(img, dx, dy, drawW, drawH);

    onSave(canvas.toDataURL('image/jpeg', 0.86));
  };

  const clampedX = Math.max(-maxOffsetX, Math.min(maxOffsetX, offset.x));
  const clampedY = Math.max(-maxOffsetY, Math.min(maxOffsetY, offset.y));

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onCancel}
    >
      <div
        className="modal-surface w-full max-w-[380px] p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Adjust profile photo"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-semibold text-[#f4f6f8]">Adjust profile photo</h2>
            <p className="text-[12.5px] text-[#9aa3ad] mt-0.5">
              Drag to reposition and use the slider to zoom.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="focus-ring flex h-8 w-8 items-center justify-center rounded-full text-[#9aa3ad] hover:bg-white/[0.08] hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Square Crop Frame */}
        <div className="flex justify-center">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ width: FRAME_SIZE, height: FRAME_SIZE }}
            className="relative overflow-hidden rounded-xl bg-[#0c0e12] border border-white/15 cursor-grab active:cursor-grabbing select-none touch-none"
          >
            <img
              ref={imgRef}
              src={imageSrc}
              alt="Crop preview"
              draggable={false}
              style={{
                width: displayWidth,
                height: displayHeight,
                transform: `translate(calc(-50% + ${clampedX}px), calc(-50% + ${clampedY}px))`,
              }}
              className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
            />
            <div className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/25 rounded-xl" />
          </div>
        </div>

        {/* Zoom Slider */}
        <label className="block space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#9aa3ad]">
            <span>Zoom</span>
            <span className="tabular-nums text-[#f4f6f8]">{Math.round(zoom * 100)}%</span>
          </div>
          <input
            type="range"
            min="1"
            max="4"
            step="0.01"
            value={zoom}
            onChange={(e) => handleZoomChange(e.target.value)}
            className="w-full accent-[#3b82f6] cursor-pointer"
          />
        </label>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="focus-ring rounded-full border border-white/15 bg-transparent px-4 py-2 text-xs font-semibold text-[#f4f6f8] hover:bg-white/[0.06] transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="focus-ring rounded-full bg-[#3b82f6] px-5 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition"
          >
            Save photo
          </button>
        </div>
      </div>
    </div>
  );
}
