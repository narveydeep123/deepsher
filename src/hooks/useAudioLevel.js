import { useState, useEffect } from 'react';

/**
 * Lightweight client-side audio level meter using Web Audio AnalyserNode.
 * Returns normalized level (0..1) and boolean isSpeaking.
 */
export function useAudioLevel(stream, enabled = true, threshold = 0.065) {
  const [state, setState] = useState({ level: 0, isSpeaking: false });

  useEffect(() => {
    if (!enabled || !stream) {
      setState({ level: 0, isSpeaking: false });
      return undefined;
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0 || !audioTracks.some((t) => t.readyState === 'live' && t.enabled)) {
      setState({ level: 0, isSpeaking: false });
      return undefined;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return undefined;

    let ctx;
    let source;
    let analyser;
    let rafId;
    let holdTimer = 0;

    try {
      ctx = new AudioCtx();
      source = ctx.createMediaStreamSource(new MediaStream([audioTracks[0]]));
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
    } catch {
      return undefined;
    }

    const data = new Uint8Array(analyser.frequencyBinCount);
    let lastUpdate = 0;

    const tick = (now) => {
      rafId = requestAnimationFrame(tick);
      if (now - lastUpdate < 65) return; // ~15fps updates to avoid re-render overhead
      lastUpdate = now;

      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      analyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i += 1) {
        sum += data[i];
      }
      const avg = sum / (data.length * 255);
      const normalized = Math.min(1, avg * 3.2);

      if (normalized > threshold) {
        holdTimer = now + 450;
      }
      const isSpeaking = now < holdTimer;

      setState((prev) => {
        if (Math.abs(prev.level - normalized) < 0.025 && prev.isSpeaking === isSpeaking) {
          return prev;
        }
        return { level: normalized, isSpeaking };
      });
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      try {
        source?.disconnect();
        analyser?.disconnect();
        ctx?.close();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [stream, enabled, threshold]);

  return state;
}
