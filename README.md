# PRJ 542 Platform Blueprint

## System Overview
PRJ 542 is an autonomous, multi-protocol emergency response and women's safety platform aligned with UN Sustainable Development Goal 5 (Gender Equality). The architecture bridges computer vision edge detection, mobile PWA client monitoring with Web Bluetooth peripheral triggers, zero-connectivity local evidence vaults, and multi-protocol distress routing (WebSocket, HTTP REST, IndexedDB, and cellular SMS).

```
 ┌──────────────────────────────────────────────────────────────┐
 │                      PRJ 542 ECOSYSTEM                       │
 └──────────────────────────────────────────────────────────────┘
                                │
        ┌───────────────────────┼───────────────────────┐
        ▼                       ▼                       ▼
 ┌──────────────┐        ┌──────────────┐        ┌──────────────┐
 │  cv_engine   │        │   backend    │        │   frontend   │
 │ (OpenCV Edge)│───────▶│ (Node/Socket)│◀───────│  (React PWA) │
 └──────────────┘        └──────────────┘        └──────────────┘
                                                        │
                                                        ▼
                                                 ┌──────────────┐
                                                 │ IndexedDB &  │
                                                 │ Native SMS   │
                                                 └──────────────┘
```

## Subdirectories & System Boundaries
- [backend](./backend/README.md) - Express 5, Socket.io, In-Memory MongoDB telemetry aggregation, local subnet ICMP ping scanner, and offline sync endpoint.
- [cv_engine](./cv_engine/README.md) - OpenCV Farneback optical flow engine with localized strike detection and camera motion compensation filtering.
- [frontend/frontend](./frontend/frontend/README.md) - React 19/Vite 8 Progressive Web App with Web Bluetooth wearable pairing, WASM frame analysis, IndexedDB continuous 5s video chunk vault, and cellular SMS fallback.
- [contracts](./contracts/README.md) - Solidity `SafetyRegistry` smart contract for immutable incident anchoring.

## Global Invariants
- **Zero Data Loss on Network Drop**: Whenever internet connectivity is lost, the frontend MUST immediately buffer telemetry and video chunks into IndexedDB and route emergency alerts through the native cellular `sms:` protocol.
- **Auto-Sync Flush Idempotency**: Offline records must be flushed to `/api/v1/sync-offline-logs` upon network reconnection and purged from local storage only upon HTTP 200 acknowledgment.
- **iOS WebKit Track Safety**: All `MediaStreamTrack` instances must be cleanly terminated before sensor switching or component unmounting to prevent WebKit hardware collision and Safari browser crashes on iOS 15+.
- **Backend Route Integrity**: Express routes `/api/v1/trigger-alert`, `/api/v1/scan-subnet`, and `/api/v1/sync-offline-logs` must remain stable and preserved without breaking changes.

## Global Side Effects
- Local webcam hardware access via browser `getUserMedia` and OpenCV `VideoCapture`.
- Local network ICMP ping execution during subnet discovery scans.
- Native mobile OS SMS application handoff via `sms:` URI scheme.
- In-memory database persistence via MongoDB Memory Server.

## System Verification
- Backend Verification: `node backend/server.js`
- Frontend Build Verification: `npm --prefix frontend/frontend run build`
- Computer Vision Verification: `py cv_engine/detector.py`
