# PRJ 542 — Sprint Baseline Report

**Date:** 2026-12-02  
**Branch:** `prj542-integration-fixes` (base commit `b0914a7`)

## 1. Discovered Architecture & Entry Points

- **Frontend (`frontend/frontend/`)**: React 19.2.8 + Vite 8.3.0 PWA (`src/main.jsx`, `src/App.jsx`), using `idb` (`src/offlineStore.js`), `socket.io-client`, `lucide-react`, Web Crypto API (`src/vaultCrypto.js`), browser Geolocation/MediaDevices/DeviceMotion, and `sms:` URI fallback (`src/smsFallback.js`).
- **Backend (`backend/`)**: Node.js + Express 5.2.1 + Socket.IO 4.8.3 + Mongoose 9.10.1 (`server.js`), with `mongodb-memory-server` 11.2.0. Models: `models/Incident.js`, `models/EvidenceChunk.js`, `models/user.js`.
- **Computer Vision (`cv_engine/`)**: Python OpenCV Farnebäck optical flow + Flask MJPEG preview (`detector.py`).
- **Blockchain (`contracts/`)**: `SafetyRegistry.sol` prototype (no live network/deployment configured).

## 2. Current API Endpoints (`backend/server.js`)

- `GET /api/v1/scan-subnet` — Probes first 20 IPs of `req.query.subnet` via `ping` (with `exec` fallback).
- `POST /api/v1/sync-offline-logs` — Persists `incidents` and `videoChunks` to MongoDB.
- `POST /api/v1/trigger-alert` — Creates `Incident` in MongoDB and emits `AUTOMATIC_THREAT_ALERT` over Socket.IO.
- Socket.IO `THREAT_DISPATCH` — Re-emits `AUTOMATIC_THREAT_ALERT` directly without DB persistence.

## 3. Baseline Build & Test Results

- `npm --prefix frontend/frontend ci`: Exited 0 (153 packages installed).
- `npm --prefix frontend/frontend run lint`: **Failed** (30 problems: 27 errors, 3 warnings across `App.jsx`, `offlineStore.js`, `smsFallback.js`).
- `npm --prefix frontend/frontend run build`: **Passed** (444ms, `dist/assets/index-DhGgZMDe.js` 302.76 kB).
- `npm --prefix backend test`: **Failed** (Missing `"test"` script in `backend/package.json`).
- `python --version`: **Not found** on PATH in this environment.

## 4. Major Defects Identified

1. **Repository Hygiene**: `backend/.env` and `node_modules/` were previously tracked in Git (staged for removal in working tree).
2. **Security**: `cors({ origin: '*' })` on Express and Socket.IO; `express.json({ limit: '100mb' })`; unvalidated `req.query.subnet` in `scan-subnet` with `exec` fallback; no `/health` endpoint; `require('./models/User')` case mismatch with `models/user.js`.
3. **Fake Location Fallbacks**: Hardcoded Bengaluru coordinates (`13.0244`, `77.6051`) in `backend/server.js`, `frontend/frontend/src/smsFallback.js`, `cv_engine/detector.py`, and `frontend/frontend/src/App.jsx`.
4. **Duplicate Alert Pipeline**: Frontend/Socket.IO `THREAT_DISPATCH` bypasses DB persistence; no `eventId` idempotency key; `sync-offline-logs` marks synced incidents `RESOLVED` by default.
5. **Misleading Claims**: `blockchainStatus: 'ANCHORED_TO_SAFETY_REGISTRY_CONTRACT'` returned without any blockchain transaction; `wasmEngine.js` is JS luminance differencing, not WebAssembly.
6. **CV Engine Lifecycle**: `cv_engine/detector.py` opens webcam (`cv2.VideoCapture(0)`) at module import time.

## 5. Dependencies Excluded

- No PyTorch, TensorFlow, YOLO, MMAction2, Tailwind, Material UI, or paid SMS gateways (e.g., Twilio) will be introduced.
