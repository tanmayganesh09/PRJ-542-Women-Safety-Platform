# Comprehension Audit: PRJ 542 Offline Safety & Evidence Platform

**Target File:** `docs/designs/design_draft.md`  
**Auditor Persona:** egm-comprehension (Naive Reader / Zero Assumed Institutional Knowledge)

---

## 1. Paraphrase

### What this proposes (Executive Summary)
This design specification transforms an existing client-server safety application into a 100% offline-first Progressive Web Application (PWA) to protect individuals in environments lacking cellular data or Wi-Fi (such as underground transit or dead zones). The application boots without connectivity via Service Worker caching, analyzes camera motion and accelerometer shockwaves locally on-device, and stores encrypted 5-second video chunks into a local IndexedDB circular FIFO buffer. In the event of a physical threat, the system locks relevant video evidence from T-30 seconds onward, sounds an acoustic alarm, presents a single-tap cellular SMS emergency dispatch link containing GPS coordinates, and automatically synchronizes locked evidence to the backend once connectivity is re-established.

### How the existing system works, per this document (Technical Mechanics)
The system coordinates an on-device client runtime with a Node.js/Express backend through explicit data structures, algorithms, and state transitions:
* **State Machine:** Governs progression across `DISARMED` ➔ `ARMING (PIN)` ➔ `MONITORING (IDLE / FIFO)` ➔ `WARNING` (cooldown after 10s) ➔ `THREAT` ➔ `SYNC_PENDING` ➔ `SYNCING` (upon window `online`) ➔ `MONITORING`.
* **Data Structures:** Client storage uses an IndexedDB database (`PRJ542_OfflineStore`, v2) containing three stores: `incidents` (`{ id, threatType, velocity, latitude, longitude, timestamp, status }`), `evidence_chunks` (`EncryptedChunkPayload`: `{ id, timestamp, iv, ciphertext, mimeType, locked, size }`), and `telemetry_logs`. The backend responds to synchronization with `{ status: 'SUCCESS_ANCHORED', syncedCount: N }`.
* **Algorithms & Lifecycles:** Motion threat analysis downsamples camera frames to an 80x60 luminance matrix at 4 FPS (250ms cadence) to compute pixel velocity, gated against 3-axis accelerometer magnitude ($\sqrt{x^2 + y^2 + z^2} > 2.5g$). Encryption uses 256-bit AES-GCM with dynamic 12-byte IVs per chunk, derived in RAM via PBKDF2 (SHA-256, 100,000 iterations) from an ephemeral 4-digit PIN. Evidence FIFO maintains at most 24 chunks (~2 minutes) during normal operation, switching to permanent retention (`locked = true`) for all chunks within $T - 30\text{s}$ upon threat escalation. Hardware lifecycles manage WebKit track disposal and Screen Wake Lock re-acquisition on visibility transitions.

---

## 2. Findings (Clarity Gaps, Inconsistencies & Missing Preconditions)

### Finding 1: Discrepant Threat Trigger Thresholds and Sensor Fusion Logic
* **Severity:** Major
* **Affected Scope:** Goal G-2 (Line 32), CUJ 2 (Line 65), State Machine (Lines 126–135), and Section 4 Target Files (Line 269).
* **Discrepancy Description & Rationale:**
  The document provides conflicting definitions of the conditions required to escalate into `THREAT`:
  1. *Goal G-2 (Line 32)* states motion differencing is "fused with hardware accelerometer spikes (> 2.5g) to trigger threat escalation within < 500ms".
  2. *CUJ 2 (Line 65)* requires simultaneous high-velocity motion (`> 45.0 px/s`) **AND** an accelerometer shock wave (`> 2.5g`).
  3. *State Machine (Lines 126–135)* specifies an **OR** condition for both transitions: `WARNING` triggers if Velocity > 35 px/s **OR** Accel > 2.0g; `THREAT` triggers if Velocity > 50 px/s **OR** Accel > 2.5g **OR** Panic SOS.
  
  A developer implementing `wasmEngine.js` cannot determine whether threat escalation requires multi-sensor fusion (logical AND) or independent tripping (logical OR), nor whether the threat velocity threshold is 45.0 px/s or 50.0 px/s.

---

### Finding 2: Contradiction in Camera Recording Behavior During Native SMS Dispatch
* **Severity:** Major
* **Affected Scope:** Goal G-5 (Line 35), CUJ 2/3 (Lines 67, 71), and Section 4.3 (Lines 195–197).
* **Discrepancy Description & Rationale:**
  * Goal G-5 states the SMS trigger launches "without unmounting active `MediaRecorder` video streams", and CUJ 2/3 state "Camera recording continues uninterrupted" and "PWA session remains active in the background".
  * However, Section 4.3 explicitly mandates that when `document.visibilityState === 'hidden'`: "Stop active MediaStreamTracks and suspend MediaRecorder."
  
  On mobile OS platforms (particularly iOS Safari), navigating to an `sms:` deep link inevitably transitions the browser window to `document.visibilityState === 'hidden'`. Under the rules of Section 4.3, MediaStreamTracks are immediately stopped and MediaRecorder is suspended. The document must clarify that recording is intentionally suspended while in the SMS app and resumed upon returning to the PWA via `visibilitychange`, rather than claiming recording continues uninterrupted in the background.

---

