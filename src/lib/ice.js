const DEFAULT_ICE_CONFIG = {
  iceServers: [
    {
      urls: [
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
      ],
    },
  ],
  iceCandidatePoolSize: 4,
};

/**
 * Fetch STUN/TURN configuration from the server (/api/ice-servers).
 * Falls back cleanly to Google public STUN servers on error.
 */
export async function fetchIceConfig() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('/api/ice-servers', {
      cache: 'no-store',
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return { ...DEFAULT_ICE_CONFIG, turnConfigured: false };
    }

    const data = await res.json();
    if (!Array.isArray(data?.iceServers) || data.iceServers.length === 0) {
      return { ...DEFAULT_ICE_CONFIG, turnConfigured: false };
    }

    return {
      iceServers: data.iceServers,
      iceCandidatePoolSize: Number(data.iceCandidatePoolSize) || 4,
      turnConfigured: Boolean(data.turnConfigured),
    };
  } catch {
    return { ...DEFAULT_ICE_CONFIG, turnConfigured: false };
  }
}
