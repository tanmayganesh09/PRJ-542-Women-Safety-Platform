# PRJ 542: Production-Ready Offline Safety & Evidence Platform

* **Author:** Tanmay (PRJ 542 Lead Autonomous Systems Engineer)
* **Date:** 2026-11-21

## Overview

PRJ 542 is a client-side autonomous emergency response and women's safety platform aligned with UN Sustainable Development Goal 5 (Gender Equality). This upgrade transforms the existing hybrid React 19/Vite PWA and Node.js Express backend into a 100% offline-capable, mobile-first emergency system capable of operating in zero-connectivity environments (such as remote areas or intentional cellular jamming/airplane mode) on iOS Safari Home Screen standalone PWAs and Android Chrome.

The system performs continuous on-device sensor analysis, buffers encrypted video/audio evidence into an IndexedDB vault, evaluates localized physical threat velocity, manages Screen Wake Locks, and triggers multi-protocol emergency dispatches (local sirens, BLE wearable triggers, native cellular SMS fallback, and idempotent cloud synchronization upon network restoration).

## Analysis (6-Lens Goldfish Review)

### 1. Contrarian / YAGNI Lens
- **Challenge**: Why run on-device optical flow and custom WebCrypto encryption when a simple emergency panic button with cellular SMS dispatch requires 95% less code?
- **Finding**: A manual panic button fails when the victim is suddenly struck, incapacitated, or their phone is snatched before they can reach the screen. Automated threat detection must run locally. However, running heavyweight computer vision models (YOLO, MediaPipe Pose) directly in mobile browser threads creates unacceptable battery drain and latency. Gating full threat escalation behind a downsampled 80x60 pixel-velocity differencing loop paired with hardware accelerometer impact triggers (> 2.5g) achieves the ideal balance of autonomy with minimal complexity.

### 2. Cost, Quota & Token Economics Lens
- **Challenge**: Continuous 5-second video recording in mobile IndexedDB can consume hundreds of megabytes within minutes, triggering browser storage eviction or out-of-memory crashes.
- **Finding**: A continuous recording stream at 1080p produces ~15–25 MB per minute. On iOS Safari, total IndexedDB quota per origin is constrained, and background storage pressure can cause data loss. The solution is an in-memory/IndexedDB rolling circular FIFO buffer capped at 2 minutes (max 24 five-second chunks, ~35–40 MB total). Non-threat standby chunks are discarded on a rolling basis. Only when a `WARNING` or `THREAT` event triggers are chunks locked and preserved permanently until synchronized to the backend.

### 3. UX & Developer Ergonomics Lens
- **Challenge**: The browser `sms:` URI protocol cannot silently dispatch SMS messages; it forces an OS-level context switch to the native Messages app, which requires user confirmation. If this redirect interrupts video recording, critical evidence is lost.
- **Finding**: The `sms:` redirect must never trigger a page navigation that tears down the `MediaRecorder` or Web Worker instances. The UI decouples threat detection from the SMS handoff: upon escalation, the local evidence buffer locks, the Web Audio tactical siren sounds, and a prominent, high-contrast action banner ("TAP TO DISPATCH OFFLINE SMS SOS") renders over the live viewfinder. Tapping it opens the pre-populated SMS compose sheet without unmounting the underlying PWA monitoring loop.

### 4. Migration & Backward Compatibility Lens
- **Challenge**: Will introducing the 80x60 client-side motion engine break the existing OpenCV Python detector (`cv_engine/detector.py`) or the Express server routes?
- **Finding**: Zero regression is preserved. All existing backend endpoints (`/api/v1/trigger-alert`, `/api/v1/scan-subnet`, and `/api/v1/sync-offline-logs`) remain intact. The Python OpenCV detector continues to post to `/api/v1/trigger-alert` during laptop/desktop monitoring. The client-side WASM engine acts as an autonomous local fallback when offline, posting to the same backend endpoints when network connectivity is present.

### 5. Observability & SRE Debuggability Lens
- **Challenge**: In a zero-internet scenario, errors and state transitions cannot be transmitted to external monitoring services (e.g., Sentry, Datadog). How do developers diagnose failed camera streams or dropped sync chunks?
- **Finding**: An internal circular event log is maintained in a dedicated IndexedDB object store (`telemetry_logs`). Every state transition (`IDLE` -> `WARNING` -> `THREAT`), camera sensor switch, WebLock release/acquire, and WebCrypto operation logs a structured timestamped record. When `/api/v1/sync-offline-logs` flushes on network reconnect, these diagnostic telemetry events accompany the incident payload.

### 6. Long-Term Tech Debt & Maintenance Lens
- **Challenge**: WebKit on iOS frequently updates its PWA isolation and autoplay policies, which can silently break camera feeds or Web Bluetooth bindings.
- **Finding**: Direct hardware coupling is encapsulated behind modular interface adapters. Camera track lifecycles are governed by an explicit cleanup state machine ensuring `track.stop()` is executed before re-acquisition. Service Worker cache versions (`CACHE_NAME = 'prj542-v3'`) are isolated from API routes to avoid stale network responses.

