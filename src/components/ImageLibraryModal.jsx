import React, { useState, useRef, useEffect } from 'react';
import { X, Plus, Trash2, Check, Image as ImageIcon } from 'lucide-react';
import { compressImageFile } from '../lib/storage.js';

const MAX_IMAGES = 10;
const MAX_FILE_BYTES = 50 * 1024 * 1024;

export default function ImageLibraryModal({
  isOpen,
  onClose,
  images = [],
  onSaveLibrary,
  onInsertImage = null,
  insertLabel = 'Show on board',
}) {
  const [draft, setDraft] = useState(images);
  const [selectedId, setSelectedId] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(images);
      setSelectedId(images[0]?.id || null);
      setError('');
    }
  }, [isOpen, images]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleAddFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const remaining = MAX_IMAGES - draft.length;
    if (remaining <= 0) {
      setError(`You can save up to ${MAX_IMAGES} images.`);
      return;
    }

    setBusy(true);
    setError('');
    const next = [...draft];

    for (const file of files.slice(0, remaining)) {
      if (file.size > MAX_FILE_BYTES) {
        setError(`"${file.name}" exceeds 50 MB.`);
        continue;
      }
      try {
        const dataUrl = await compressImageFile(file, 1400, 0.82);
        const item = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name || `Image ${next.length + 1}`,
          dataUrl,
          createdAt: Date.now(),
        };
        next.push(item);
        setSelectedId(item.id);
      } catch {
        setError(`Could not read "${file.name}".`);
      }
    }

    setDraft(next);
    setBusy(false);
  };

  const handleDeleteSelected = () => {
    if (!selectedId) return;
    const next = draft.filter((img) => img.id !== selectedId);
    setDraft(next);
    setSelectedId(next[0]?.id || null);
  };

  const handleSave = () => {
    onSaveLibrary(draft);
    onClose();
  };

  const selectedImage = draft.find((img) => img.id === selectedId) || null;

  return (
    <div
      className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="modal-surface w-full max-w-[680px] max-h-[86vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Images library"
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-white/[0.1] px-5 py-4">
          <div>
            <h2 className="text-[18px] font-bold text-[#f4f6f8]">Images</h2>
            <p className="text-[12.5px] text-[#9aa3ad] mt-0.5">
              {draft.length} of {MAX_IMAGES} saved
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close images"
            className="focus-ring flex h-8 w-8 items-center justify-center rounded-full text-[#9aa3ad] hover:bg-white/[0.08] hover:text-white transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] px-5 py-3 bg-white/[0.02]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy || draft.length >= MAX_IMAGES}
              onClick={() => fileRef.current?.click()}
              className="focus-ring inline-flex items-center gap-1.5 rounded-[10px] bg-[#2563d9] hover:bg-blue-500 px-3.5 py-2 text-[12.5px] font-semibold text-white transition disabled:opacity-45"
            >
              <Plus className="h-4 w-4" />
              {busy ? 'Adding…' : 'Add Images'}
            </button>
            <button
              type="button"
              disabled={!selectedImage}
              onClick={handleDeleteSelected}
              className="focus-ring inline-flex items-center gap-1.5 rounded-[10px] border border-white/[0.12] bg-white/[0.04] hover:bg-rose-500/20 hover:border-rose-400/40 px-3 py-2 text-[12.5px] font-medium text-[#f4f6f8] transition disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
            {onInsertImage && selectedImage && (
              <button
                type="button"
                onClick={() => {
                  onSaveLibrary(draft);
                  onInsertImage(selectedImage, draft);
                  onClose();
                }}
                className="focus-ring inline-flex items-center gap-1.5 rounded-[10px] border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-2 text-[12.5px] font-semibold text-emerald-200 transition"
              >
                {insertLabel}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handleSave}
            className="focus-ring inline-flex items-center gap-1.5 rounded-[10px] bg-[#3b82f6] hover:bg-blue-500 px-4 py-2 text-[12.5px] font-semibold text-white transition"
          >
            <Check className="h-3.5 w-3.5" />
            Save
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/heif,image/*"
            multiple
            onChange={handleAddFiles}
            className="hidden"
          />
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 min-h-[240px]">
          {error && (
            <div className="mb-3 rounded-[10px] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-[#fda4a4]">
              {error}
            </div>
          )}

          {draft.length === 0 ? (
            <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-center gap-2.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.05] border border-white/[0.08]">
                <ImageIcon className="h-6 w-6 text-[#9aa3ad]" />
              </div>
              <div className="text-[14px] font-semibold text-[#f4f6f8]">
                Your image library is empty
              </div>
              <p className="text-[12.5px] text-[#9aa3ad]">
                Add up to {MAX_IMAGES} images from your device.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {draft.map((img) => {
                const selected = img.id === selectedId;
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setSelectedId(img.id)}
                    className={`group relative aspect-square overflow-hidden rounded-[12px] border transition ${
                      selected
                        ? 'border-[#3b82f6] ring-2 ring-[#3b82f6]/50'
                        : 'border-white/[0.1] hover:border-white/30'
                    }`}
                  >
                    <img
                      src={img.dataUrl}
                      alt={img.name}
                      className="h-full w-full object-cover bg-[#0e1116]"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-2 py-1.5 text-left">
                      <span className="block truncate text-[10.5px] font-medium text-white">
                        {img.name}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-white/[0.08] px-5 py-3 text-[11.5px] text-[#9aa3ad]">
          PNG, JPEG, WebP or HEIF · Originals up to 50 MB
        </div>
      </div>
    </div>
  );
}
