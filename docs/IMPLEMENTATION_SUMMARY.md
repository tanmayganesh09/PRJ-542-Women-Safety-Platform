# PRJ 542 — Implementation Summary

## Key Changes Implemented

1. **Repository & Security Hygiene**:
   - Excluded `backend/.env` and `**/node_modules/` from Git tracking via `.gitignore` and index cleanup.
   - Added `.env.example` with safe placeholder values.
   - Restricted Express and Socket.IO CORS to `ALLOWED_ORIGINS`.
   - Disabled `/api/v1/scan-subnet` by default (`ENABLE_SUBNET_SCAN=true` required) with strict IPv4 prefix validation.
2. **Canonical Backend Alert Pipeline (`backend/server.js`, `backend/models/Incident.js`)**:
   - Added `GET /health` reporting `dbReady`, `dbMode` (`persistent` vs `in-memory-demo`), and `blockchain: 'NOT_CONFIGURED'`.
   - Implemented idempotent `createAndBroadcastIncident` keyed by `eventId` (UUID), emitting exactly one `AUTOMATIC_THREAT_ALERT` per new incident.
   - Removed `THREAT_DISPATCH` Socket.IO bypass and hardcoded Bengaluru coordinates.
3. **Frontend PWA & Offline Sync (`frontend/frontend/src/App.jsx`, `offlineStore.js`, `smsFallback.js`)**:
   - Implemented `DISARMED → ARMING → MONITORING → WARNING → USER CONFIRMATION / CANCEL` state machine plus always-available `MANUAL SOS` and `Trigger Demo Warning`.
   - Removed all hardcoded coordinates and dummy phone numbers; location is `LIVE`, `LAST_KNOWN`, or `UNAVAILABLE`.
   - IndexedDB offline queue deletes records only after server `acknowledgedEventIds` confirmation.
   - Native `sms:` URI handoff opens the messaging app with prefilled text and requires user confirmation.
4. **Python CV Engine (`cv_engine/detector.py`, `cv_engine/requirements.txt`)**:
   - Deferred `cv2.VideoCapture(0)` to `main()`, added `PRJ542_BACKEND_URL` env config, and removed hardcoded coordinates.