### 7. Inventive Catalyst (Contradiction Elimination)
- **Contradiction**: The system must record high-quality continuous video evidence for prosecution, but mobile devices lack the storage and compute to continuously encrypt and persist indefinite video offline.
- **Resolution (TRIZ Principle 15 - Dynamicity / Principle 10 - Prior Action)**: Dynamic bifurcation of video storage. Video is captured continuously in transient short-lived memory chunks (Prior Action). Only upon anomalous kinetic motion or threshold breach does the state machine promote transient chunks into encrypted, persistent archive records (Dynamicity), resolving storage bloat without losing pre-incident context.

## Goals vs. Non-Goals

### In-Scope Goals
- **True Offline PWA Cold Boot**: Complete service worker caching and manifest configuration allowing cold launch in Airplane Mode on iOS Safari (Add to Home Screen) and Android Chrome.
- **Screen Wake Lock & Background Safety**: Automatic acquisition of `navigator.wakeLock` with `visibilitychange` re-acquisition; graceful video track termination on screen sleep to prevent WebKit hardware panics, falling back to accelerometer monitoring.
- **Downsampled Client-Side Motion Engine**: 80x60 luminance matrix differencing and velocity scoring at 4 FPS (250ms cadence) in `wasmEngine.js` fused with `devicemotion` acceleration thresholding (> 2.5g).
- **Encrypted Evidence Vault**: Session-keyed 256-bit AES-GCM encryption for stored video blobs using PBKDF2 key derivation from a 4-digit session Vault PIN held in memory.
- **Circular FIFO Video Buffer**: 2-minute rolling window (max 24 five-second chunks) during standby, locking T-30s pre-incident footage permanently upon escalation.
- **Staged Non-Blocking SMS SOS**: High-contrast action banner triggering pre-filled `sms:` URI with GPS coordinates (`13.0244, 77.6051` baseline fallback) without unmounting the recorder.
- **Idempotent Background Synchronization**: Automatic, deduplicated upload of queued incidents, video chunks, and diagnostic logs to `POST /api/v1/sync-offline-logs` upon network restoration.
- **Zero Regression**: Full preservation of Express backend routes, MongoDB models, and `cv_engine/detector.py` bindings.

### Out-of-Scope Non-Goals
- Native App Store distribution (avoiding Apple App Store / Google Play review cycles; strictly targeting standards-compliant PWA).
- Cloud-based video transcoding or real-time WebRTC streaming during zero-connectivity operation.
- Server-side SMS gateway integration (e.g., Twilio) during offline mode; cellular dispatch relies directly on device SIM.
- Multi-user chat or non-emergency community social feeds.

## Alternatives Weighed

1. **Continuous 1080p Video Persistence to IndexedDB**
   - *Rejected by author*: Exceeds mobile browser storage quotas within 20–30 minutes, leading to silent eviction of previously recorded evidence or browser crashes.
2. **Heavyweight Client-Side Neural Networks (MediaPipe / TensorFlow.js)**
   - *Rejected by author*: Induces severe thermal throttling and battery depletion on mobile devices within minutes; optical flow on an 80x60 luminance matrix fused with accelerometer triggers achieves required responsiveness with < 5% CPU overhead.
3. **Hardcoded or LocalStorage Encryption Keys**
   - *Rejected by author*: Offers zero security if the physical phone is stolen or inspected; session-derived PBKDF2/AES-GCM keys held strictly in memory ensure stored blobs remain unreadable without the session PIN.
4. **Immediate Full-Page Redirect to `sms:` URI on Threat Escalation**
   - *Rejected by author*: Halts client-side MediaRecorder loops and unmounts the camera preview; replaced with an in-situ non-blocking action banner that preserves active recording.

## Key Decisions & Staging for Next Steps

1. **Screen Management**: `navigator.wakeLock.request('screen')` active during monitoring; `track.stop()` executed on `document.visibilityState === 'hidden'`.
2. **Motion Gating**: 80x60 luminance differencing at 250ms intervals; escalation triggered if pixel velocity exceeds threshold or accelerometer magnitude exceeds 2.5g.
3. **Vault Security**: Web Crypto `AES-GCM` 256-bit with PBKDF2 key derivation (100,000 iterations SHA-256) using a 4-digit session Vault PIN.
4. **Buffer Policy**: 24-chunk (2-minute) FIFO queue in IndexedDB; incident escalation permanently locks all chunks from current index minus 6 chunks (T-30 seconds).
5. **SMS Staging**: Audio siren + BLE vibration + non-blocking overlay banner launching `sms:` URI without interrupting ongoing recording.
6. **Handoff**: Feed this concept brief into `docs/designs/design_draft.md` via `/egm:egm-draft`.
