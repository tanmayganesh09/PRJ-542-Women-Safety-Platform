# Goldfish Annotated Review Report

**Target:** `docs/designs/design_draft.md` (`full file`)  
**Status:** resolved (All Blockers and Majors Applied to Locked Specification)  
**Date:** 2026-11-23  

---

## Prioritized Findings & AI Resolutions

### B-1: Broken Video Chunk Playback from Fragmented MP4 in Circular Buffer [`egm-design`] - Severity: Blocker
* **Affected Scope:** `design_draft.md` (Lines 33, 163–167, 174–176, 219)
* **Discrepancy Description:** On iOS Safari, `MediaRecorder` with `video/mp4` outputs container initialization boxes (`ftyp` + `moov`) only in chunk 0. Subsequent 5s chunks contain only delta movie fragments (`moof` + `mdat`). In a circular FIFO buffer where chunk 0 is pruned, all subsequent chunks lack headers and are unplayable upon decryption or synchronization.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Without the initialization segment, decrypted video evidence is unplayable by media players, forensic investigators, or courtroom prosecutors, directly undermining the platform's primary purpose.
* **Proposed Edit:**
  * Update `offlineStore.js` and `App.jsx`: Cache `chunk 0`'s container initialization segment in an IndexedDB record (`init_segment`). On export, sync, or preview, prepend `init_segment` to delta chunks or concatenate them into a continuous MP4 stream.

---

### B-2: In-Memory Session Key Destruction on Mobile Lifecycle [`egm-design`, `egm-comprehension`] - Severity: Blocker
* **Affected Scope:** `design_draft.md` (Lines 33, 60–61, 71, 75, 169–170, 237–238)
* **Discrepancy Description:** Storing the 256-bit AES-GCM session key strictly in volatile memory means any iOS app backgrounding (including during SMS dispatch), phone reboot, or memory reclamation immediately destroys the key. All previously recorded encrypted video chunks in IndexedDB become permanently lost and irretrievable.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Evidence must survive OS app suspension or battery death. Storing an encrypted key wrapper in IndexedDB bound by the user's PIN preserves security while preventing catastrophic data loss.
* **Proposed Edit:**
  * Update `vaultCrypto.js` and `offlineStore.js`: Store a key wrapping blob in IndexedDB (`vault_auth`) containing an encrypted AES-GCM data key wrapped by a Key Encryption Key (KEK) derived from the user PIN. Allow re-entry of PIN upon session restore to unlock the key.

---

### B-3: Backend `server.js` Drops Synced Video Chunks [`egm-design`] - Severity: Blocker
* **Affected Scope:** `backend/server.js` (Lines 77–109) & `design_draft.md` (Target File 8)
* **Discrepancy Description:** In `backend/server.js`, `POST /api/v1/sync-offline-logs` extracts `{ incidents, videoChunks } = req.body`. It saves incidents to MongoDB, but only logs `videoChunks.length` and never persists video chunks to disk or database. The backend returns HTTP 200 `{ status: 'SUCCESS_ANCHORED' }`, causing the client to clear local IndexedDB. All video evidence is wiped permanently.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Client IndexedDB deletion without server-side video persistence causes silent, irreversible data loss.
* **Proposed Edit:**
  * Create `backend/models/EvidenceChunk.js` and update `backend/server.js` `/api/v1/sync-offline-logs` to persist each received chunk payload into MongoDB before returning HTTP 200 `{ status: 'SUCCESS_ANCHORED' }`.

---

### B-4: Contradiction in Video Recording Behavior During Native SMS Dispatch [`egm-comprehension`, `egm-design`] - Severity: Blocker
* **Affected Scope:** `design_draft.md` (Lines 35, 67, 71, 195–197)
* **Discrepancy Description:** Goal G-5 claims video recording continues "uninterrupted" when launching SMS. However, Section 4.3 mandates stopping active `MediaStreamTrack`s on `document.visibilityState === 'hidden'`. On iOS Safari and Android Chrome, opening `sms:` transitions the page to `hidden`.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Claiming background video recording continues when the OS camera subsystem is killed by the platform leads to flawed developer assumptions.
* **Proposed Edit:**
  * Update `design_draft.md` and `App.jsx`: State that tapping the SMS banner immediately commits the current video chunk to IndexedDB, stops the stream before opening native Messages, and re-acquires the camera and wake lock cleanly upon return via `visibilitychange`.

