const NAME_KEY = 'deepu-sher-name';
const AVATAR_KEY = 'deepu-sher-avatar';
const HOST_SESSION_KEY = 'deepu-sher-host-session';

const DB_NAME = 'deepu-sher-library';
const STORE_NAME = 'images';
const DB_VERSION = 1;

export function loadSavedName() {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function saveName(name) {
  try {
    localStorage.setItem(NAME_KEY, name || '');
  } catch {
    // Ignore storage errors
  }
}

export function loadSavedAvatar() {
  try {
    return localStorage.getItem(AVATAR_KEY) || null;
  } catch {
    return null;
  }
}

export function saveAvatar(dataUrl) {
  try {
    if (dataUrl) {
      localStorage.setItem(AVATAR_KEY, dataUrl);
    } else {
      localStorage.removeItem(AVATAR_KEY);
    }
  } catch {
    // Ignore quota errors
  }
}

export function saveHostSession(session) {
  try {
    if (session) {
      sessionStorage.setItem(HOST_SESSION_KEY, JSON.stringify(session));
    } else {
      sessionStorage.removeItem(HOST_SESSION_KEY);
    }
  } catch {
    // Ignore
  }
}

export function loadHostSession() {
  try {
    const raw = sessionStorage.getItem(HOST_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Compress an uploaded image file to a sync-friendly JPEG data URL (max dimension capped).
 */
export function compressImageFile(file, maxDimension = 1400, quality = 0.84) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          const ratio = Math.min(maxDimension / width, maxDimension / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// IndexedDB helpers for Image Library (up to 10 images saved on device)
function openLibraryDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadLibraryImages() {
  try {
    const db = await openLibraryDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? req.result : [];
        items.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveLibraryImages(images) {
  try {
    const db = await openLibraryDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const img of images.slice(0, 10)) {
        store.put(img);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Gracefully keep in memory if IndexedDB is blocked
  }
}
