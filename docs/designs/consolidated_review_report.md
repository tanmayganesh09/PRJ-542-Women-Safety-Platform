# Consolidated 5-Stage Goldfish Review Report

**Target Document:** `docs/designs/design_draft.md`  
**Review Stages:** Stage 5 (Initial Zoom Out), Stage 6 (Comprehension), Stage 7 (Critic), Stage 9 (Implementation Readiness)  
**Date:** 2026-11-23  

---

## Executive Summary of Findings

The zero-context Goldfish review swarm identified **4 Blockers**, **6 Majors**, and **3 Nits** across the draft specification. While the overarching decentralized architecture (Screen Wake Lock, downsampled 80x60 luminance matrix differencing, and staged non-blocking SMS SOS) is solid, critical failure modes exist in video chunk playback, cryptographic key persistence on iOS PWA backgrounding, backend video chunk dropping, and storage exhaustion during prolonged offline states.

---

## 🔴 Blockers (Must Fix Before Code Modification)

### B-1: Broken Video Chunk Playback from Fragmented MP4 in Circular Buffer
* **Location:** `design_draft.md` (Lines 33, 163–167, 174–176, 219)
* **Finding:** On iOS Safari, `MediaRecorder` with `video/mp4` generates ISO-BMFF container initialization boxes (`ftyp` and `moov`) **only in the initial chunk (chunk 0)**. Subsequent 5-second chunks contain only delta movie fragments (`moof` and `mdat`). In a rolling 2-minute circular FIFO buffer, once chunk 0 is pruned, all subsequent chunks lack initialization headers and become unplayable and corrupt upon decryption or synchronization.
* **Remediation:**
  1. Cache the initialization segment (`chunk 0`'s container header) permanently in a dedicated IndexedDB record (`init_segment`).
  2. When exporting, previewing, or syncing fragmented chunks, prepend the cached `init_segment` to fragments, or assemble into a playable MP4 stream upon threat locking.

### B-2: In-Memory Session Key Destruction on Mobile PWA Backgrounding / Reboot
* **Location:** `design_draft.md` (Lines 33, 60–61, 71, 75, 169–170, 237–238)
* **Finding:** The specification derives the 256-bit AES-GCM key from a 4-digit PIN via PBKDF2 and stores it strictly in volatile RAM, stating it is cleared on disarming and never stored. On mobile devices (particularly iOS standalone PWAs), backgrounding the app (such as when switching to native Messages during SMS dispatch), memory pressure, or phone reboots immediately purges volatile RAM. All previously recorded encrypted video chunks in IndexedDB become permanently irretrievable.
* **Remediation:**
  Store the derived AES-GCM key inside IndexedDB using the Web Crypto non-exportable key flag (`extractable: false`), encrypted under a Key Encryption Key (KEK) derived from the user PIN, or allow re-entry of the PIN to derive the key upon app resume.

### B-3: Backend `server.js` Drops Synced Video Chunks (Silent Evidence Loss)
* **Location:** `backend/server.js` (Lines 77–109) & `design_draft.md` (Target File 8)
* **Finding:** In `backend/server.js`, `POST /api/v1/sync-offline-logs` extracts `{ incidents, videoChunks } = req.body`. It loops through and saves `incidents` to MongoDB, but only logs `videoChunks.length` and **never stores the video chunks in MongoDB or on disk**. The endpoint returns HTTP 200 `{ status: 'SUCCESS_ANCHORED' }`, causing the client to clear its local IndexedDB store. All recorded video evidence is permanently destroyed.
* **Remediation:**
  Create a dedicated Mongoose schema (`EvidenceChunk`) or disk/grid storage in `backend/server.js` to persist uploaded video chunk payloads (metadata, IV, and encrypted ciphertext) before returning HTTP 200.

### B-4: Contradiction in Camera Recording Behavior During Native SMS Dispatch
* **Location:** `design_draft.md` (Lines 35, 67, 71, 195–197)
* **Finding:** The document claims in Goal G-5 and CUJ 2/3 that camera recording continues "uninterrupted" when launching native SMS. However, Section 4.3 explicitly mandates that when `document.visibilityState === 'hidden'`: "Stop active MediaStreamTracks and suspend MediaRecorder." On iOS Safari and Android Chrome, opening the `sms:` URI forces a visibility transition to `hidden`.
* **Remediation:**
  Correct the specification to state that tapping the SMS banner immediately stops the active video chunk, commits it to IndexedDB, and suspends the stream before the OS context switch. When the user returns to the PWA (`visibilitychange` to `visible`), the camera and recorder automatically re-initialize cleanly.

---

## 🟡 Majors (Must Resolve for Operational Readiness)

### M-1: Storage Quota Exhaustion During Prolonged Offline Threat
* **Location:** `design_draft.md` (Lines 34, 144–146, 175–177, 216–220)
* **Finding:** Chunks recorded after threat escalation are marked `locked = true` and exempt from FIFO pruning. If a user remains in a dead zone for several hours, locked chunks accumulate until triggering an unhandled browser `QuotaExceededError`.
* **Remediation:**
  Enforce a hard post-escalation retention cap (e.g., maximum 36 locked chunks = 3 minutes of high-priority footage from T-30s to T+150s). After 3 minutes, automatically transition to low-bandwidth 1 FPS JPEG snapshot buffering.

### M-2: Missing `index.html` from Implementation Plan
* **Location:** `design_draft.md` (Target Files, Lines 247–286)
* **Finding:** `frontend/frontend/index.html` lacks `<link rel="manifest" href="/manifest.json">`, apple-mobile-web-app meta tags, and touch icons. Without updating `index.html`, iOS Safari and Chrome will not enable standalone PWA mode.
* **Remediation:**
  Add `frontend/frontend/index.html` to Target Files to inject manifest links and mobile fullscreen meta tags.

### M-3: Discrepant Threat Trigger Thresholds and Sensor Fusion Logic
* **Location:** `design_draft.md` (Goal G-2, CUJ 2, State Machine Lines 126–135)
* **Finding:** G-2 implies simultaneous fusion (AND), CUJ 2 requires > 45 px/s AND > 2.5g, and the State Machine specifies OR conditions (> 50 px/s OR > 2.5g).
* **Remediation:**
  Standardize on unambiguous tiered rules:
  - `WARNING`: Velocity > 35.0 px/s OR Accel > 1.8g (cooldown after 10s).
  - `THREAT`: (Velocity > 45.0 px/s AND Accel > 2.0g) OR (Accel > 3.0g severe impact) OR Manual Panic Override.

### M-4: Base64 String Conversion Call Stack Overflow on Video Chunks
* **Location:** `design_draft.md` (Lines 160–166)
* **Finding:** Encoding 1.5MB video chunk ArrayBuffers using `String.fromCharCode(...new Uint8Array(buffer))` throws `RangeError: Maximum call stack size exceeded`.
* **Remediation:**
  Store encrypted `ArrayBuffer` / `Blob` payloads natively in IndexedDB without stringifying. Use chunked streaming or FileReader `readAsDataURL` when transmitting over JSON during sync.

### M-5: iOS Safari `DeviceMotionEvent.requestPermission()` Missing
* **Location:** `design_draft.md` (Target File 4 & 7)
* **Finding:** On iOS 13+ Safari, `devicemotion` events require explicit user permission requested from a user activation handler. Without calling `DeviceMotionEvent.requestPermission()`, accelerometer events are silently muted on iPhone 15.
* **Remediation:**
  Invoke `DeviceMotionEvent.requestPermission()` inside the user gesture handler that arms the safety monitor.

### M-6: Missing Disarm Transition & Siren Silencing
* **Location:** `design_draft.md` (State Machine, Lines 116–152)
* **Finding:** The state machine provides no transition from `THREAT` or `MONITORING` back to `DISARMED`, leaving the tactical siren playing indefinitely with no user cancellation mechanism.
* **Remediation:**
  Add a PIN-authenticated "DISARM / CANCEL ALARM" action in the UI that silences the Web Audio oscillator, unlocks the wake lock, and transitions the state machine back to `DISARMED`.

---

## 🟢 Nits (Code Quality & Documentation Alignment)

### N-1: Module Name `wasmEngine.js` vs. JavaScript Implementation
* **Finding:** The file is named `wasmEngine.js` but executes standard JavaScript canvas math and DOM events. Clarify in code comments that it serves as the browser-native spatial helper interface.

### N-2: Document Boundary with `cv_engine/detector.py`
* **Finding:** Clarify in the architecture overview that `cv_engine/detector.py` is an external laptop/desktop optical flow agent communicating over HTTP, distinct from the mobile PWA on-device engine.

### N-3: UI Geolocation & Emergency Contacts Setup
* **Finding:** Provide user-configurable emergency phone contacts in UI settings with fallback to `+919876543210`.

---

## Traceability & Action Plan

| Finding ID | Severity | File Affected | Action Required |
| :--- | :--- | :--- | :--- |
| **B-1** | 🔴 Blocker | `offlineStore.js`, `App.jsx` | Cache MP4 `init_segment` and prepend to fragments |
| **B-2** | 🔴 Blocker | `vaultCrypto.js`, `offlineStore.js` | Store non-exportable CryptoKey in IndexedDB wrapped by PIN KEK |
| **B-3** | 🔴 Blocker | `backend/server.js`, `models/Incident.js` | Persist uploaded `videoChunks` into MongoDB storage |
| **B-4** | 🔴 Blocker | `design_draft.md`, `App.jsx` | Flush chunk on SMS click; resume camera cleanly on `visible` |
| **M-1** | 🟡 Major | `offlineStore.js` | Cap post-threat locked chunks at 36 chunks (3 minutes) |
| **M-2** | 🟡 Major | `frontend/frontend/index.html` | Add manifest link, apple-touch-icon, and PWA mobile meta tags |
| **M-3** | 🟡 Major | `wasmEngine.js`, `App.jsx` | Standardize tiered motion & accelerometer fusion rules |
| **M-4** | 🟡 Major | `vaultCrypto.js`, `offlineStore.js` | Store raw ArrayBuffers in IndexedDB, avoiding Base64 stack overflow |
| **M-5** | 🟡 Major | `App.jsx` | Trigger `DeviceMotionEvent.requestPermission()` on arm gesture |
| **M-6** | 🟡 Major | `App.jsx` | Add PIN-authenticated disarm action to silence siren and reset |
| **N-1..3** | 🟢 Nit | `wasmEngine.js`, `design_draft.md` | Minor documentation and settings refinements |
