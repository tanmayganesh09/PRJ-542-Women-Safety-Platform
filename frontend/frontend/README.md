# PRJ 542 Progressive Web Application (PWA)

## Overview
Offline-first React 19 / Vite 8 PWA delivering client-side autonomous hazard detection, single-tap camera sensor switching, continuous offline evidence recording, Web Bluetooth wearable pairing, and multi-protocol distress routing.

## Interface
- `App` (`src/App.jsx`): Root UI component managing monitoring views, telemetry metrics, manual panic overrides, and the multi-protocol emergency event pipeline.
- `initDB()`, `saveIncidentOffline(data)`, `getUnsyncedIncidents()`, `syncStoredIncidents()` (`src/offlineStore.js`): IndexedDB storage wrapper managing offline incident queues and continuous 5-second video chunks.
- `triggerSMSFallback(emergencyContacts, velocity, coords)` (`src/smsFallback.js`): Triggers native cellular `sms:` URI formatted with emergency alert text and Google Maps GPS coordinates with guaranteed fallback (`13.0244, 77.6051`).
- `processFrameWasm(prevPixels, currentPixels)` (`src/wasmEngine.js`): Browser-native spatial motion analysis calculating pixel intensity delta energy across consecutive sampled frames.
- Service Worker (`public/sw.js`): Caches core static assets (`/`, `/index.html`, `/favicon.svg`, `/icons.svg`) while bypassing API (`/api/v1/`) and WebSocket requests for zero-internet cold boot.

## Invariants
- **iOS WebKit Hardware Collision Prevention**: Before switching facing modes (`user` front vs. `environment` rear) or unmounting, all active `MediaStreamTrack` instances must be explicitly stopped (`track.stop()`) and `videoRef.current.srcObject` set to `null` to avoid WebKit camera subsystem hardware deadlocks on iOS 15+.
- **Zero-Internet Fallback Routing**: When `navigator.onLine === false`, threat alerts must persist to IndexedDB and immediately invoke the native cellular `sms:` protocol; no dropped alerts due to lack of network.
- **Idempotent Sync Flush**: Upon `online` event firing, stored records are transmitted to `POST /api/v1/sync-offline-logs` and cleared from IndexedDB only after an HTTP 200 response is received.
- **Single-Tap Switching**: Camera sensor switching must execute on single user tap without continuous polling or orientation auto-cycling.

## Side Effects
- Requests browser camera and microphone permissions via `getUserMedia`.
- Opens and modifies browser IndexedDB store `PRJ542_OfflineStore`.
- Initiates Web Bluetooth discovery dialogs via `navigator.bluetooth.requestDevice`.
- Registers Service Worker lifecycle events on `window.load`.
- Triggers native OS SMS application handoff via `window.location.href = 'sms:...'`.

## Verification
- Dev Server: `npm run dev -- --host`
- Production Build: `npm run build`