---

### M-1: Storage Quota Exhaustion During Prolonged Offline Threat [`egm-comprehension`, `egm-zoom-out`] - Severity: Major
* **Affected Scope:** `design_draft.md` (Lines 34, 144–146, 175–177, 216–220)
* **Discrepancy Description:** Post-escalation chunks are marked `locked = true` and exempt from FIFO pruning. In an extended dead zone, locked chunks accumulate until triggering an unhandled browser `QuotaExceededError`.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** A storage crash halts the application entirely.
* **Proposed Edit:**
  * Update `offlineStore.js`: Enforce a maximum post-escalation retention cap of 36 locked video chunks (3 minutes of continuous footage from T-30s to T+150s). After 3 minutes, transition to low-rate 1 FPS JPEG snapshot capture to prevent quota exhaustion.

---

### M-2: Missing `index.html` from Target Implementation Files [`egm-implementation-readiness`] - Severity: Major
* **Affected Scope:** `design_draft.md` (Target Files, Lines 247–286)
* **Discrepancy Description:** `frontend/frontend/index.html` lacks `<link rel="manifest" href="/manifest.json">`, apple-mobile-web-app meta tags, and touch icons. Without updating `index.html`, iOS Safari and Chrome will not enable standalone PWA mode.
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:**
  * Add `frontend/frontend/index.html` to Target Files to inject manifest links and mobile fullscreen meta tags.

---

### M-3: Discrepant Threat Trigger Thresholds and Sensor Fusion Logic [`egm-comprehension`] - Severity: Major
* **Affected Scope:** `design_draft.md` (Goal G-2, CUJ 2, State Machine Lines 126–135)
* **Discrepancy Description:** Conflicting definitions of threat triggers (AND vs OR; 45 px/s vs 50 px/s).
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:**
  * Standardize tiered rules:
    - `WARNING`: Velocity > 35.0 px/s OR Accel > 1.8g (cooldown after 10s).
    - `THREAT`: (Velocity > 45.0 px/s AND Accel > 2.0g) OR (Accel > 3.0g severe shock) OR Manual Panic Override.

---

### M-4: Base64 String Conversion Stack Overflow on Video Chunks [`egm-implementation-readiness`] - Severity: Major
* **Affected Scope:** `design_draft.md` (Lines 160–166)
* **Discrepancy Description:** `btoa(String.fromCharCode(...new Uint8Array(chunk)))` on 1.5MB buffers causes `RangeError: Maximum call stack size exceeded`.
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:**
  * Store raw `Blob` or `ArrayBuffer` directly in IndexedDB. Use chunked streaming or FileReader `readAsDataURL` during network sync.

---

### M-5: iOS Safari `DeviceMotionEvent.requestPermission()` Missing [`egm-implementation-readiness`] - Severity: Major
* **Affected Scope:** `design_draft.md` (Target Files 4 & 7)
* **Discrepancy Description:** On iOS 13+ Safari, `devicemotion` events require explicit user permission requested from a user activation handler.
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:**
  * Invoke `DeviceMotionEvent.requestPermission()` inside the user gesture handler that arms the safety monitor.

---

### M-6: Missing Disarm Transition & Siren Silencing [`egm-comprehension`, `egm-implementation-readiness`] - Severity: Major
* **Affected Scope:** `design_draft.md` (State Machine, Lines 116–152)
* **Discrepancy Description:** The state machine provides no transition from `THREAT` or `MONITORING` back to `DISARMED`.
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:**
  * Add a PIN-authenticated "DISARM / CANCEL ALARM" action in the UI that silences the Web Audio oscillator, unlocks the wake lock, and transitions the state machine back to `DISARMED`.

---

### N-1..3: Minor Documentation & Setting Alignments
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:** Document `wasmEngine.js` as the browser-native spatial helper, clarify `cv_engine/detector.py` role as external desktop agent, and add emergency contact setting in PWA UI.