### Finding 3: Storage Exhaustion Precondition During Prolonged Offline Threat State
* **Severity:** Major
* **Affected Scope:** Goal G-4 (Line 34), Section 3 (Lines 175–177), Section 1 (Lines 144–146), and Alternative A (Lines 216–220).
* **Discrepancy Description & Rationale:**
  The circular buffer is designed to cap memory usage at 24 chunks (~40 MB) by purging the oldest unlocked chunk. However, upon threat escalation, all chunks from $T - 30\text{s}$ through the present are marked `locked = true`.
  
  If a user experiences a threat while in an extended dead zone (e.g., a subway or rural area without signal for several hours), the app remains in `THREAT` / `SYNC_PENDING` and continues recording locked chunks that are immune to FIFO purging. This directly violates the premise of Alternative A (Lines 216–220), triggering a browser `QuotaExceededError` or total storage eviction. The document must define an upper bound on locked chunk storage, an incident duration cutoff, or an eviction priority policy for locked evidence when storage is constrained.

---

### Finding 4: Missing PIN Lifecycle and Validation Mechanics
* **Severity:** Major
* **Affected Scope:** Section 2 (Cryptographic Architecture, Lines 154–170), CUJ 1 (Line 60), and Non-Functional Requirements (Line 237).
* **Discrepancy Description & Rationale:**
  The design specifies deriving a 256-bit AES-GCM session key in volatile memory from a 4-digit PIN via PBKDF2 with an app-scoped static salt, noting that the key is zeroed upon disarming and never stored.
  
  However, the document does not explain how a PIN is registered or verified:
  1. If a user arms the device with PIN `1234`, how does the app verify whether the entered PIN is correct when disarming?
  2. If the user closes the app and later re-opens it to inspect encrypted evidence, how does the app validate whether an entered PIN is authentic before attempting decryption?
  
  Without a stored cryptographic verifier (e.g., a salt + hash verification token or encrypted canary block), an invalid PIN cannot be detected until `decryptVideoChunk` throws an uncaught AES-GCM authentication tag mismatch (`OperationError`). The document must specify the enrollment and verification protocol for the Vault PIN.

---

### Finding 5: Undefined / Hand-Waved Web Bluetooth (BLE) Peripheral Integration
* **Severity:** Major
* **Affected Scope:** Overview (Line 13), CUJ 2 (Line 66), Technical Architecture Diagram (Line 106), and Section 5 (Detailed Implementation Plan).
* **Discrepancy Description & Rationale:**
  The specification references "Web Bluetooth smartwatches" (Line 13), "BLE wearable trigger vibrates" (Line 66), and "BLE Peripheral SOS" (Line 106).
  
  However:
  * None of the 8 target files in the Detailed Implementation Plan (`App.jsx`, `wasmEngine.js`, etc.) include BLE code or `navigator.bluetooth` GATT subscriptions.
  * No GATT service UUID, characteristic, reconnection strategy, or permission model is documented.
  * Mobile Safari on iOS does not natively support the Web Bluetooth API.
  
  For a fresh reader, the BLE peripheral is a phantom feature without an architectural contract or implementation specification.

---

### Finding 6: Unexplained Server-Side Python Dependency (`cv_engine/detector.py`)
* **Severity:** Nit
* **Affected Scope:** Goal G-7 (Line 37) and Target File 8 (Line 283).
* **Discrepancy Description & Rationale:**
  Goal G-7 mandates preserving "optical flow bindings in `cv_engine/detector.py`". In an architecture centered entirely on an offline-first PWA executing on-device motion differencing in the browser, the document never defines what `cv_engine/detector.py` is, where it executes, how it connects to the Express backend, or why server-side optical flow bindings exist if threat analysis is performed client-side.

---

### Finding 7: Ambiguous Module Naming for `wasmEngine.js`
* **Severity:** Nit
* **Affected Scope:** Target File 4 (`frontend/frontend/src/wasmEngine.js`, Lines 267–270).
* **Discrepancy Description & Rationale:**
  The file is named `wasmEngine.js`, suggesting WebAssembly compiled binaries (e.g., from Rust, C++, or Emscripten). However, the implementation specifies standard JavaScript canvas pixel differencing (`processDownsampledFrame`) and standard DOM `devicemotion` event handling. A new team member will look for WASM compilation toolchains and build targets that do not exist.

---

### Finding 8: Undefined UI Status Token `CHAIN_ANCHORED`
* **Severity:** Nit
* **Affected Scope:** CUJ 4 (Line 76).
* **Discrepancy Description & Rationale:**
  CUJ 4 states that on sync success, the UI audit trail updates to `CHAIN_ANCHORED`, whereas the backend returns `{ status: 'SUCCESS_ANCHORED' }` and the IndexedDB schema uses `status`. The term `CHAIN` implies a blockchain or hash-chain linked structure, neither of which is defined anywhere in the technical plan.

---

### Finding 9: Unstated Geolocation and Emergency Contact Configuration Preconditions
* **Severity:** Nit
* **Affected Scope:** CUJ 3 (Line 71), Section 5 (Line 209), and Target File 6 (Line 277).
* **Discrepancy Description & Rationale:**
  The design specifies hardcoded coordinates (`13.0244, 77.6051`) and an emergency phone number (`+919876543210`). The document does not describe the setup flow for configuring custom emergency contacts, nor does it specify the primary GPS acquisition workflow (`navigator.geolocation.getCurrentPosition`) or its permission denial fallback mechanics.
