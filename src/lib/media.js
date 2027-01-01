export const QUALITY_PRESETS = {
  auto: {
    id: 'auto',
    label: 'Auto',
    shortLabel: 'Auto',
    description: 'Adaptive 1080p ideal with balanced bitrate',
    camera: {
      width: 1920,
      height: 1080,
      frameRate: 30,
      maxBitrate: 2_500_000, // 2.5 Mbps
    },
    screen: {
      width: 1920,
      height: 1080,
      maxWidth: 2560,
      maxHeight: 1440,
      defaultFps: 30,
      maxBitrate: 6_000_000, // 6 Mbps
    },
  },
  hd: {
    id: 'hd',
    label: 'HD (720p)',
    shortLabel: '720p',
    description: 'Smooth 720p for slower Wi-Fi or mobile data',
    camera: {
      width: 1280,
      height: 720,
      frameRate: 30,
      maxBitrate: 1_800_000, // 1.8 Mbps
    },
    screen: {
      width: 1280,
      height: 720,
      maxWidth: 1920,
      maxHeight: 1080,
      defaultFps: 30,
      maxBitrate: 4_000_000, // 4 Mbps
    },
  },
  ultra: {
    id: 'ultra',
    label: 'Ultra High (1080p)',
    shortLabel: '1080p Ultra',
    description: '1080p high-bitrate camera + crisp 60fps screen share',
    camera: {
      width: 1920,
      height: 1080,
      frameRate: 60,
      maxBitrate: 4_000_000, // 4 Mbps
    },
    screen: {
      width: 1920,
      height: 1080,
      maxWidth: 2560,
      maxHeight: 1440,
      defaultFps: 60,
      maxBitrate: 8_000_000, // 8 Mbps
    },
  },
};

export function getPreset(presetId) {
  return QUALITY_PRESETS[presetId] || QUALITY_PRESETS.ultra;
}

export function buildVideoConstraints(presetId = 'ultra', deviceId = '') {
  const preset = getPreset(presetId);
  const constraints = {
    width: { ideal: preset.camera.width },
    height: { ideal: preset.camera.height },
    frameRate: { ideal: preset.camera.frameRate, min: 15, max: 60 },
  };
  if (deviceId) {
    constraints.deviceId = { exact: deviceId };
  }
  return constraints;
}

export function buildAudioConstraints(deviceId = '') {
  const constraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
  };
  if (deviceId) {
    constraints.deviceId = { exact: deviceId };
  }
  return constraints;
}

/**
 * Request local camera + microphone with graceful fallback:
 * 1. Try camera + mic
 * 2. If camera fails/denied, try mic-only
 * 3. If mic also fails/denied, return watch-only (null stream)
 */
export async function acquireLocalMedia({
  presetId = 'ultra',
  videoDeviceId = '',
  audioDeviceId = '',
  wantVideo = true,
  wantAudio = true,
} = {}) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return {
      stream: new MediaStream(),
      hasCam: false,
      hasMic: false,
      warning: 'Camera and microphone require HTTPS or localhost in this browser.',
    };
  }

  let videoTrack = null;
  let audioTrack = null;
  const warnings = [];

  if (wantVideo && wantAudio) {
    try {
      const combined = await navigator.mediaDevices.getUserMedia({
        video: buildVideoConstraints(presetId, videoDeviceId),
        audio: buildAudioConstraints(audioDeviceId),
      });
      videoTrack = combined.getVideoTracks()[0] || null;
      audioTrack = combined.getAudioTracks()[0] || null;
    } catch (err) {
      // Retry individually so one missing/denied device doesn't block the other
      try {
        const audioOnly = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(audioDeviceId),
          video: false,
        });
        audioTrack = audioOnly.getAudioTracks()[0] || null;
        warnings.push(
          err?.name === 'NotAllowedError'
            ? 'Camera permission denied — joining with audio only.'
            : 'Camera unavailable — joining with audio only.'
        );
      } catch (audioErr) {
        try {
          const videoOnly = await navigator.mediaDevices.getUserMedia({
            video: buildVideoConstraints(presetId, videoDeviceId),
            audio: false,
          });
          videoTrack = videoOnly.getVideoTracks()[0] || null;
          warnings.push(
            audioErr?.name === 'NotAllowedError'
              ? 'Microphone permission denied — joining with video only.'
              : 'Microphone unavailable — joining with video only.'
          );
        } catch {
          warnings.push('Camera & mic unavailable or denied — joining in watch-only mode.');
        }
      }
    }
  } else {
    if (wantVideo) {
      try {
        const vStream = await navigator.mediaDevices.getUserMedia({
          video: buildVideoConstraints(presetId, videoDeviceId),
          audio: false,
        });
        videoTrack = vStream.getVideoTracks()[0] || null;
      } catch {
        warnings.push('Camera unavailable or denied.');
      }
    }
    if (wantAudio) {
      try {
        const aStream = await navigator.mediaDevices.getUserMedia({
          audio: buildAudioConstraints(audioDeviceId),
          video: false,
        });
        audioTrack = aStream.getAudioTracks()[0] || null;
      } catch {
        warnings.push('Microphone unavailable or denied.');
      }
    }
  }

  const stream = new MediaStream();
  if (videoTrack) {
    applyContentHint(videoTrack, 'motion');
    stream.addTrack(videoTrack);
  }
  if (audioTrack) {
    stream.addTrack(audioTrack);
  }

  return {
    stream,
    hasCam: Boolean(videoTrack),
    hasMic: Boolean(audioTrack),
    warning: warnings.join(' ') || null,
  };
}

