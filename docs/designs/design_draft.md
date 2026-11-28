# PRJ 542: Mobile-First Offline Safety & Evidence Platform (Phase 1–3 Evolution)

*   **Author:** Tanmay (PRJ 542 Lead Autonomous Systems Engineer)
*   **Status:** Locked & Approved (Post 5-Stage Goldfish Resolution)
*   **Date:** 2026-11-23

--------------------------------------------------------------------------------

## Overview

PRJ 542 is a client-side autonomous emergency response and women's safety platform aligned with UN Sustainable Development Goal 5 (Gender Equality). This engineering specification governs the end-to-end transformation of the PRJ 542 Progressive Web Application (PWA) and Express/Socket.io backend into a 100% offline-capable, standalone mobile safety monitoring system.

The system executes autonomous on-device motion threat analysis, secures local encrypted evidence vaults, manages device power and display wake states, coordinates hardware peripheral triggers (Web Bluetooth smartwatches on supported platforms), and provides non-blocking multi-protocol distress routing (local acoustic sirens, cellular `sms:` dispatch, and idempotent cloud synchronization upon network restoration).

--------------------------------------------------------------------------------

## The Problem

Women face immediate physical safety threats in environments where mobile data or Wi-Fi is unavailable (underground transit, transit dead-zones, remote regions, or intentional signal jamming). Existing safety platforms depend on continuous cloud network connectivity to execute server-side computer vision or stream distress alerts. When connectivity drops, existing tools fail silently or drop video evidence.

PRJ 542 solves this by decentralizing the safety pipeline directly onto mobile client hardware:
1. The app boots instantly in Airplane Mode via PWA Service Worker runtime caching and navigation-mode fallbacks.
2. Real-time visual and kinetic threat analysis runs locally on-device without cloud round-trips.
3. Continuous audio/video evidence is buffered into an encrypted client-side IndexedDB vault with initialization segment pinning and ID-targeted deletion.
4. Emergency alerts route through native cellular SMS with precise GPS telemetry, structured track suspension on OS context switch, and clean user-gesture resumption.

--------------------------------------------------------------------------------

## Goals

*   **G-1 (True Offline Cold Start)**: PWA cold-launches from the iOS Home Screen or Android Chrome home screen in complete Airplane Mode with zero network errors via Service Worker runtime caching and navigation-mode fallbacks.
*   **G-2 (On-Device Real-Time Threat Analysis)**: Downsampled 80x60 luminance matrix differencing runs at 4 FPS (250ms interval) fused with hardware accelerometer spikes to trigger threat escalation within < 500ms of kinetic impact.
*   **G-3 (Encrypted Evidence Vault & Key Persistence)**: Continuous 5-second video chunks (using `video/mp4` on iOS Safari and `video/webm` on Android Chrome) are encrypted with 256-bit AES-GCM via Web Crypto API using dynamic 16-byte random salts. A wrapped key blob is persisted in IndexedDB so evidence survives app backgrounding and phone restarts.
*   **G-4 (Bounded Storage & Container Preservation)**: Normal standby monitoring adheres to a rolling 2-minute circular FIFO buffer (max 24 chunks, ~35–40 MB). Chunk 0 (`init_segment`) is pinned permanently in IndexedDB to preserve container demuxer tables. Escalation to `THREAT` locks at most 36 chunks (T-30s to T+150s, ~50 MB) before falling back to snapshot mode to prevent iOS Safari quota exhaustion.
*   **G-5 (Staged SMS Dispatch & Clean Resumption)**: High-priority distress overlay presents a single-tap SMS trigger launching pre-formatted emergency coordinates (`13.0244, 77.6051` or Last-Known-Good GPS with status). Tapping SMS commits active video, cleanly suspends media tracks, and provides a single-tap re-arm overlay upon returning to the PWA.
*   **G-6 (Idempotent Backend Evidence Persistence)**: On network reconnect, pending incidents and encrypted video chunks automatically flush to `POST /api/v1/sync-offline-logs`. The backend persists video chunks in MongoDB `EvidenceChunk` collection before acknowledging HTTP 200, and client deletes *only* the transmitted record IDs.
*   **G-7 (Zero Backend/CV Regression)**: Express routes (`/api/v1/trigger-alert`, `/api/v1/scan-subnet`, `/api/v1/sync-offline-logs`), MongoDB models, and optical flow bindings in `cv_engine/detector.py` remain preserved and functional.

