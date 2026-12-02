import { openDB } from 'idb';

const DB_NAME = 'PRJ542_OfflineStore';
const DB_VERSION = 2;

export const STORES = {
  INCIDENTS: 'incidents',
  EVIDENCE_CHUNKS: 'evidence_chunks',
  VAULT_AUTH: 'vault_auth'
};

export async function initDB() {
  return openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      // 1. Incidents Store
      if (!db.objectStoreNames.contains(STORES.INCIDENTS)) {
        db.createObjectStore(STORES.INCIDENTS, { keyPath: 'id', autoIncrement: true });
      }

      // 2. Evidence Chunks Store
      if (!db.objectStoreNames.contains(STORES.EVIDENCE_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORES.EVIDENCE_CHUNKS, { keyPath: 'id', autoIncrement: true });
        chunkStore.createIndex('timestamp', 'timestamp');
        chunkStore.createIndex('locked', 'locked');
        chunkStore.createIndex('isInitSegment', 'isInitSegment');
      }

      // 3. Vault Auth & Key Wrapping Store
      if (!db.objectStoreNames.contains(STORES.VAULT_AUTH)) {
        db.createObjectStore(STORES.VAULT_AUTH, { keyPath: 'key' });
      }
    },
  });
}

// Save or load encrypted vault authentication wrapper
export async function saveVaultAuth(authData) {
  const db = await initDB();
  return await db.put(STORES.VAULT_AUTH, { key: 'master', ...authData, updatedAt: Date.now() });
}

export async function getVaultAuth() {
  const db = await initDB();
  return await db.get(STORES.VAULT_AUTH, 'master');
}

// Save an incident record to IndexedDB
export async function saveIncidentOffline(incidentData) {
  const db = await initDB();
  const eventId = incidentData.eventId || (crypto.randomUUID ? crypto.randomUUID() : `inc-${Date.now()}-${Math.random()}`);
  const record = {
    ...incidentData,
    eventId,
    uuid: eventId,
    syncStatus: 'PENDING',
    timestamp: incidentData.timestamp || Date.now()
  };
  return await db.add(STORES.INCIDENTS, record);
}

export async function getPendingIncidents() {
  const db = await initDB();
  return await db.getAll(STORES.INCIDENTS);
}

export async function clearAllLocalData() {
  const db = await initDB();
  await db.clear(STORES.INCIDENTS);
  await db.clear(STORES.EVIDENCE_CHUNKS);
}

// Save an encrypted video chunk into the Evidence Vault with Circular FIFO pruning
export async function saveEvidenceChunk(chunkData) {
  const db = await initDB();
  const record = {
    ...chunkData,
    uuid: crypto.randomUUID ? crypto.randomUUID() : `chunk-${Date.now()}-${Math.random()}`,
    timestamp: chunkData.timestamp || Date.now(),
    isInitSegment: Boolean(chunkData.isInitSegment),
    locked: Boolean(chunkData.locked)
  };

  const id = await db.add(STORES.EVIDENCE_CHUNKS, record);

  // If this is not an init segment and not locked, enforce rolling circular FIFO (max 24 unlocked chunks)
  if (!record.isInitSegment && !record.locked) {
    await pruneCircularFIFOBuffer(db);
  }

  return id;
}

// Enforce max 24 unlocked chunks (~2 minutes) during normal monitoring
async function pruneCircularFIFOBuffer(db) {
  const tx = db.transaction(STORES.EVIDENCE_CHUNKS, 'readwrite');
  const store = tx.objectStore;
  const allChunks = await store.getAll();

  const unlockedChunks = allChunks.filter(c => !c.locked && !c.isInitSegment);
  
  if (unlockedChunks.length > 24) {
    // Sort oldest first
    unlockedChunks.sort((a, b) => a.timestamp - b.timestamp);
    const toDeleteCount = unlockedChunks.length - 24;
    for (let i = 0; i < toDeleteCount; i++) {
      await store.delete(unlockedChunks[i].id);
    }
  }

  await tx.done;
}

