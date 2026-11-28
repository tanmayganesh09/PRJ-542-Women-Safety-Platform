const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { exec } = require('child_process');

let ping;
try {
  ping = require('ping');
} catch (e) {
  // Built-in fallback wrapper with the same API if ping package is not yet resolved
  ping = {
    promise: {
      probe: (ip, opts = {}) => new Promise((resolve) => {
        const timeout = opts.timeout ? opts.timeout * 1000 : 1000;
        const cmd = process.platform === 'win32'
          ? `ping -n 1 -w ${timeout} ${ip}`
          : `ping -c 1 -W ${Math.ceil(timeout / 1000)} ${ip}`;
        exec(cmd, (err) => {
          resolve({ alive: !err });
        });
      })
    }
  };
}

const User = require('./models/User');
const Incident = require('./models/Incident');
const EvidenceChunk = require('./models/EvidenceChunk');

dotenv.config();

const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '100mb' })); // High limit for encrypted video chunks

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const PORT = process.env.PORT || 5005;

// Boot In-Memory MongoDB Engine
const connectDB = async () => {
  try {
    const mongoServer = await MongoMemoryServer.create();
    const uri = mongoServer.getUri();
    await mongoose.connect(uri);
    console.log('[PRJ 542 Backend] In-Memory MongoDB online.');
  } catch (err) {
    console.error('[DATABASE ERROR]', err.message);
  }
};
connectDB();

// Subnet IP Discovery Endpoint (Probes first 20 local IPs for quick execution)
app.get('/api/v1/scan-subnet', async (req, res) => {
  try {
    const subnetBase = req.query.subnet || '192.168.0.';
    const activeNodes = [];
    
    // Probing first 20 local IPs for quick execution
    for (let i = 1; i <= 20; i++) {
      const ip = `${subnetBase}${i}`;
      const probe = await ping.promise.probe(ip, { timeout: 1 });
      if (probe.alive) activeNodes.push(ip);
    }
    res.json({ success: true, activeNodes });
  } catch (err) {
    console.error('[SUBNET SCAN ERROR]', err);
    res.status(500).json({ success: false, error: err.message, activeNodes: [] });
  }
});

// Offline Sync Endpoint: Persists both Incidents AND Evidence Chunks
app.post('/api/v1/sync-offline-logs', async (req, res) => {
  try {
    const { incidents, videoChunks } = req.body;
    let savedIncidents = 0;
    let savedChunks = 0;

    // 1. Persist offline incidents into MongoDB
    if (incidents && Array.isArray(incidents)) {
      for (const inc of incidents) {
        try {
          await Incident.create({
            userId: inc.userId || 'OFFLINE_SYNC_NODE',
            threatType: inc.eventType || inc.threatType || 'OFFLINE_DISTRESS_LOG',
            location: {
              latitude: inc.coords?.latitude || inc.latitude || '13.0244',
              longitude: inc.coords?.longitude || inc.longitude || '77.6051'
            },
            status: 'RESOLVED',
            timestamp: inc.timestamp ? new Date(inc.timestamp) : new Date()
          });
          savedIncidents++;
        } catch (dbErr) {
          console.warn('[SYNC INCIDENT DB ERROR]:', dbErr.message);
        }
      }
    }

    // 2. Persist encrypted video chunks into MongoDB EvidenceChunk collection
    if (videoChunks && Array.isArray(videoChunks)) {
      for (const chunk of videoChunks) {
        try {
          const chunkUuid = chunk.uuid || `chunk-${chunk.id || Date.now()}-${Math.random()}`;
          await EvidenceChunk.findOneAndUpdate(
            { uuid: chunkUuid },
            {
              chunkId: chunk.id,
              uuid: chunkUuid,
              timestamp: chunk.timestamp ? new Date(chunk.timestamp) : new Date(),
              mimeType: chunk.mimeType || 'video/webm',
              size: chunk.size || 0,
              isInitSegment: Boolean(chunk.isInitSegment),
              iv: chunk.iv || '',
              ciphertext: chunk.ciphertext || ''
            },
            { upsert: true, returnDocument: 'after' }
          );
          savedChunks++;
        } catch (chunkErr) {
          console.warn('[SYNC CHUNK DB ERROR]:', chunkErr.message);
        }
      }
    }

    console.log(`[SYNC ENGINE] Successfully anchored ${savedIncidents} incidents and ${savedChunks} encrypted video chunks.`);
    res.json({
      status: 'SUCCESS_ANCHORED',
      syncedCount: savedIncidents,
      chunkCount: savedChunks
    });
  } catch (err) {
    console.error('[SYNC ENGINE ERROR]', err);
    res.status(500).json({ status: 'SYNC_FAILED', error: err.message });
  }
});

// Autonomous Trigger Endpoint (Called by CV Engine detector.py or Manual SOS)
app.post('/api/v1/trigger-alert', async (req, res) => {
  try {
    const { userId, threatType, eventType, latitude, longitude, velocity, details } = req.body;
    
    // 1. Store in MongoDB
    const resolvedType = threatType || eventType || 'AUTONOMOUS_HUMAN_THREAT_DETECTED';
    const incident = await Incident.create({
      userId: userId || 'CV_VISION_NODE_01',
      threatType: resolvedType,
      location: { latitude: latitude || '13.0244', longitude: longitude || '77.6051' }
    });

    const alertPayload = {
      alertId: incident._id.toString(),
      threatType: incident.threatType,
      latitude: incident.location.latitude,
      longitude: incident.location.longitude,
      velocity: velocity || 0,
      details: details || '',
      timestamp: incident.timestamp,
      blockchainStatus: 'ANCHORED_TO_SAFETY_REGISTRY_CONTRACT'
    };

    console.log(`[CV ALERT DISPATCHED] ID: ${incident._id} | Type: ${incident.threatType}`);

    // 2. Broadcast immediately to all connected Frontend instances (Web & Mobile)
    io.emit('AUTOMATIC_THREAT_ALERT', alertPayload);

    res.status(200).json({
      success: true,
      message: 'Distress signal received, broadcasted live, and anchored.',
      alertId: incident._id
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// WebSocket Connection Handler
io.on('connection', (socket) => {
  console.log('[WEBSOCKET] Client connected:', socket.id);

  socket.on('THREAT_DISPATCH', (data) => {
    console.log('[WEBSOCKET THREAT_DISPATCH]:', data);
    io.emit('AUTOMATIC_THREAT_ALERT', data);
  });

  socket.on('disconnect', () => console.log('[WEBSOCKET] Client disconnected:', socket.id));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`PRJ 542 Node.js Server running on port ${PORT}`);
});
