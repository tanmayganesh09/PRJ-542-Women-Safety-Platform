const express = require('express');
const http = require('http');
const crypto = require('crypto');
const { Server } = require('socket.io');
const cors = require('cors');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const ping = require('ping');

const Incident = require('./models/Incident');
const EvidenceChunk = require('./models/EvidenceChunk');

dotenv.config();

const PORT = Number(process.env.PORT) || 5005;
const DEFAULT_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173,https://localhost:5173';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const app = express();
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || ALLOWED_ORIGINS.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error('Origin not allowed by CORS'));
  }
}));
app.use(express.json({ limit: '15mb' }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: ALLOWED_ORIGINS, methods: ['GET', 'POST'] }
});

let dbReady = false;
let isPersistentDb = false;

async function connectDB() {
  const configuredUri = process.env.MONGODB_URI && process.env.MONGODB_URI.trim();
  if (configuredUri) {
    await mongoose.connect(configuredUri);
    isPersistentDb = true;
    dbReady = true;
    console.log('[PRJ 542 Backend] Connected to configured persistent MongoDB.');
    return;
  }
  const mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  isPersistentDb = false;
  dbReady = true;
  console.log('[PRJ 542 Backend] In-Memory Demo MongoDB online (ephemeral across restarts).');
}

function normalizeLocation(raw = {}) {
  const lat = raw.latitude !== undefined && raw.latitude !== null && raw.latitude !== ''
    ? Number(raw.latitude)
    : null;
  const lon = raw.longitude !== undefined && raw.longitude !== null && raw.longitude !== ''
    ? Number(raw.longitude)
    : null;
  const acc = raw.accuracy !== undefined && raw.accuracy !== null && raw.accuracy !== ''
    ? Number(raw.accuracy)
    : null;

  const validCoords = Number.isFinite(lat) && Number.isFinite(lon)
    && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;

  if (!validCoords) {
    return { latitude: null, longitude: null, accuracy: null, status: 'UNAVAILABLE' };
  }

  const allowedStatus = ['LIVE', 'LAST_KNOWN', 'UNAVAILABLE'];
  const status = allowedStatus.includes(raw.locationStatus) ? raw.locationStatus : 'LIVE';
  return {
    latitude: lat,
    longitude: lon,
    accuracy: Number.isFinite(acc) ? acc : null,
    status
  };
}

async function createAndBroadcastIncident(payload, { broadcast = true } = {}) {
  const eventId = (payload.eventId && String(payload.eventId).trim()) || crypto.randomUUID();
  const existing = await Incident.findOne({ eventId });
  if (existing) {
    return { incident: existing, deduplicated: true };
  }

  const location = normalizeLocation({
    latitude: payload.latitude ?? payload.coords?.latitude,
    longitude: payload.longitude ?? payload.coords?.longitude,
    accuracy: payload.accuracy ?? payload.coords?.accuracy,
    locationStatus: payload.locationStatus ?? payload.coords?.status
  });

  const incident = await Incident.create({
    eventId,
    userId: String(payload.userId).trim(),
    source: String(payload.source || 'WEB_PWA').trim(),
    threatType: String(payload.threatType || payload.eventType).trim(),
    severity: ['INFO', 'WARNING', 'CRITICAL'].includes(payload.severity) ? payload.severity : 'CRITICAL',
    details: payload.details ? String(payload.details).slice(0, 500) : '',
    location,
    status: 'TRIGGERED',
    timestamp: payload.timestamp ? new Date(payload.timestamp) : new Date()
  });

  if (broadcast) {
    io.emit('AUTOMATIC_THREAT_ALERT', {
      alertId: incident._id.toString(),
      eventId: incident.eventId,
      userId: incident.userId,
      source: incident.source,
      threatType: incident.threatType,
      severity: incident.severity,
      details: incident.details,
      latitude: incident.location.latitude,
      longitude: incident.location.longitude,
      accuracy: incident.location.accuracy,
      locationStatus: incident.location.status,
      status: incident.status,
      timestamp: incident.timestamp,
      blockchainStatus: 'NOT_CONFIGURED'
    });
  }

  return { incident, deduplicated: false };
}

app.get('/health', (req, res) => {
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? 'ok' : 'starting',
    dbReady,
    dbMode: isPersistentDb ? 'persistent' : 'in-memory-demo',
    persistent: isPersistentDb,
    blockchain: 'NOT_CONFIGURED'
  });
});

app.get('/api/v1/incidents', async (req, res) => {
  try {
    const incidents = await Incident.find().sort({ timestamp: -1 }).limit(50).lean();
    res.json({ success: true, incidents });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to fetch incidents' });
  }
});

