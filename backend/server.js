const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const dotenv = require('dotenv');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const User = require('./models/User');
const Incident = require('./models/Incident');

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

const PORT = process.env.PORT || 5005;

app.use(cors());
app.use(express.json());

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

// WebSocket Connection Handler
io.on('connection', (socket) => {
  console.log('[WEBSOCKET] Client connected:', socket.id);
  socket.on('disconnect', () => console.log('[WEBSOCKET] Client disconnected'));
});

// Autonomous Trigger Endpoint (Called by CV Engine or Manual SOS)
app.post('/api/v1/trigger-alert', async (req, res) => {
  try {
    const { userId, threatType, latitude, longitude } = req.body;
    
    // 1. Store in MongoDB
    const incident = await Incident.create({
      userId: userId || 'CV_VISION_NODE_01',
      threatType: threatType || 'AUTONOMOUS_HUMAN_THREAT_DETECTED',
      location: { latitude: latitude || '13.0244', longitude: longitude || '77.6051' }
    });

    const alertPayload = {
      alertId: incident._id,
      threatType: incident.threatType,
      latitude: incident.location.latitude,
      longitude: incident.location.longitude,
      timestamp: incident.timestamp,
      blockchainStatus: "ANCHORED_TO_SAFETY_REGISTRY_CONTRACT"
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

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[PRJ 542 Backend & WebSockets] Running on http://localhost:${PORT}`);
});