// Lock evidence window from T-30 seconds to T+150 seconds (max 36 locked chunks)
export async function lockThreatEvidenceWindow(threatTimestamp = Date.now()) {
  const db = await initDB();
  const tx = db.transaction(STORES.EVIDENCE_CHUNKS, 'readwrite');
  const store = tx.objectStore;
  const allChunks = await store.getAll();

  const windowStart = threatTimestamp - 30000;
  let lockedCount = 0;

  for (const chunk of allChunks) {
    if (chunk.timestamp >= windowStart && lockedCount < 36) {
      if (!chunk.locked) {
        chunk.locked = true;
        await store.put(chunk);
      }
      lockedCount++;
    }
  }

  await tx.done;
  console.log(`[VAULT] Permanently locked ${lockedCount} evidence chunks for threat @ ${threatTimestamp}`);
  return lockedCount;
}

// Retrieve pinned container initialization segment
export async function getPinnedInitSegment() {
  const db = await initDB();
  const allChunks = await db.getAll(STORES.EVIDENCE_CHUNKS);
  return allChunks.find(c => c.isInitSegment) || null;
}

// Convert ArrayBuffer to Base64 in safe 32KB slices (zero stack overflow)
function arrayBufferToBase64(buffer) {
  let binary = '';
  const bytes = new Uint8Array(buffer);
  const len = bytes.byteLength;
  const chunkSize = 0x8000; // 32KB slice
  for (let i = 0; i < len; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(i + chunkSize, len)));
  }
  return btoa(binary);
}

// Idempotent sync flushing: transmits in-flight IDs and deletes ONLY those IDs
export async function syncStoredIncidents(apiBaseUrl) {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { syncedCount: 0, pendingCount: 0, status: 'OFFLINE' };
  }
  const db = await initDB();

  const incidents = await db.getAll(STORES.INCIDENTS);
  const chunks = await db.getAll(STORES.EVIDENCE_CHUNKS);

  if ((!incidents || incidents.length === 0) && (!chunks || chunks.length === 0)) {
    return { syncedCount: 0, pendingCount: 0, status: 'EMPTY' };
  }

  const chunkIds = chunks.map(c => c.id);
  const serializedChunks = chunks.map(c => ({
    id: c.id,
    uuid: c.uuid,
    timestamp: c.timestamp,
    mimeType: c.mimeType || 'video/webm',
    size: c.size || (c.ciphertext ? c.ciphertext.byteLength : 0),
    isInitSegment: c.isInitSegment,
    locked: c.locked,
    iv: c.iv ? arrayBufferToBase64(c.iv) : '',
    ciphertext: c.ciphertext ? arrayBufferToBase64(c.ciphertext) : ''
  }));

  const payload = {
    incidents: incidents.map(i => ({ ...i, blob: undefined })),
    videoChunks: serializedChunks
  };

  const baseUrl = apiBaseUrl
    || import.meta.env?.VITE_API_BASE_URL
    || (typeof window !== 'undefined' ? `${window.location.protocol}//${window.location.hostname}:5005` : 'http://localhost:5005');

  try {
    const response = await fetch(`${baseUrl}/api/v1/sync-offline-logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      return { syncedCount: 0, pendingCount: incidents.length, status: 'FAILED' };
    }

    const result = await response.json();
    if (result.status !== 'SUCCESS_ANCHORED') {
      return { syncedCount: 0, pendingCount: incidents.length, status: 'FAILED' };
    }

    const ackSet = new Set(Array.isArray(result.acknowledgedEventIds) ? result.acknowledgedEventIds : []);
    const txInc = db.transaction(STORES.INCIDENTS, 'readwrite');
    for (const inc of incidents) {
      const idKey = inc.eventId || inc.uuid;
      if (ackSet.size === 0 || ackSet.has(idKey)) {
        await txInc.store.delete(inc.id);
      }
    }
    await txInc.done;

    const txChk = db.transaction(STORES.EVIDENCE_CHUNKS, 'readwrite');
    for (const id of chunkIds) {
      await txChk.store.delete(id);
    }
    await txChk.done;

    const remaining = await db.getAll(STORES.INCIDENTS);
    return {
      syncedCount: result.syncedCount || 0,
      pendingCount: remaining.length,
      status: 'SYNCED'
    };
  } catch {
    return { syncedCount: 0, pendingCount: incidents.length, status: 'FAILED' };
  }
}
