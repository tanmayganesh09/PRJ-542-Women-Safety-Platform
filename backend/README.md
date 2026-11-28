# PRJ 542 Backend & Telemetry Service

## Overview
Express 5 and Socket.io server providing distress signal aggregation, real-time threat dispatch, local subnet IP discovery, and offline incident synchronization backed by an in-memory MongoDB datastore.

## Interface
- `GET /api/v1/scan-subnet` (`backend/server.js`): Probes local subnet (default: `192.168.0.1` - `20`) using ICMP ping to discover active LAN nodes without cloud dependencies.
- `POST /api/v1/sync-offline-logs` (`backend/server.js`): Ingests buffered offline incidents and continuous video chunk metadata, persists records into MongoDB `Incident` collection, and returns `{ status: 'SUCCESS_ANCHORED', syncedCount: number }`.
- `POST /api/v1/trigger-alert` (`backend/server.js`): Ingestion endpoint for autonomous CV engine alerts (`cv_engine/detector.py`) and manual emergency overrides; persists alert to MongoDB, anchors payload, and broadcasts `AUTOMATIC_THREAT_ALERT` via Socket.io.
- Socket.io Event `THREAT_DISPATCH` (`backend/server.js`): Inbound distress event from web/mobile clients; immediately rebroadcasts `AUTOMATIC_THREAT_ALERT` to all connected nodes.
- Socket.io Event `AUTOMATIC_THREAT_ALERT` (`backend/server.js`): Outbound real-time distress broadcast containing alert ID, threat type, coordinates, velocity, and blockchain status.
- Models:
  - `Incident` (`backend/models/Incident.js`): Schema fields `{ userId, threatType, location: { latitude, longitude }, status, timestamp }`.
  - `User` (`backend/models/user.js`): Schema fields `{ name, email, password, phone, emergencyContacts, createdAt }`.

## Invariants
- **Endpoint Preservation**: The routes `/api/v1/trigger-alert`, `/api/v1/scan-subnet`, and `/api/v1/sync-offline-logs` must remain accessible and backward-compatible with optical flow engines and mobile PWA sync workers.
- **Payload Contract**: Outbound `AUTOMATIC_THREAT_ALERT` must always include `alertId`, `threatType`, `latitude`, `longitude`, `velocity`, and `timestamp`.
- **Database Boot**: `MongoMemoryServer` must initialize before handling database queries; individual sync or persistence failures must not crash the HTTP listener.

## Side Effects
- Spins up an in-memory MongoDB daemon on runtime.
- Listens on TCP port 5005 (`0.0.0.0`).
- Executes ICMP ping processes on the local network adapter during subnet discovery.
- Broadcasts WebSocket events to all active client connections.

## Verification
- Run: `node server.js`
