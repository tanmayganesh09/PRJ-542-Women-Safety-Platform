# PRJ 542 — Technically Aligned Final Report Summary

This document aligns the academic project report (`PRJ542_Project_Report.docx`) with the actual verified implementation on branch `prj542-integration-fixes`.

## 1. Implemented vs. Proposed Features

| Feature | Status | Notes |
| --- | --- | --- |
| React 19 + Vite 8 PWA | **Implemented** | Served over HTTPS (`https://localhost:5173`) in dev with Vite proxy to backend |
| Express 5 + Socket.IO 4 Backend | **Implemented** | Port `5005`; `/health`, `/api/v1/trigger-alert`, `/api/v1/sync-offline-logs`, `/api/v1/incidents` |
| MongoDB Persistence | **Implemented (Dual Mode)** | Persistent `MONGODB_URI` or ephemeral `MongoMemoryServer` demo mode |
| Experimental Motion Analysis | **Implemented (Heuristic)** | 80x60 JS luminance differencing (`wasmEngine.js` is JS, not compiled WebAssembly) with 8-frame (5/8) temporal window |
| Python OpenCV Detector (`cv_engine/detector.py`) | **Implemented (Optional)** | Farnebäck optical flow with 8-frame temporal window; not verified at runtime here (`python` not on PATH) |
| IndexedDB Offline Queue | **Implemented** | Retains queued incidents until server `acknowledgedEventIds` confirmation |
| Native SMS Handoff | **Implemented** | `sms:` URI prefill requiring explicit user confirmation; no automatic SMS delivery |
| BLE Wearable Triggers / Solana Anchoring | **Proposed / Future Work** | `blockchainStatus: 'NOT_CONFIGURED'`; no deployed contract |

## 2. Technical Accuracy Notes
- **Motion Analysis**: Optical flow and luminance differencing are experimental motion heuristics; they do **not** establish intent or prove violence.
- **Database**: In-memory MongoDB demo mode is temporary and non-persistent; production requires MongoDB Atlas (`MONGODB_URI`).
- **Performance Claims**: Unreproduced latency claims (e.g., `< 15 ms`, `< 5 ms`, `< 120 ms`) are excluded from verified results.
