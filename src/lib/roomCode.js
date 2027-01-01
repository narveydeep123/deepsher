const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_REGEX = /^[A-Z0-9][A-Z0-9-]{3,15}$/i;

/**
 * Generate a 6-character uppercase room ID matching the reference app (e.g. CEYV6W).
 */
export function generateRoomCode() {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 6; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return code;
}

/**
 * Parse a room ID from either a raw code ("CEYV6W") or a full invite link (".../join/CEYV6W").
 */
export function parseRoomInput(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Match /join/<code> or /room/<code>
  const pathMatch = trimmed.match(/\/(?:join|room)\/([A-Za-z0-9-]+)/i);
  if (pathMatch && ROOM_CODE_REGEX.test(pathMatch[1])) {
    return pathMatch[1].toUpperCase();
  }

  const normalized = trimmed.toUpperCase().replace(/\s+/g, '');
  if (ROOM_CODE_REGEX.test(normalized)) {
    return normalized;
  }

  return null;
}

export function validateDisplayName(name) {
  const trimmed = (name || '').trim();
  if (!trimmed) return { ok: false, error: 'Please enter your name without numbers.' };
  if (/\d/.test(trimmed)) return { ok: false, error: 'Please enter your name without numbers.' };
  return { ok: true, value: trimmed.slice(0, 40) };
}

export function buildJoinUrl(roomId) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  return `${origin}/join/${roomId}`;
}

export function buildShortJoinDisplay(roomId) {
  const host = typeof window !== 'undefined' ? window.location.host : 'localhost:3000';
  return `${host}/join/${roomId}`;
}

export function getInitial(name = '') {
  const cleaned = name.trim();
  if (!cleaned) return '?';
  return cleaned[0].toUpperCase();
}

export function formatCountdown(msRemaining) {
  const totalSeconds = Math.max(0, Math.floor(msRemaining / 1000));
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}
