import { useState, useEffect, useCallback } from 'react';

/**
 * Enumerates available cameras, microphones, and speakers and updates on hot-plug.
 */
export function useMediaDevices() {
  const [cameras, setCameras] = useState([]);
  const [microphones, setMicrophones] = useState([]);
  const [speakers, setSpeakers] = useState([]);
  const [supportsSpeakerSelection, setSupportsSpeakerSelection] = useState(false);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return;
    }

    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = [];
      const mics = [];
      const spks = [];

      devices.forEach((d, idx) => {
        if (d.kind === 'videoinput') {
          cams.push({
            deviceId: d.deviceId,
            label: d.label || `Camera ${cams.length + 1}`,
          });
        } else if (d.kind === 'audioinput') {
          mics.push({
            deviceId: d.deviceId,
            label: d.label || `Microphone ${mics.length + 1}`,
          });
        } else if (d.kind === 'audiooutput') {
          spks.push({
            deviceId: d.deviceId || `speaker-${idx}`,
            label: d.label || `Speaker ${spks.length + 1}`,
          });
        }
      });

      setCameras(cams);
      setMicrophones(mics);
      setSpeakers(spks);
    } catch {
      // Ignore permission/enumeration errors gracefully
    }
  }, []);

  useEffect(() => {
    const audioEl = document.createElement('audio');
    setSupportsSpeakerSelection(typeof audioEl.setSinkId === 'function');

    refreshDevices();
    if (navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
      return () => {
        navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
      };
    }
    return undefined;
  }, [refreshDevices]);

  return {
    cameras,
    microphones,
    speakers,
    supportsSpeakerSelection,
    refreshDevices,
  };
}