--------------------------------------------------------------------------------

## Non-Goals

*   **NG-1**: Native iOS Objective-C/Swift or Android Kotlin wrapper compilation (the target is strictly standards-compliant standalone PWA).
*   **NG-2**: Background camera capture when the mobile device screen is locked or PWA is backgrounded (hardware-blocked by iOS WebKit security policies).
*   **NG-3**: Server-side cloud video transcoding during zero-connectivity operation.
*   **NG-4**: Web Bluetooth on iOS Safari (unsupported by Apple WebKit; Web Bluetooth is Android Chrome only).

--------------------------------------------------------------------------------

## Critical User Journeys (CUJs)

### CUJ 1: Zero-Internet Cold Boot & Armed Standby
*   **Given**: User's mobile device (iPhone 15 or Android) is in Airplane Mode with zero cellular or Wi-Fi connectivity. The PWA was previously installed to the Home Screen.
*   **When**: User opens the PRJ 542 PWA from the Home Screen, enters a 4-digit session Vault PIN (`1234`), and taps "ARM AI GUARD".
*   **Then**: Service Worker serves cached application shell instantly without network requests. Screen Wake Lock is acquired. `DeviceMotionEvent.requestPermission()` is requested. Web Crypto derives an AES-GCM data key from a random 16-byte salt, wraps it, and stores it in `vault_auth`. Camera feed starts in rear-sensor mode (`facingMode: 'environment'`). MediaRecorder caches initialization chunk 0 (`init_segment`) and buffers 5-second video chunks into IndexedDB on a rolling 2-minute circular FIFO queue (max 24 chunks). The UI displays `● REC (INDEXEDDB - ENCRYPTED)`.

### CUJ 2: Sudden Physical Strike Escalation in Dead-Zone
*   **Given**: Active monitoring is armed in a cellular dead-zone.
*   **When**: An aggressor strikes or attempts to grab the phone, generating localized high-velocity frame motion (> 45.0 px/s in the 80x60 luminance matrix) and an accelerometer shock wave (> 2.0g) for 2 consecutive frames, or a severe impact (> 3.0g).
*   **Then**: The client-side threat engine escalates state to `THREAT`. All video chunks from T-30 seconds pre-strike through present are locked against FIFO eviction (up to max 36 locked chunks). Web Audio tactical siren sounds locally. A full-width high-contrast action banner appears: `🚨 THREAT DETECTED — TAP TO DISPATCH OFFLINE SMS SOS`.

### CUJ 3: Staged Native SMS Dispatch & Clean Resumption
*   **Given**: The PWA is in `THREAT` escalation mode with the SMS action banner visible.
*   **When**: The user taps the SMS banner.
*   **Then**: Active MediaRecorder chunk is flushed to IndexedDB and camera tracks are suspended. The native mobile Messages app opens with formatted OS URI (`sms:+919876543210&body=...` on iOS, `?body=` on Android) containing GPS coordinates or LKG fix. The user sends the SMS. Upon switching back to the PWA (`visibilitychange` to `visible`), a full-screen tap-to-resume banner allows the user to re-engage camera and wake lock cleanly without WebKit hardware collisions.

### CUJ 4: Disarming & Tactical Siren Silencing
*   **Given**: System is in `THREAT` or `MONITORING` state with tactical siren active.
*   **When**: User taps "DISARM", enters their 4-digit Vault PIN, and confirms.
*   **Then**: Tactical siren oscillator stops immediately. MediaRecorder stops. Camera tracks terminate (`track.stop()`). Screen Wake Lock is released. Vault key reference in RAM is cleared, and state transitions to `DISARMED`.

### CUJ 5: Automatic In-Flight Safe Sync on Network Restoration
*   **Given**: Stored incident logs and locked encrypted video chunks exist in local IndexedDB.
*   **When**: The user enters an area with connectivity, and the browser fires the `online` event.
*   **Then**: `syncStoredIncidents()` collects in-flight record IDs and POSTs payload to `/api/v1/sync-offline-logs`. The Express backend saves incidents and video chunks into MongoDB `Incident` and `EvidenceChunk` collections, returning `{ status: 'SUCCESS_ANCHORED', syncedCount: N, chunkCount: M }`. The client deletes *only* the matching record IDs from IndexedDB, preserving any new records created during the sync window.