/**
 * Capture high-resolution screen share with optional system audio.
 * Voice processing filters are disabled on system audio so music/media stays crisp.
 */
export async function acquireScreenShare({
  presetId = 'ultra',
  fps = 60,
  contentHint = 'detail',
  includeSystemAudio = true,
} = {}) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    throw new Error('Screen sharing is not supported in this browser.');
  }

  const preset = getPreset(presetId);
  const targetFps = Math.min(60, Math.max(15, Number(fps) || preset.screen.defaultFps));

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: {
      width: { ideal: preset.screen.width, max: preset.screen.maxWidth },
      height: { ideal: preset.screen.height, max: preset.screen.maxHeight },
      frameRate: { ideal: targetFps, max: 60 },
      cursor: 'always',
    },
    audio: includeSystemAudio
      ? {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          suppressLocalAudioPlayback: false,
        }
      : false,
    systemAudio: includeSystemAudio ? 'include' : 'exclude',
    selfBrowserSurface: 'exclude',
    surfaceSwitching: 'include',
  });

  const videoTrack = stream.getVideoTracks()[0];
  if (videoTrack) {
    applyContentHint(videoTrack, contentHint);
  }

  return stream;
}

export function applyContentHint(track, hint) {
  if (!track || track.kind !== 'video') return;
  try {
    if ('contentHint' in track) {
      track.contentHint = hint === 'detail' ? 'detail' : 'motion';
    }
  } catch {
    // Some browsers throw if track is ended or unsupported
  }
}

/**
 * Enforce high maxBitrate and degradationPreference on an RTCRtpSender.
 */
export async function applySenderQuality(sender, { kind = 'camera', presetId = 'ultra', contentHint = 'detail' } = {}) {
  if (!sender || typeof sender.getParameters !== 'function') return;
  const track = sender.track;
  if (!track || track.kind !== 'video') return;

  const preset = getPreset(presetId);
  const maxBitrate = kind === 'screen' ? preset.screen.maxBitrate : preset.camera.maxBitrate;
  const maxFramerate = kind === 'screen' ? undefined : preset.camera.frameRate;

  try {
    const params = sender.getParameters();
    if (!params.encodings || params.encodings.length === 0) {
      params.encodings = [{}];
    }

    params.encodings = params.encodings.map((enc) => ({
      ...enc,
      maxBitrate,
      ...(maxFramerate ? { maxFramerate } : {}),
      priority: kind === 'screen' ? 'high' : 'medium',
      networkPriority: kind === 'screen' ? 'high' : 'medium',
    }));

    // "detail" favors crisp text/slides resolution; "motion" favors smooth framerate
    if (kind === 'screen') {
      params.degradationPreference =
        contentHint === 'detail' ? 'maintain-resolution' : 'maintain-framerate';
    } else {
      params.degradationPreference = 'balanced';
    }

    await sender.setParameters(params);
  } catch {
    // Gracefully ignore unsupported parameters on older browsers
  }
}

/**
 * Safely apply output speaker sink ID if the browser supports HTMLMediaElement.setSinkId.
 */
export async function applyAudioSink(element, sinkId) {
  if (!element || !sinkId || typeof element.setSinkId !== 'function') return;
  try {
    await element.setSinkId(sinkId);
  } catch {
    // Browser may restrict speaker selection without permission
  }
}

/**
 * Split chat text into plain strings and safe clickable link descriptors.
 * Avoids dangerouslySetInnerHTML to prevent XSS.
 */
export function tokenizeLinks(text = '') {
  const urlRegex = /(https?:\/\/[^\s<]+|www\.[^\s<]+)/gi;
  const parts = [];
  let lastIndex = 0;

  let match;
  while ((match = urlRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    let rawUrl = match[0];
    // Strip trailing punctuation like "." or "," or ")"
    const trailingMatch = rawUrl.match(/[.,!?;:)\]]+$/);
    let trailing = '';
    if (trailingMatch) {
      trailing = trailingMatch[0];
      rawUrl = rawUrl.slice(0, -trailing.length);
    }

    const href = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    parts.push({ type: 'link', value: rawUrl, href });
    if (trailing) {
      parts.push({ type: 'text', value: trailing });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return parts;
}

export function formatTime(timestamp) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}
