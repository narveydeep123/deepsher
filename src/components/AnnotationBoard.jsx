import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Undo2,
  Redo2,
  ChevronLeft,
  ChevronRight,
  Trash2,
  PenTool,
  Download,
  MousePointer2,
  Hand,
  Eraser,
  ArrowUpRight,
  Type,
  Square,
  StickyNote,
  Image as ImageIcon,
  FileUp,
  Plus,
} from 'lucide-react';
import { compressImageFile } from '../lib/storage.js';

const COLOR_SWATCHES = [
  '#111827',
  '#ef4444',
  '#2563eb',
  '#16a34a',
  '#eab308',
  '#9333ea',
  '#f97316',
];

const STROKE_WIDTHS = [2, 4, 8];

function makeId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Interactive 5-page annotation board supporting:
 * - Explain mode (white 5-page canvas)
 * - Letterhead mode (#f1f5f9 stage + centered A4 portrait upload card + 5-page overlay)
 * - Image Board mode (#121820 dark stage + slide stepper + annotation overlay)
 */
export default function AnnotationBoard({
  mode, // 'explain' | 'letterhead' | 'images'
  pageIndex = 0,
  elements = [],
  letterheadImage = null,
  imageSlides = [],
  imageIndex = 0,
  zoom = 1,
  toolbarVisible = true,
  readOnly = false,
  onPageChange,
  onElementsChange,
  onUploadLetterhead,
  onImageIndexChange,
  onOpenImageLibrary,
  pendingInsertImage = null,
  onConsumedInsertImage,
}) {
  const [drawOpen, setDrawOpen] = useState(false);
  const [tool, setTool] = useState('pen'); // select | hand | pen | eraser | arrow | text | rect | note
  const [color, setColor] = useState('#111827');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [history, setHistory] = useState({ past: [], future: [] });
  const [activeElement, setActiveElement] = useState(null);
  const [dragState, setDragState] = useState(null);

  const stageRef = useRef(null);
  const svgRef = useRef(null);
  const letterheadInputRef = useRef(null);
  const inlineImageInputRef = useRef(null);
  const elementsRef = useRef(elements);
  elementsRef.current = elements;

  // Reset history when switching mode or page/slide
  const boardKey =
    mode === 'images' ? `images-${imageSlides[imageIndex]?.id || 'none'}` : `${mode}-${pageIndex}`;

  useEffect(() => {
    setHistory({ past: [], future: [] });
    setActiveElement(null);
    setDragState(null);
    setPan({ x: 0, y: 0 });
  }, [boardKey]);

  // Insert an image chosen from the library into Explain canvas
  useEffect(() => {
    if (!pendingInsertImage || mode !== 'explain') return;
    const el = {
      id: makeId(),
      type: 'image',
      x: 180,
      y: 120,
      w: 360,
      h: 260,
      src: pendingInsertImage.dataUrl,
    };
    commitElements([...elementsRef.current, el]);
    onConsumedInsertImage?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingInsertImage, mode]);

  const commitElements = useCallback(
    (nextElements) => {
      setHistory((prev) => ({
        past: [...prev.past.slice(-25), elementsRef.current],
        future: [],
      }));
      onElementsChange(nextElements);
    },
    [onElementsChange]
  );

  const handleUndo = () => {
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      onElementsChange(previous);
      return {
        past: prev.past.slice(0, -1),
        future: [elementsRef.current, ...prev.future.slice(0, 25)],
      };
    });
  };

  const handleRedo = () => {
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      onElementsChange(next);
      return {
        past: [...prev.past.slice(-25), elementsRef.current],
        future: prev.future.slice(1),
      };
    });
  };

  const handleEraseAll = () => {
    if (elements.length === 0) return;
    commitElements([]);
  };

  // Board logical coordinate dimensions
  const isLetterhead = mode === 'letterhead';
  const logicalW = isLetterhead ? 794 : 1120;
  const logicalH = isLetterhead ? 1123 : 680;

  const getBoardPoint = (e) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * logicalW;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * logicalH;
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  };

  const handlePointerDown = (e) => {
    if (readOnly || !drawOpen) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = getBoardPoint(e);

    if (tool === 'hand') {
      setDragState({ type: 'pan', startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (tool === 'eraser') {
      // Snapshot before erasing so Undo restores cleanly
      const before = elementsRef.current;
      const next = before.filter((el) => !hitTest(el, pt));
      setDragState({ type: 'erasing', before, working: next, changed: next.length !== before.length });
      if (next.length !== before.length) {
        setActiveElement(null);
      }
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (tool === 'text') {
      const value = window.prompt('Enter text:');
      if (value && value.trim()) {
        commitElements([
          ...elements,
          { id: makeId(), type: 'text', x: pt.x, y: pt.y, text: value.trim(), color, size: 22 },
        ]);
      }
      return;
    }

    if (tool === 'note') {
      const value = window.prompt('Sticky note text:');
      if (value && value.trim()) {
        commitElements([
          ...elements,
          { id: makeId(), type: 'note', x: pt.x - 80, y: pt.y - 40, w: 180, h: 120, text: value.trim() },
        ]);
      }
      return;
    }

    if (tool === 'select') {
      const target = [...elements].reverse().find((el) => hitTest(el, pt));
      if (target) {
        setDragState({
          type: 'move',
          id: target.id,
          startPt: pt,
          origEl: target,
          before: elementsRef.current,
          working: elementsRef.current,
          changed: false,
        });
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      return;
    }

    if (tool === 'pen') {
      const el = { id: makeId(), type: 'pen', points: [pt], color, width: strokeWidth };
      setActiveElement(el);
      setDragState({ type: 'draw' });
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (tool === 'arrow') {
      const el = { id: makeId(), type: 'arrow', x1: pt.x, y1: pt.y, x2: pt.x, y2: pt.y, color, width: strokeWidth };
      setActiveElement(el);
      setDragState({ type: 'draw' });
      e.currentTarget.setPointerCapture?.(e.pointerId);
      return;
    }

    if (tool === 'rect') {
      const el = { id: makeId(), type: 'rect', x: pt.x, y: pt.y, w: 0, h: 0, color, width: strokeWidth };
      setActiveElement(el);
      setDragState({ type: 'draw', startPt: pt });
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
  };

  const handlePointerMove = (e) => {
    if (!dragState) return;
    if (dragState.type === 'pan') {
      setPan({
        x: dragState.origX + (e.clientX - dragState.startX),
        y: dragState.origY + (e.clientY - dragState.startY),
      });
      return;
    }

    const pt = getBoardPoint(e);

    if (dragState.type === 'erasing') {
      const current = dragState.working || elementsRef.current;
      const next = current.filter((el) => !hitTest(el, pt));
      if (next.length !== current.length) {
        setDragState((prev) => (prev ? { ...prev, working: next, changed: true } : null));
      }
      return;
    }

    if (dragState.type === 'move') {
      const dx = pt.x - dragState.startPt.x;
      const dy = pt.y - dragState.startPt.y;
      const moved = shiftElement(dragState.origEl, dx, dy);
      const next = (dragState.before || elementsRef.current).map((el) =>
        el.id === moved.id ? moved : el
      );
      setDragState((prev) => (prev ? { ...prev, working: next, changed: Math.abs(dx) > 1 || Math.abs(dy) > 1 } : null));
      return;
    }

    if (dragState.type === 'draw' && activeElement) {
      if (activeElement.type === 'pen') {
        setActiveElement((prev) => (prev ? { ...prev, points: [...prev.points, pt] } : null));
      } else if (activeElement.type === 'arrow') {
        setActiveElement((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
      } else if (activeElement.type === 'rect') {
        const sx = dragState.startPt.x;
        const sy = dragState.startPt.y;
        setActiveElement((prev) =>
          prev
            ? {
                ...prev,
                x: Math.min(sx, pt.x),
                y: Math.min(sy, pt.y),
                w: Math.abs(pt.x - sx),
                h: Math.abs(pt.y - sy),
              }
            : null
        );
      }
    }
  };

  const handlePointerUp = () => {
    if (dragState?.type === 'draw' && activeElement) {
      commitElements([...elementsRef.current, activeElement]);
    } else if ((dragState?.type === 'erasing' || dragState?.type === 'move') && dragState.changed) {
      setHistory((prev) => ({
        past: [...prev.past.slice(-25), dragState.before],
        future: [],
      }));
      onElementsChange(dragState.working);
    }
    setActiveElement(null);
    setDragState(null);
  };

  const handleUploadLetterheadFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 1400, 0.85);
      onUploadLetterhead?.(dataUrl);
    } catch {
      // Ignore invalid file
    }
  };

  const handleInlineImageFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 1000, 0.82);
      commitElements([
        ...elements,
        { id: makeId(), type: 'image', x: 180, y: 120, w: 320, h: 240, src: dataUrl },
      ]);
    } catch {
      // Ignore
    }
  };

  const handleExport = async (format = 'png') => {
    setExportOpen(false);
    const canvas = document.createElement('canvas');
    canvas.width = logicalW;
    canvas.height = logicalH;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = mode === 'images' ? '#121820' : '#ffffff';
    ctx.fillRect(0, 0, logicalW, logicalH);

    // Draw background image if present
    const bgSrc =
      mode === 'letterhead'
        ? letterheadImage
        : mode === 'images'
          ? imageSlides[imageIndex]?.dataUrl
          : null;
    if (bgSrc) {
      await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const ratio = Math.min(logicalW / img.width, logicalH / img.height);
          const dw = img.width * ratio;
          const dh = img.height * ratio;
          ctx.drawImage(img, (logicalW - dw) / 2, (logicalH - dh) / 2, dw, dh);
          resolve();
        };
        img.onerror = resolve;
        img.src = bgSrc;
      });
    }

    // Draw SVG vector elements onto canvas
    const svg = svgRef.current;
    if (svg) {
      const clone = svg.cloneNode(true);
      clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      clone.setAttribute('width', String(logicalW));
      clone.setAttribute('height', String(logicalH));
      const xml = new XMLSerializer().serializeToString(clone);
      const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      await new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, logicalW, logicalH);
          URL.revokeObjectURL(url);
          resolve();
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        img.src = url;
      });
    }

    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const num = mode === 'images' ? imageIndex + 1 : pageIndex + 1;
    const label = mode === 'images' ? 'slide' : 'page';
    const link = document.createElement('a');
    link.download = `deepu-sher-${mode}-${label}-${num}.${format === 'jpeg' ? 'jpg' : 'png'}`;
    link.href = canvas.toDataURL(mime, 0.92);
    link.click();
  };

  const renderedElements =
    dragState && (dragState.type === 'move' || dragState.type === 'erasing') && dragState.working
      ? dragState.working
      : activeElement
        ? [...elements, activeElement]
        : elements;
  const activeSlide = imageSlides[imageIndex] || null;
  const canAnnotate =
    !readOnly &&
    (mode === 'explain' ||
      (mode === 'letterhead' && Boolean(letterheadImage)) ||
      (mode === 'images' && Boolean(activeSlide)));

  return (
    <div className="relative h-full w-full flex flex-col overflow-hidden rounded-[16px] border border-white/[0.1]">
      {/* Annotation Top Toolbar (HOST ONLY) */}
      {!readOnly && toolbarVisible && (mode !== 'images' || activeSlide) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-[#1a1f27] border-b border-white/[0.1] z-20">
          {/* Left: Undo / Redo */}
          <div className="flex items-center gap-1">
            <ToolbarBtn
              onClick={handleUndo}
              disabled={history.past.length === 0}
              title="Undo"
              icon={Undo2}
            />
            <ToolbarBtn
              onClick={handleRedo}
              disabled={history.future.length === 0}
              title="Redo"
              icon={Redo2}
            />
          </div>

          {/* Center: 5-page stepper (Explain / Letterhead) or slide stepper (Images) */}
          {mode !== 'images' ? (
            <div className="relative flex items-center gap-1 rounded-[10px] bg-[#10151c] border border-white/[0.1] px-1 py-0.5">
              <button
                type="button"
                disabled={pageIndex <= 0}
                onClick={() => onPageChange(Math.max(0, pageIndex - 1))}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#cbd5e1] hover:bg-white/[0.08] disabled:opacity-35"
                title="Previous page"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPageMenuOpen((v) => !v)}
                className="px-2.5 text-[12px] font-semibold text-[#f4f6f8] tabular-nums"
              >
                {pageIndex + 1}/5
              </button>
              <button
                type="button"
                disabled={pageIndex >= 4}
                onClick={() => onPageChange(Math.min(4, pageIndex + 1))}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#cbd5e1] hover:bg-white/[0.08] disabled:opacity-35"
                title="Next page"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              {pageMenuOpen && (
                <div className="popover-surface absolute left-1/2 -translate-x-1/2 top-10 z-30 rounded-[12px] p-1.5 flex gap-1">
                  {[0, 1, 2, 3, 4].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        onPageChange(p);
                        setPageMenuOpen(false);
                      }}
                      className={`h-8 w-8 rounded-lg text-xs font-semibold transition ${
                        p === pageIndex
                          ? 'bg-[#3b82f6] text-white'
                          : 'text-[#cbd5e1] hover:bg-white/[0.1]'
                      }`}
                    >
                      {p + 1}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-1 rounded-[10px] bg-[#10151c] border border-white/[0.1] px-1 py-0.5">
              <button
                type="button"
                disabled={imageIndex <= 0}
                onClick={() => onImageIndexChange?.(Math.max(0, imageIndex - 1))}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#cbd5e1] hover:bg-white/[0.08] disabled:opacity-35"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-2.5 text-[12px] font-semibold text-[#f4f6f8] tabular-nums">
                {imageIndex + 1}/{imageSlides.length}
              </span>
              <button
                type="button"
                disabled={imageIndex >= imageSlides.length - 1}
                onClick={() => onImageIndexChange?.(Math.min(imageSlides.length - 1, imageIndex + 1))}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[#cbd5e1] hover:bg-white/[0.08] disabled:opacity-35"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Right: Erase All, Draw toggle, Export */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleEraseAll}
              disabled={!canAnnotate || elements.length === 0}
              aria-label="Erase all annotations"
              title="Erase All"
              className="focus-ring inline-flex items-center gap-1.5 rounded-[9px] border border-white/[0.1] bg-white/[0.04] hover:bg-rose-500/20 px-2.5 py-1.5 text-[12px] font-medium text-[#f4f6f8] transition disabled:opacity-35"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Erase All</span>
            </button>

            <button
              type="button"
              onClick={() => setDrawOpen((v) => !v)}
              disabled={!canAnnotate}
              className={`focus-ring inline-flex items-center gap-1.5 rounded-[9px] border px-3 py-1.5 text-[12px] font-semibold transition disabled:opacity-35 ${
                drawOpen
                  ? 'bg-[#3b82f6] border-[#3b82f6] text-white'
                  : 'bg-[#20304a] border-[#38567c] text-[#c4deff] hover:bg-[#2a3f60]'
              }`}
            >
              <PenTool className="h-3.5 w-3.5" />
              Draw
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setExportOpen((v) => !v)}
                aria-label="Export board image"
                title="Export"
                className="focus-ring inline-flex items-center gap-1.5 rounded-[9px] border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] px-2.5 py-1.5 text-[12px] font-medium text-[#f4f6f8] transition"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Export</span>
              </button>

              {exportOpen && (
                <div className="popover-surface absolute right-0 top-10 z-30 w-36 rounded-[12px] p-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => handleExport('png')}
                    className="w-full rounded-lg px-3 py-2 text-left text-[12.5px] font-medium text-[#f4f6f8] hover:bg-white/[0.1]"
                  >
                    Export PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('jpeg')}
                    className="w-full rounded-lg px-3 py-2 text-left text-[12.5px] font-medium text-[#f4f6f8] hover:bg-white/[0.1]"
                  >
                    Export JPEG
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Expanded Draw Tools Bar (HOST ONLY) */}
      {!readOnly && toolbarVisible && drawOpen && canAnnotate && (
        <div className="flex flex-wrap items-center justify-center gap-2 px-3 py-2 bg-[#161b23] border-b border-white/[0.08] z-20 animate-fade-in">
          <div className="flex items-center gap-1">
            {[
              { id: 'select', icon: MousePointer2, label: 'Select' },
              { id: 'hand', icon: Hand, label: 'Hand' },
              { id: 'pen', icon: PenTool, label: 'Pen' },
              { id: 'eraser', icon: Eraser, label: 'Eraser' },
              { id: 'arrow', icon: ArrowUpRight, label: 'Arrow' },
              { id: 'text', icon: Type, label: 'Text' },
              { id: 'rect', icon: Square, label: 'Rectangle' },
              { id: 'note', icon: StickyNote, label: 'Note' },
            ].map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTool(item.id)}
                  title={item.label}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                    active
                      ? 'bg-[#3b82f6] border-[#60a5fa] text-white'
                      : 'bg-white/[0.04] border-transparent text-[#cbd5e1] hover:bg-white/[0.1]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => inlineImageInputRef.current?.click()}
              title="Insert Image"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.04] text-[#cbd5e1] hover:bg-white/[0.1] transition"
            >
              <ImageIcon className="h-3.5 w-3.5" />
            </button>
            <input
              ref={inlineImageInputRef}
              type="file"
              accept="image/*"
              onChange={handleInlineImageFile}
              className="hidden"
            />
          </div>

          <span className="hidden sm:block h-5 w-px bg-white/10" />

          {/* 3 Stroke Widths */}
          <div className="flex items-center gap-1">
            {STROKE_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setStrokeWidth(w)}
                title={`Stroke ${w}px`}
                className={`flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                  strokeWidth === w
                    ? 'bg-white/[0.14] border-blue-400/60'
                    : 'bg-white/[0.04] border-transparent hover:bg-white/[0.08]'
                }`}
              >
                <span
                  className="rounded-full bg-[#f4f6f8]"
                  style={{ width: w + 4, height: Math.max(2, w) }}
                />
              </button>
            ))}
          </div>

          <span className="hidden sm:block h-5 w-px bg-white/10" />

          {/* 7 Color Swatches + Custom Color Picker */}
          <div className="flex items-center gap-1.5">
            {COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch}
                type="button"
                onClick={() => setColor(swatch)}
                title={swatch}
                style={{ backgroundColor: swatch }}
                className={`h-[22px] w-[22px] rounded-full border-2 transition ${
                  color === swatch ? 'border-white scale-110' : 'border-white/25'
                }`}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              title="Custom color"
              className="h-6 w-6 rounded-full bg-transparent cursor-pointer border-0"
            />
          </div>
        </div>
      )}

      {/* Stage Backdrop */}
      <div
        ref={stageRef}
        className={`relative flex-1 min-h-0 flex items-center justify-center overflow-hidden p-3 sm:p-5 ${
          mode === 'letterhead'
            ? 'bg-[#f1f5f9]'
            : mode === 'images'
              ? 'bg-[#121820]'
              : 'bg-[#e9edf2]'
        }`}
      >
        {/* Letterhead Empty Upload Card */}
        {mode === 'letterhead' && !letterheadImage ? (
          <div className="w-full max-w-[380px] aspect-[210/297] max-h-full rounded-[14px] bg-white shadow-xl border border-slate-200 flex flex-col items-center justify-center text-center px-6 py-8 gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-[#2563d9]">
              <FileUp className="h-6 w-6" />
            </div>
            <h3 className="text-[17px] font-bold text-slate-900">
              {readOnly ? 'Letterhead' : 'Add your Letterhead'}
            </h3>
            <p className="text-[13px] text-slate-500">
              {readOnly
                ? 'Waiting for the host to upload a letterhead…'
                : 'Upload your letterhead to start writing on it.'}
            </p>
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() => letterheadInputRef.current?.click()}
                  className="focus-ring mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#2563d9] hover:bg-blue-700 px-5 py-2.5 text-[13px] font-semibold text-white transition"
                >
                  <Plus className="h-4 w-4" />
                  Import Letterhead
                </button>
                <span className="text-[11px] text-slate-400">Recommended size: A4 (Portrait)</span>
                <input
                  ref={letterheadInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadLetterheadFile}
                  className="hidden"
                />
              </>
            )}
          </div>
        ) : mode === 'images' && !activeSlide ? (
          <div className="w-full max-w-[440px] rounded-[18px] bg-[#10141c] border border-white/[0.1] px-6 py-12 text-center flex flex-col items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.06]">
              <ImageIcon className="h-6 w-6 text-[#9aa3ad]" />
            </div>
            <h3 className="text-[16px] font-semibold text-[#f4f6f8]">Image Board</h3>
            <p className="text-[13px] text-[#9aa3ad]">
              {readOnly
                ? 'Waiting for the host to share an image…'
                : 'Select images from your library to display and annotate together.'}
            </p>
            {!readOnly && (
              <button
                type="button"
                onClick={onOpenImageLibrary}
                className="focus-ring mt-1 inline-flex items-center gap-1.5 rounded-full bg-[#2563b9] hover:bg-blue-600 px-5 py-2.5 text-[13px] font-semibold text-white transition"
              >
                <Plus className="h-4 w-4" />
                Add image
              </button>
            )}
          </div>
        ) : (
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
            className={`relative shadow-2xl transition-transform duration-100 ${
              isLetterhead
                ? 'h-full max-h-full aspect-[210/297] bg-white rounded-[6px]'
                : mode === 'images'
                  ? 'w-full h-full max-w-[1120px] max-h-[680px] bg-[#0b0e14] rounded-[10px]'
                  : 'w-full h-full max-w-[1120px] max-h-[680px] bg-white rounded-[10px]'
            } overflow-hidden`}
          >
            {/* Letterhead or Image Board Background */}
            {mode === 'letterhead' && letterheadImage && (
              <img
                src={letterheadImage}
                alt="Letterhead"
                className="pointer-events-none absolute inset-0 h-full w-full object-contain bg-white"
              />
            )}
            {mode === 'images' && activeSlide && (
              <img
                src={activeSlide.dataUrl}
                alt={activeSlide.name}
                className="pointer-events-none absolute inset-0 h-full w-full object-contain bg-[#0b0e14]"
              />
            )}

            {/* SVG Interactive Annotation Layer */}
            <svg
              ref={svgRef}
              viewBox={`0 0 ${logicalW} ${logicalH}`}
              preserveAspectRatio="xMidYMid meet"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className={`absolute inset-0 h-full w-full touch-none ${
                readOnly || !drawOpen
                  ? 'pointer-events-none cursor-default'
                  : tool === 'hand'
                    ? 'cursor-grab active:cursor-grabbing'
                    : tool === 'select'
                      ? 'cursor-default'
                      : tool === 'text'
                        ? 'cursor-text'
                        : 'cursor-crosshair'
              }`}
            >
              <defs>
                {COLOR_SWATCHES.concat([color]).map((c) => (
                  <marker
                    key={c}
                    id={`arrow-${c.replace('#', '')}`}
                    markerWidth="10"
                    markerHeight="8"
                    refX="8"
                    refY="4"
                    orient="auto"
                  >
                    <polygon points="0 0, 10 4, 0 8" fill={c} />
                  </marker>
                ))}
              </defs>

              {renderedElements.map((el) => {
                if (el.type === 'pen') {
                  const d = el.points
                    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                    .join(' ');
                  return (
                    <path
                      key={el.id}
                      d={d}
                      fill="none"
                      stroke={el.color}
                      strokeWidth={el.width}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                }
                if (el.type === 'arrow') {
                  return (
                    <line
                      key={el.id}
                      x1={el.x1}
                      y1={el.y1}
                      x2={el.x2}
                      y2={el.y2}
                      stroke={el.color}
                      strokeWidth={el.width}
                      strokeLinecap="round"
                      markerEnd={`url(#arrow-${el.color.replace('#', '')})`}
                    />
                  );
                }
                if (el.type === 'rect') {
                  return (
                    <rect
                      key={el.id}
                      x={el.x}
                      y={el.y}
                      width={Math.max(1, el.w)}
                      height={Math.max(1, el.h)}
                      fill="none"
                      stroke={el.color}
                      strokeWidth={el.width}
                      rx="6"
                    />
                  );
                }
                if (el.type === 'text') {
                  return (
                    <text
                      key={el.id}
                      x={el.x}
                      y={el.y}
                      fill={el.color}
                      fontSize={el.size || 22}
                      fontWeight="600"
                      fontFamily="Inter, system-ui, sans-serif"
                    >
                      {el.text}
                    </text>
                  );
                }
                if (el.type === 'note') {
                  return (
                    <g key={el.id}>
                      <rect
                        x={el.x}
                        y={el.y}
                        width={el.w || 180}
                        height={el.h || 120}
                        rx="10"
                        fill="#fef08a"
                        stroke="#eab308"
                        strokeWidth="2"
                      />
                      <foreignObject
                        x={el.x + 12}
                        y={el.y + 12}
                        width={(el.w || 180) - 24}
                        height={(el.h || 120) - 24}
                      >
                        <div className="text-[14px] leading-snug text-slate-900 font-medium break-words">
                          {el.text}
                        </div>
                      </foreignObject>
                    </g>
                  );
                }
                if (el.type === 'image') {
                  return (
                    <image
                      key={el.id}
                      href={el.src}
                      x={el.x}
                      y={el.y}
                      width={el.w}
                      height={el.h}
                      preserveAspectRatio="xMidYMid meet"
                    />
                  );
                }
                return null;
              })}
            </svg>
          </div>
        )}

        {/* Read-only Indicator Pill for Guests */}
        {readOnly && (
          <div className="pointer-events-none absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/15 px-3 py-1 text-[11px] font-semibold text-slate-100 shadow">
            View only · Host controls this board
          </div>
        )}

        {/* Image Board Floating Slide Arrows (HOST ONLY) */}
        {!readOnly && mode === 'images' && imageSlides.length > 1 && (
          <>
            <button
              type="button"
              disabled={imageIndex <= 0}
              onClick={() => onImageIndexChange?.(Math.max(0, imageIndex - 1))}
              className="focus-ring absolute left-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 border border-white/15 text-white hover:bg-black/80 disabled:opacity-30 transition"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              disabled={imageIndex >= imageSlides.length - 1}
              onClick={() => onImageIndexChange?.(Math.min(imageSlides.length - 1, imageIndex + 1))}
              className="focus-ring absolute right-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-black/60 border border-white/15 text-white hover:bg-black/80 disabled:opacity-30 transition"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function ToolbarBtn({ onClick, disabled, title, icon: Icon }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className="focus-ring flex h-8 w-8 items-center justify-center rounded-[9px] text-[#cbd5e1] hover:bg-white/[0.09] hover:text-white disabled:opacity-35 transition"
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

function hitTest(el, pt) {
  const pad = 16;
  if (el.type === 'pen') {
    return el.points.some((p) => Math.hypot(p.x - pt.x, p.y - pt.y) < pad + (el.width || 4));
  }
  if (el.type === 'rect' || el.type === 'note' || el.type === 'image') {
    return (
      pt.x >= el.x - pad &&
      pt.x <= el.x + (el.w || 180) + pad &&
      pt.y >= el.y - pad &&
      pt.y <= el.y + (el.h || 120) + pad
    );
  }
  if (el.type === 'arrow') {
    const minX = Math.min(el.x1, el.x2) - pad;
    const maxX = Math.max(el.x1, el.x2) + pad;
    const minY = Math.min(el.y1, el.y2) - pad;
    const maxY = Math.max(el.y1, el.y2) + pad;
    return pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
  }
  if (el.type === 'text') {
    return pt.x >= el.x - pad && pt.x <= el.x + 200 && pt.y >= el.y - 30 && pt.y <= el.y + pad;
  }
  return false;
}

function shiftElement(el, dx, dy) {
  if (el.type === 'pen') {
    return { ...el, points: el.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  }
  if (el.type === 'arrow') {
    return { ...el, x1: el.x1 + dx, y1: el.y1 + dy, x2: el.x2 + dx, y2: el.y2 + dy };
  }
  return { ...el, x: (el.x || 0) + dx, y: (el.y || 0) + dy };
}