--------------------------------------------------------------------------------

## Technical Plan (Architecture)

```
 ┌─────────────────────────────────────────────────────────────────────────────┐
 │                       MOBILE CLIENT ARCHITECTURE (PWA)                      │
 └─────────────────────────────────────────────────────────────────────────────┘
                                        │
     ┌──────────────────────────────────┼──────────────────────────────────┐
     ▼                                  ▼                                  ▼
┌──────────────┐              ┌───────────────────┐              ┌───────────────────┐
│ Web Sensors  │              │ On-Device Motion  │              │ Storage & Vault   │
│ & Lifecycles │              │  Threat Engine    │              │   (IndexedDB)     │
├──────────────┤              ├───────────────────┤              ├───────────────────┤
│• WakeLock API│              │• 80x60 Luminance  │              │• AES-GCM 256-bit  │
│• WebKit Track│─────Frames──▶│• 4 FPS (250ms)    │─────Threat──▶│• init_segment pin │
│  Cleanup     │              │• Velocity Metric  │   Trigger    │• Raw ArrayBuffer  │
│• DeviceMotion│              │• Tiered G-Force   │              │• Max 36 Locked    │
└──────────────┘              └───────────────────┘              └───────────────────┘
                                                                           │
                                  ┌────────────────────────────────────────┤
                                  ▼                                        ▼
                       ┌─────────────────────┐                  ┌─────────────────────┐
                       │  Offline Protocols  │                  │  Online Reconnect   │
                       ├─────────────────────┤                  ├─────────────────────┤
                       │• Staged SMS Banner  │                  │• Window 'online'    │
                       │• Web Audio Siren    │                  │• ID-Targeted Delete │
                       │• Disarm PIN Action  │                  │• POST sync-logs     │
                       └─────────────────────┘                  └─────────────────────┘
```

### 1. State Machine Specifications

```
                     ┌──────────────┐
                     │  DISARMED    │◀─────────────────────────────────────────┐
                     └──────────────┘                                          │
                            │ (User enters 4-digit PIN)                        │ (User taps DISARM
                            ▼                                                  │  + enters PIN)
                     ┌──────────────┐                                          │
                     │ ARMING (PIN) │                                          │
                     └──────────────┘                                          │
                            │ (Derive AES-GCM key, acquire WakeLock, req motion)│
                            ▼                                                  │
 ┌───────────────────▶ MONITORING   ◀──────────────────┐                       │
 │                    (IDLE / FIFO)                    │                       │
 │                          │                          │                       │
 │                          │ (Velocity > 35 px/s OR   │ (Timeout cooldown     │
 │                          │  Accel > 1.8g)           │  after 10s)           │
 │                          ▼                          │                       │
 │                   ┌──────────────┐                  │                       │
 │                   │   WARNING    │──────────────────┘                       │
 │                   └──────────────┘                                          │
 │                          │                                                  │
 │                          │ ((Velocity > 45 px/s AND Accel > 2.0g for 2 frames)
 │                          │  OR Accel > 3.0g OR Panic SOS)                   │
 │                          ▼                                                  │
 │                   ┌──────────────┐                                          │
 │                   │    THREAT    │──────────────────────────────────────────┤
 │                   └──────────────┘                                          │
 │                          │                                                  │
 │                          │ • Lock T-30s to T+150s chunks                    │
 │                          │ • Play Web Audio Siren                           │
 │                          │ • Show Staged SMS Action Banner                  │
 │                          ▼                                                  │
 │                   ┌──────────────┐                                          │
 └───────────────────│ SYNC_PENDING │──────────────────────────────────────────┘
                     └──────────────┘
                            │ (Network restored: window 'online')
                            ▼
                     ┌──────────────┐
                     │   SYNCING    │──▶ POST /api/v1/sync-offline-logs (ID-Targeted Delete)
                     └──────────────┘
```