app.get('/api/v1/scan-subnet', async (req, res) => {
  if (process.env.ENABLE_SUBNET_SCAN !== 'true') {
    return res.status(403).json({
      success: false,
      error: 'Subnet scanning is disabled by default. Set ENABLE_SUBNET_SCAN=true to enable.',
      activeNodes: []
    });
  }

  const subnetBase = String(req.query.subnet || '192.168.0.');
  if (!/^(\d{1,3}\.){3}$/.test(subnetBase)) {
    return res.status(400).json({ success: false, error: 'Invalid subnet prefix', activeNodes: [] });
  }

  try {
    const activeNodes = [];
    for (let i = 1; i <= 10; i++) {
      const ip = `${subnetBase}${i}`;
      const probe = await ping.promise.probe(ip, { timeout: 1 });
      if (probe.alive) activeNodes.push(ip);
    }
    res.json({ success: true, activeNodes });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Subnet scan failed', activeNodes: [] });
  }
});

app.post('/api/v1/sync-offline-logs', async (req, res) => {
  try {
    const { incidents, videoChunks } = req.body || {};
    let savedIncidents = 0;
    let deduplicatedCount = 0;
    const acknowledgedEventIds = [];
    let savedChunks = 0;

    if (Array.isArray(incidents)) {
      for (const inc of incidents) {
        if (!inc || (!inc.eventType && !inc.threatType)) continue;
        const { incident, deduplicated } = await createAndBroadcastIncident({
          eventId: inc.eventId || inc.uuid,
          userId: inc.userId || 'OFFLINE_SYNC_NODE',
          source: inc.source || 'OFFLINE_SYNC',
          threatType: inc.eventType || inc.threatType,
          severity: inc.severity || 'CRITICAL',
          details: inc.details || 'Synced from offline queue',
          coords: inc.coords,
          latitude: inc.latitude,
          longitude: inc.longitude,
          accuracy: inc.accuracy,
          locationStatus: inc.locationStatus,
          timestamp: inc.timestamp
        }, { broadcast: false });

        acknowledgedEventIds.push(incident.eventId);
        if (deduplicated) deduplicatedCount++;
        else savedIncidents++;
      }
    }

    if (Array.isArray(videoChunks)) {
      for (const chunk of videoChunks) {
        if (!chunk || !chunk.uuid) continue;
        await EvidenceChunk.findOneAndUpdate(
          { uuid: String(chunk.uuid) },
          {
            chunkId: chunk.id,
            uuid: String(chunk.uuid),
            timestamp: chunk.timestamp ? new Date(chunk.timestamp) : new Date(),
            mimeType: chunk.mimeType || 'video/webm',
            size: Number(chunk.size) || 0,
            isInitSegment: Boolean(chunk.isInitSegment),
            iv: chunk.iv || '',
            ciphertext: chunk.ciphertext || ''
          },
          { upsert: true, returnDocument: 'after' }
        );
        savedChunks++;
      }
    }

    res.json({
      status: 'SUCCESS_ANCHORED',
      syncedCount: savedIncidents,
      deduplicatedCount,
      acknowledgedEventIds,
      chunkCount: savedChunks
    });
  } catch (err) {
    res.status(500).json({ status: 'SYNC_FAILED', error: 'Offline sync failed' });
  }
});

app.post('/api/v1/trigger-alert', async (req, res) => {
  try {
    const body = req.body || {};
    const userId = body.userId ? String(body.userId).trim() : '';
    const threatType = (body.threatType || body.eventType) ? String(body.threatType || body.eventType).trim() : '';

    if (!userId || !threatType) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed: userId and threatType are required.'
      });
    }

    const { incident, deduplicated } = await createAndBroadcastIncident({
      ...body,
      userId,
      threatType
    }, { broadcast: true });

    res.status(deduplicated ? 200 : 201).json({
      success: true,
      deduplicated,
      message: deduplicated
        ? 'Duplicate eventId ignored (idempotent).'
        : 'Distress signal received and broadcasted.',
      alertId: incident._id,
      eventId: incident.eventId,
      locationStatus: incident.location.status,
      blockchainStatus: 'NOT_CONFIGURED'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to process alert' });
  }
});

io.on('connection', (socket) => {
  console.log('[WEBSOCKET] Client connected:', socket.id);
  socket.on('disconnect', () => console.log('[WEBSOCKET] Client disconnected:', socket.id));
});

connectDB()
  .then(() => {
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`PRJ 542 Node.js Server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('[DATABASE FATAL]', err.message);
    process.exit(1);
  });
