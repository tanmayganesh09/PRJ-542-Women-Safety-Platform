# PRJ 542 — System Architecture & Design

## 1. High-Level Architecture

```
[Browser PWA (React 19 + Vite 8)]
  ├── MediaDevices (Camera) + Canvas 80x60 Motion Analysis (Experimental)
  ├── DeviceMotion (Accelerometer G-force, where supported)
  ├── Geolocation API (LIVE / LAST_KNOWN / UNAVAILABLE)
  ├── IndexedDB (idb): Pending Incidents + Encrypted Evidence Vault (Web Crypto)
  ├── Native SMS Handoff (sms: URI, user-confirmed)
  └── REST + Socket.IO Client
         │
         ▼
[Backend (Node.js + Express 5 + Socket.IO 4)]
  ├── GET  /health (DB mode: persistent vs in-memory demo)
  ├── POST /api/v1/trigger-alert (canonical, idempotent by eventId)
  ├── POST /api/v1/sync-offline-logs (idempotent batch sync)
  ├── GET  /api/v1/incidents (recent incident history)
  ├── GET  /api/v1/scan-subnet (disabled by default; opt-in via ENABLE_SUBNET_SCAN=true)
  └── Socket.IO: broadcasts single AUTOMATIC_THREAT_ALERT per new incident
         │
         ▼
[MongoDB (MONGODB_URI or MongoMemoryServer demo fallback)]
```

## 2. Canonical Alert Pipeline & Idempotency

1. Every alert (Manual SOS, Motion Warning confirmation, Offline Sync, or optional CV Engine) generates a client-side `eventId` (UUID v4).
2. `POST /api/v1/trigger-alert` validates `userId`, `threatType`/`eventType`, optional `latitude`/`longitude`/`accuracy`, and `eventId`.
3. Backend checks `Incident.findOne({ eventId })`. If already present, returns `200` with `deduplicated: true` and does **not** re-broadcast.
4. Otherwise, backend persists the `Incident` with `status: 'TRIGGERED'` and `blockchainStatus: 'NOT_CONFIGURED'` (unless a real tx hash exists), and emits **one** `AUTOMATIC_THREAT_ALERT` Socket.IO event.
5. Frontend no longer emits `THREAT_DISPATCH` over Socket.IO for incident creation.

## 3. Honest Detection & State Machine

- States: `DISARMED` → `ARMING` → `MONITORING` → `WARNING` → `USER CONFIRMATION / CANCEL`.
- Manual SOS is always available regardless of monitoring state or location permission.
- Motion analysis is explicitly labelled **Experimental Motion Analysis** with temporal smoothing and cooldowns.

## 4. Security & Privacy Controls

- CORS restricted to `ALLOWED_ORIGINS` (default `http://localhost:5173,http://127.0.0.1:5173`).
- `backend/.env` and `node_modules/` excluded from Git; `.env.example` provided.
- `scan-subnet` disabled by default (`ENABLE_SUBNET_SCAN=true` required) with strict IPv4 prefix validation.
- No hardcoded coordinates, phone numbers, or credentials.
