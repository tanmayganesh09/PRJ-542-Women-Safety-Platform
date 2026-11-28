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
    upgrade(db, oldVersion, newVersion, transaction) {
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
  const record = {
    ...incidentData,
    uuid: crypto.randomUUID ? crypto.randomUUID() : `inc-${Date.now()}-${Math.random()}`,
    timestamp: incidentData.timestamp || Date.now()
  };
  return await db.add(STORES.INCIDENTS, record);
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
export async function syncStoredIncidents() {
  if (!navigator.onLine) return;
  const db = await initDB();

  const incidents = await db.getAll(STORES.INCIDENTS);
  const chunks = await db.getAll(STORES.EVIDENCE_CHUNKS);

  if ((!incidents || incidents.length === 0) && (!chunks || chunks.length === 0)) {
    return;
  }

  const incidentIds = incidents.map(i => i.id);
  const chunkIds = chunks.map(c => c.id);

  // Convert chunk ArrayBuffers into serialized JSON format safely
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

  const hostsToTry = [];
  if (typeof window !== 'undefined' && window.location.hostname) {
    hostsToTry.push(window.location.hostname);
  }
  if (!hostsToTry.includes('192.168.0.106')) {
    hostsToTry.push('192.168.0.106');
  }
  if (!hostsToTry.includes('localhost') && !hostsToTry.includes('127.0.0.1')) {
    hostsToTry.push('localhost');
  }

  let syncSuccessful = false;

  for (const host of hostsToTry) {
    try {
      const response = await fetch(`http://${host}:5005/api/v1/sync-offline-logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      if (response.ok) {
        const result = await response.json();
        console.log(`[OFFLINE SYNC] Uploaded ${result.syncedCount} incidents and ${result.chunkCount || 0} chunks.`);

        // ID-targeted deletion: Delete ONLY the successfully uploaded records
        const txInc = db.transaction(STORES.INCIDENTS, 'readwrite');
        for (const id of incidentIds) {
          await txInc.store.delete(id);
        }
        await txInc.done;

        const txChk = db.transaction(STORES.EVIDENCE_CHUNKS, 'readwrite');
        for (const id of chunkIds) {
          await txChk.store.delete(id);
        }
        await txChk.done;

        syncSuccessful = true;
        break;
      }
    } catch (err) {
      // Continue to next host attempt
    }
  }

  if (!syncSuccessful) {
    console.error('[OFFLINE SYNC] Upload failed across all targets. Local IndexedDB records preserved.');
  }
}
