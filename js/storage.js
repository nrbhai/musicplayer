(function (global) {
  "use strict";

  const DB_NAME = "sonora_music_player_db";
  const DB_VERSION = 1;
  const STORE_TRACKS = "tracks";
  const STATE_KEY = "sonora_player_state_v1";
  const DEMO_OVERRIDES_KEY = "sonora_demo_overrides_v1";
  const PENDING_BACKUP_KEY = "sonora_pending_backup_v1";

  let dbPromise = null;

  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      if (typeof indexedDB === "undefined") {
        resolve(null);
        return;
      }
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (event) => {
          const db = event.target.result;
          if (!db.objectStoreNames.contains(STORE_TRACKS)) {
            db.createObjectStore(STORE_TRACKS, { keyPath: "id" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_err) {
        resolve(null);
      }
    });
    return dbPromise;
  }

  let persistRequested = false;

  async function ensurePersistentStorage() {
    if (persistRequested) return;
    persistRequested = true;
    try {
      if (typeof navigator !== "undefined" && navigator.storage && typeof navigator.storage.persist === "function") {
        await navigator.storage.persist();
      }
    } catch (_err) {}
  }

  async function saveTrackRecord(record) {
    ensurePersistentStorage();
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_TRACKS, "readwrite");
        tx.objectStore(STORE_TRACKS).put(record);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_err) {
        resolve(false);
      }
    });
  }

  async function loadAllTrackRecords() {
    const db = await openDb();
    if (!db) return [];
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_TRACKS, "readonly");
        const req = tx.objectStore(STORE_TRACKS).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch (_err) {
        resolve([]);
      }
    });
  }

  async function deleteTrackRecord(trackId) {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_TRACKS, "readwrite");
        tx.objectStore(STORE_TRACKS).delete(trackId);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_err) {
        resolve(false);
      }
    });
  }

  async function clearTrackRecords() {
    const db = await openDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_TRACKS, "readwrite");
        tx.objectStore(STORE_TRACKS).clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (_err) {
        resolve(false);
      }
    });
  }

  function saveAppState(state) {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (_err) {
      // Ignore storage quota / private mode restrictions
    }
  }

  function loadAppState() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      return null;
    }
  }

  function saveDemoOverrides(overrides) {
    try {
      localStorage.setItem(DEMO_OVERRIDES_KEY, JSON.stringify(overrides));
    } catch (_err) {}
  }

  function loadDemoOverrides() {
    try {
      const raw = localStorage.getItem(DEMO_OVERRIDES_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (_err) {
      return {};
    }
  }

  function savePendingBackup(data) {
    try {
      if (!data) localStorage.removeItem(PENDING_BACKUP_KEY);
      else localStorage.setItem(PENDING_BACKUP_KEY, JSON.stringify(data));
    } catch (_err) {}
  }

  function loadPendingBackup() {
    try {
      const raw = localStorage.getItem(PENDING_BACKUP_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (_err) {
      return null;
    }
  }

  global.SonoraStorage = {
    saveTrackRecord,
    loadAllTrackRecords,
    deleteTrackRecord,
    clearTrackRecords,
    saveAppState,
    loadAppState,
    saveDemoOverrides,
    loadDemoOverrides,
    savePendingBackup,
    loadPendingBackup,
  };
})(window);