### 2. Sensor Fusion & Threat Triggers
*   **Luminance Metric ($v$)**: Computed across downsampled 80x60 luminance matrix at 4 FPS ($\Delta t = 0.25\text{s}$):
    $$v = \frac{\sum_{i=1}^{4800} |Y_t[i] - Y_{t-1}[i]|}{4800 \cdot \Delta t}$$
*   **Accelerometer Magnitude ($g$)**:
    $$g = \frac{\sqrt{a_x^2 + a_y^2 + a_z^2}}{9.81}$$
*   **Trigger Rules**:
    - `WARNING`: $v > 35.0 \text{ px/s} \lor g > 1.8g$ (cooldown after 10 seconds).
    - `THREAT`: $(v > 45.0 \text{ px/s} \land g > 2.0g \text{ for 2 frames}) \lor g > 3.0g \lor \text{Panic SOS Button}$.

### 3. Cryptographic Architecture (`vaultCrypto.js`)
*   **Cipher**: AES-GCM 256-bit with dynamic 12-byte IV per chunk.
*   **Key Wrapping & Persistence**:
    - Random 16-byte salt generated per installation via `crypto.getRandomValues()`.
    - User 4-digit PIN derives Key Encryption Key (KEK) via PBKDF2 (SHA-256, 100,000 iterations).
    - A randomized 256-bit master AES-GCM data key is generated and wrapped by the KEK, stored in IndexedDB store `vault_auth`.
    - Key in memory can be reconstructed on app reload by entering the PIN, ensuring chunks remain decryptable across app backgrounding or restarts.
*   **Binary Storage**: Encrypted chunks are stored as native `ArrayBuffer` in IndexedDB, completely eliminating Base64 call stack overflow.

### 4. Containerization & IndexedDB Schema Architecture (`PRJ542_OfflineStore`, Version 2)
1.  **`incidents`**: KeyPath: `id` (auto-increment). Records `{ id, uuid, threatType, velocity, latitude, longitude, timestamp, status }`.
2.  **`evidence_chunks`**: KeyPath: `id` (auto-increment). Stores `{ id, uuid, timestamp, iv, ciphertext (ArrayBuffer), mimeType, isInitSegment, locked, size }`.
    - Chunk 0 (`isInitSegment = true`) is permanently pinned and never deleted by FIFO pruning.
    - Normal operation: Circular FIFO deletes oldest unlocked chunk when count > 24.
    - Threat operation: Locks chunks from T-30s to T+150s (max 36 locked chunks cap to prevent quota exhaustion).
3.  **`vault_auth`**: KeyPath: `key`. Stores `{ key: 'master', wrappedKey, salt, iv }`.

### 5. Service Worker Caching & iOS WebKit Safety
1.  **Runtime Caching (`public/sw.js`)**: Cache `prj542-v3` pre-caches core static assets. Dynamically intercepts and caches `/assets/.*` on successful GET. Navigation fallback to `/index.html` is strictly restricted to `request.mode === 'navigate'`, avoiding JavaScript syntax crash on offline chunk loads.
2.  **WebKit Lifecycle**:
    ```javascript
    // Explicit track stop before re-binding
    stream.getTracks().forEach(track => { track.stop(); stream.removeTrack(track); });
    videoRef.current.srcObject = null;
    ```
3.  **SMS Tap Flush**: Tapping the SMS action banner commits the active chunk, stops camera tracks, and navigates to `sms:`. `visibilitychange` to `visible` renders a tap-to-resume banner that cleanly re-acquires camera and wake lock via user activation.

--------------------------------------------------------------------------------

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `frontend/frontend/index.html` (Modify)
*   **Proposed Changes**: Inject `<link rel="manifest" href="/manifest.json">`, `<meta name="apple-mobile-web-app-capable" content="yes">`, `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`, and `<link rel="apple-touch-icon" href="/favicon.svg">`.

#### 2. `frontend/frontend/public/manifest.json` (Create)
*   **Proposed Changes**: Web App Manifest with `display: "standalone"`, `orientation: "portrait"`, `theme_color: "#0F172A"`, `background_color: "#0F172A"`, and `icons: [{ src: "/favicon.svg", type: "image/svg+xml", sizes: "any", purpose: "any maskable" }]`.

