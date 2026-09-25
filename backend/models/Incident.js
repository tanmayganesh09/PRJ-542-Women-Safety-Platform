const mongoose = require('mongoose');

const IncidentSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  threatType: { type: String, required: true },
  location: {
    latitude: { type: String, required: true },
    longitude: { type: String, required: true }
  },
  status: { type: String, enum: ['TRIGGERED', 'DISPATCHED', 'RESOLVED'], default: 'TRIGGERED' },
  timestamp: { type: Date, default: Date.now }
});

module.exports = mongoose.model('Incident', IncidentSchema);