#### 3. `frontend/frontend/public/sw.js` (Modify)
*   **Proposed Changes**: Upgrade cache to `prj542-v3`. Implement runtime caching for `/assets/.*`. Restrict `/index.html` fallback to `event.request.mode === 'navigate'`. Bypass `/api/v1/` and socket.io.

#### 4. `frontend/frontend/src/vaultCrypto.js` (Create)
*   **Proposed Changes**: Export `deriveMasterKey(pin, salt)`, `encryptVideoChunk(blob, key)`, `decryptVideoChunk(chunk, key)`, and `wrapAndPersistKey(key, pin)`.

#### 5. `frontend/frontend/src/wasmEngine.js` (Modify)
*   **Proposed Changes**: Implement 80x60 luminance velocity differencing formula. Export `evaluateSensorThreat(velocity, accelMagnitude)` implementing tiered rules.

#### 6. `frontend/frontend/src/offlineStore.js` (Modify)
*   **Proposed Changes**: Upgrade to IndexedDB Version 2 (`incidents`, `evidence_chunks`, `vault_auth`). Implement FIFO buffer with chunk 0 pinning and max 36 locked chunk cap. Implement ID-targeted sync deletion (`POST /api/v1/sync-offline-logs`).

#### 7. `frontend/frontend/src/smsFallback.js` (Modify)
*   **Proposed Changes**: Export `getSMSUri(contacts, velocity, coords)` supporting iOS `&body=` and Android `?body=` with fallback `13.0244, 77.6051`.

#### 8. `frontend/frontend/src/App.jsx` (Modify)
*   **Proposed Changes**: Integrate Screen Wake Lock with `visibilitychange` re-arm overlay. Add Vault PIN Arm/Disarm modals. Add `DeviceMotionEvent.requestPermission()` call. Add 80x60 canvas loop. Add Web Audio tactical siren oscillator. Add staged SMS action banner with pre-flush track suspension.

#### 9. `backend/models/EvidenceChunk.js` (Create)
*   **Proposed Changes**: Mongoose schema for persistent video evidence chunks `{ chunkId, uuid, timestamp, mimeType, size, ciphertext, iv, createdAt }`.

#### 10. `backend/server.js` (Modify)
*   **Proposed Changes**: In `/api/v1/sync-offline-logs`, persist received `videoChunks` into MongoDB `EvidenceChunk` collection before returning `{ status: 'SUCCESS_ANCHORED', syncedCount: N, chunkCount: M }`.

--------------------------------------------------------------------------------

## Verification Plan

*   **PWA Cold Boot**: Build frontend (`npm run build`), launch preview in Airplane Mode, verify zero console errors and clean DOM render.
*   **Crypto & Fragment Playback**: Encrypt 5s chunk with PIN `1234`, verify raw ArrayBuffer in IDB, decrypt with PIN `1234`, verify valid playable MP4/WebM blob with prepended `init_segment`.
*   **ID-Targeted Sync & MongoDB Persistence**:
    ```bash
    curl -s -X POST http://127.0.0.1:5005/api/v1/sync-offline-logs \
      -H "Content-Type: application/json" \
      -d "{\"incidents\":[{\"threatType\":\"TEST_HAZARD\",\"latitude\":\"13.0244\",\"longitude\":\"77.6051\"}],\"videoChunks\":[{\"id\":101,\"uuid\":\"chunk-001\",\"timestamp\":1710000000000,\"mimeType\":\"video/mp4\",\"size\":150000,\"ciphertext\":\"dGVzdA==\",\"iv\":\"MTIzNA==\"}]}"
    ```
    Expected output: HTTP 200 `{ "status": "SUCCESS_ANCHORED", "syncedCount": 1, "chunkCount": 1 }`.
*   **Backend Alert Integration**:
    ```bash
    curl -s -X POST http://127.0.0.1:5005/api/v1/trigger-alert \
      -H "Content-Type: application/json" \
      -d "{\"threatType\":\"CV_MOTION_STRIKE\",\"latitude\":\"13.0244\",\"longitude\":\"77.6051\",\"velocity\":65.0}"
    ```
    Expected output: HTTP 200 `{ "success": true, "message": "Distress signal received, broadcasted live, and anchored.", "alertId": "..." }`.

--------------------------------------------------------------------------------

*Drafted & Resolved with EGM*
